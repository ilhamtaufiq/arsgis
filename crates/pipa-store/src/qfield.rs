//! Pipeline lapangan offline QField/QGIS (penyesuaian KAK tahap 3):
//! ekspor paket per unit sebagai GeoPackage sungguhan (SQLite, dibaca
//! QGIS/QField tanpa sinyal) atau GeoJSON, impor hasil lapangan masuk
//! staging klasifikasi perbedaan, dan commit yang hanya menerapkan
//! baris baru/berubah lalu mengembalikan status verifikasi unit ke
//! draf bila sebelumnya diajukan/terverifikasi (perlu verifikasi ulang
//! tahap 2). Aturan murni ada di `pipa_core::qfield`; pemanggil
//! (pipa-api) wajib memeriksa izin KelolaLapangan dan scope unit.
//!
//! GeoPackage ditulis dan dibaca lewat fitur sqlite sqlx yang sudah
//! ada di workspace (bundled, tanpa crate baru): tabel
//! `gpkg_spatial_ref_sys`, `gpkg_contents`, `gpkg_geometry_columns`,
//! layer `aset`/`pipa`/`sr`/`hidran_umum`/`batas_desa`, dan tabel
//! atribut `info_paket`. Geometri blob header GP + WKB dari pipa-core.

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};

use pipa_core::qfield::{
    baca_geojson_lapangan, blob_gpkg_ke_geometri, envelope_geometri, fitur_dari_properti,
    geometri_ke_blob_gpkg, klasifikasikan, layer_untuk, normalisasi_dan_validasi,
    paket_ke_geojson, sidik_fitur, AkurasiLapangan, AtributLapangan, BatasDesaPaket,
    FiturLapangan, HasilBacaLapangan, InfoPaket, KonteksKlasifikasi,
    PaketLapangan, KOLOM_FITUR, LAYER_BATAS_DESA, LAYER_DAPAT_DIUBAH, LAYER_INFO_PAKET,
    LAYER_PIPA, VERSI_SKEMA_PAKET,
};
use pipa_core::interop::MetadataLayer;
use pipa_core::verifikasi::batas_akurasi_m;
use pipa_core::Role;
use serde::Serialize;
use serde_json::{json, Map, Value};
use sqlx::Row;

use crate::aset::{fitur_dari_baris, fitur_geojson, FITUR_COLS};
use crate::{Store, StoreError};

fn aturan<T>(pesan: impl Into<String>) -> Result<T, StoreError> {
    Err(StoreError::Aturan(pesan.into()))
}
fn konflik<T>(pesan: impl Into<String>) -> Result<T, StoreError> {
    Err(StoreError::Konflik(pesan.into()))
}

/// Batas baris hasil lapangan per unggahan. Jauh di atas kebutuhan satu
/// desa; mencegah berkas raksasa membebani staging.
const MAKS_BARIS_IMPOR: usize = 100_000;

#[derive(Debug, Clone)]
pub struct PaketUnduhan {
    pub nama_file: String,
    pub content_type: &'static str,
    pub bytes: Vec<u8>,
    pub jumlah_fitur: usize,
    pub ada_batas_desa: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct BatchLapanganRow {
    pub id: i64,
    pub network_id: i64,
    pub nama_unit: String,
    pub desa_nama: Option<String>,
    pub kecamatan: Option<String>,
    pub nama_file: String,
    pub format: String,
    pub status: String,
    pub ringkasan: Value,
    pub status_verifikasi_sebelum: Option<String>,
    pub status_verifikasi_sesudah: Option<String>,
    pub dibuat_oleh: String,
    pub dibuat_pada: String,
    pub commit_oleh: Option<String>,
    pub commit_pada: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct BarisLapanganRow {
    pub id: i64,
    pub layer: String,
    pub feature_type: String,
    pub arsgis_id: Option<i64>,
    pub kode_aset: Option<String>,
    pub nama: Option<String>,
    pub klasifikasi: String,
    pub alasan: Value,
    pub perubahan: Value,
    pub peringatan: Value,
    pub hasil_commit: Option<String>,
    pub hasil_alasan: Option<String>,
    pub feature_id_hasil: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DetailBatchLapangan {
    pub batch: BatchLapanganRow,
    pub baris: Vec<BarisLapanganRow>,
    /// True bila daftar baris dipotong untuk tampilan; ringkasan tetap utuh.
    pub baris_dipotong: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct HasilCommitLapangan {
    pub batch: BatchLapanganRow,
    pub diterapkan: i64,
    pub dilewati: i64,
    pub status_verifikasi_sebelum: String,
    pub status_verifikasi_sesudah: String,
}

const BATCH_COLS: &str = "b.id, b.network_id, n.nama AS nama_unit, d.nama AS desa_nama, \
    d.kecamatan, b.nama_file, b.format, b.status, b.ringkasan, \
    b.status_verifikasi_sebelum, b.status_verifikasi_sesudah, b.dibuat_oleh, \
    to_char(b.dibuat_pada, 'YYYY-MM-DD HH24:MI') AS dibuat_pada, b.commit_oleh, \
    to_char(b.commit_pada, 'YYYY-MM-DD HH24:MI') AS commit_pada";
const BATCH_FROM: &str = "FROM qfield_impor_batch b \
    JOIN networks n ON n.id = b.network_id \
    LEFT JOIN ref_desa d ON d.id = n.desa_id";

fn batch_row(r: &sqlx::postgres::PgRow) -> BatchLapanganRow {
    BatchLapanganRow {
        id: r.get("id"),
        network_id: r.get("network_id"),
        nama_unit: r.get("nama_unit"),
        desa_nama: r.get("desa_nama"),
        kecamatan: r.get("kecamatan"),
        nama_file: r.get("nama_file"),
        format: r.get("format"),
        status: r.get("status"),
        ringkasan: r.get("ringkasan"),
        status_verifikasi_sebelum: r.get("status_verifikasi_sebelum"),
        status_verifikasi_sesudah: r.get("status_verifikasi_sesudah"),
        dibuat_oleh: r.get("dibuat_oleh"),
        dibuat_pada: r.get("dibuat_pada"),
        commit_oleh: r.get("commit_oleh"),
        commit_pada: r.get("commit_pada"),
    }
}

/// Fitur existing satu unit sebagai FiturLapangan, untuk ekspor dan
/// klasifikasi impor. Metadata akurasi tahap 2 ikut terbawa.
async fn fitur_unit(
    pool: &sqlx::PgPool,
    network_id: i64,
) -> Result<Vec<FiturLapangan>, StoreError> {
    let rows = sqlx::query(
        "SELECT f.id, f.kode_aset, f.network_id, f.feature_type, f.nama, f.diameter_mm, \
                f.material, f.tahun_pasang, f.kondisi, f.status, \
                f.kapasitas_m3::float8 AS kapasitas_m3, f.debit_lps::float8 AS debit_lps, \
                f.elevasi_m::float8 AS elevasi_m, f.tahun_bangun, f.sumber_dana, \
                f.head_m::float8 AS head_m, f.daya_kw::float8 AS daya_kw, \
                f.kedalaman_m::float8 AS kedalaman_m, f.jenis_pompa, f.fungsi, \
                ST_AsGeoJSON(f.geom)::text AS geometry, \
                m.akurasi_m, m.metode, m.alat_aplikasi, \
                to_char(m.waktu_ambil, 'YYYY-MM-DD\"T\"HH24:MI:SSOF') AS waktu_ambil, \
                COALESCE(m.foto_bercap_waktu, false) AS foto_bercap_waktu, \
                m.foto_ref, m.catatan \
         FROM features f \
         LEFT JOIN metadata_akurasi_titik m ON m.feature_id = f.id \
         WHERE f.network_id = $1 AND f.deleted_at IS NULL \
         ORDER BY f.feature_type, f.kode_aset",
    )
    .bind(network_id)
    .fetch_all(pool)
    .await?;
    let mut daftar = Vec::with_capacity(rows.len());
    for r in &rows {
        let feature_type: String = r.get("feature_type");
        let geometry_text: String = r.get("geometry");
        let geometry: Value = serde_json::from_str(&geometry_text)
            .map_err(|e| StoreError::Data(format!("geometri fitur tidak terbaca: {e}")))?;
        let mut fitur = FiturLapangan {
            layer: layer_untuk(&feature_type).to_string(),
            arsgis_id: Some(r.get("id")),
            kode_aset: Some(r.get("kode_aset")),
            network_id: Some(r.get("network_id")),
            feature_type,
            geometry: Some(geometry),
            atribut: AtributLapangan {
                nama: r.get("nama"),
                diameter_mm: r.get::<Option<i32>, _>("diameter_mm").map(i64::from),
                material: r.get("material"),
                tahun_pasang: r.get::<Option<i16>, _>("tahun_pasang").map(i64::from),
                kondisi: r.get("kondisi"),
                status: Some(r.get("status")),
                kapasitas_m3: r.get("kapasitas_m3"),
                debit_lps: r.get("debit_lps"),
                elevasi_m: r.get("elevasi_m"),
                tahun_bangun: r.get::<Option<i16>, _>("tahun_bangun").map(i64::from),
                sumber_dana: r.get("sumber_dana"),
                head_m: r.get("head_m"),
                daya_kw: r.get("daya_kw"),
                kedalaman_m: r.get("kedalaman_m"),
                jenis_pompa: r.get("jenis_pompa"),
                fungsi: r.get("fungsi"),
            },
            akurasi: AkurasiLapangan {
                akurasi_m: r.get("akurasi_m"),
                metode: r.get("metode"),
                alat_aplikasi: r.get("alat_aplikasi"),
                waktu_ambil: r.get("waktu_ambil"),
                foto_ref: r.get("foto_ref"),
                foto_bercap_waktu: r.get("foto_bercap_waktu"),
                catatan: r.get("catatan"),
            },
            sidik_ekspor: None,
            galat_parse: None,
        };
        fitur.sidik_ekspor = Some(sidik_fitur(&fitur));
        daftar.push(fitur);
    }
    Ok(daftar)
}

impl Store {
    /// Susun paket lapangan satu unit dari data server sekarang.
    /// None bila jaringan tidak ada.
    pub async fn paket_lapangan(
        &self,
        network_id: i64,
        oleh: &str,
    ) -> Result<Option<PaketLapangan>, StoreError> {
        let info_row = sqlx::query(
            "SELECT n.nama AS nama_unit, n.desa_id, d.nama AS desa_nama, d.kecamatan, \
                    s.kode_simspam, s.kode_kemendagri_desa, \
                    COALESCE(v.status, 'draf') AS status_verifikasi, \
                    to_char(now() AT TIME ZONE 'Asia/Jakarta', \
                            'YYYY-MM-DD\"T\"HH24:MI:SS') || '+07:00' AS dibuat_pada \
             FROM networks n \
             LEFT JOIN ref_desa d ON d.id = n.desa_id \
             LEFT JOIN simamad_sistem s ON s.network_id = n.id \
             LEFT JOIN verifikasi_data v ON v.network_id = n.id \
             WHERE n.id = $1",
        )
        .bind(network_id)
        .fetch_optional(&self.pool)
        .await?;
        let Some(info_row) = info_row else {
            return Ok(None);
        };
        let batas_row = sqlx::query(
            "SELECT b.kode_bps, b.kecamatan, b.desa, \
                    ST_AsGeoJSON(b.geom)::text AS geometry \
             FROM networks n \
             JOIN ref_desa d ON d.id = n.desa_id \
             JOIN ref_batas_desa b ON b.kode_bps = d.kode_bps \
             WHERE n.id = $1",
        )
        .bind(network_id)
        .fetch_optional(&self.pool)
        .await?;
        let batas_desa = match batas_row {
            Some(r) => {
                let geometry_text: String = r.get("geometry");
                Some(BatasDesaPaket {
                    kode_bps: r.get("kode_bps"),
                    kecamatan: r.get("kecamatan"),
                    desa: r.get("desa"),
                    geometry: serde_json::from_str(&geometry_text).map_err(|e| {
                        StoreError::Data(format!("geometri batas desa tidak terbaca: {e}"))
                    })?,
                })
            }
            None => None,
        };
        Ok(Some(PaketLapangan {
            info: InfoPaket {
                versi_skema: VERSI_SKEMA_PAKET,
                network_id,
                nama_unit: info_row.get("nama_unit"),
                desa_id: info_row.get("desa_id"),
                desa_nama: info_row.get("desa_nama"),
                kecamatan: info_row.get("kecamatan"),
                kode_simspam: info_row.get("kode_simspam"),
                kode_kemendagri_desa: info_row.get("kode_kemendagri_desa"),
                status_verifikasi: info_row.get("status_verifikasi"),
                dibuat_pada: info_row.get("dibuat_pada"),
                dibuat_oleh: oleh.to_string(),
            },
            fitur: fitur_unit(&self.pool, network_id).await?,
            batas_desa,
        }))
    }

    /// Unduhan paket lapangan: GeoPackage (bawaan) atau GeoJSON.
    pub async fn unduh_paket_lapangan(
        &self,
        network_id: i64,
        format: &str,
        oleh: &str,
    ) -> Result<Option<PaketUnduhan>, StoreError> {
        let Some(paket) = self.paket_lapangan(network_id, oleh).await? else {
            return Ok(None);
        };
        let slug = paket
            .info
            .desa_nama
            .as_deref()
            .unwrap_or(&paket.info.nama_unit)
            .to_ascii_lowercase()
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
            .collect::<String>()
            .trim_matches('-')
            .to_string();
        let dasar = format!("paket-lapangan-{network_id}-{slug}");
        let jumlah_fitur = paket.fitur.len();
        let ada_batas_desa = paket.batas_desa.is_some();
        let unduhan = match format {
            "geojson" => PaketUnduhan {
                nama_file: format!("{dasar}.geojson"),
                content_type: "application/geo+json",
                bytes: paket_ke_geojson(&paket).to_string().into_bytes(),
                jumlah_fitur,
                ada_batas_desa,
            },
            "gpkg" | "geopackage" => PaketUnduhan {
                nama_file: format!("{dasar}.gpkg"),
                content_type: "application/geopackage+sqlite3",
                bytes: tulis_gpkg(&paket).await?,
                jumlah_fitur,
                ada_batas_desa,
            },
            lain => return aturan(format!("format paket tidak dikenal: {lain}. Pilih gpkg atau geojson")),
        };
        Ok(Some(unduhan))
    }
}

// ---------------------------------------------------------------------------
// GeoPackage (SQLite)
// ---------------------------------------------------------------------------

static PENGHITUNG_BERKAS_SEMENTARA: AtomicU64 = AtomicU64::new(0);

fn berkas_sementara() -> PathBuf {
    let nomor = PENGHITUNG_BERKAS_SEMENTARA.fetch_add(1, Ordering::Relaxed);
    std::env::temp_dir().join(format!(
        "arsgis-qfield-{}-{nomor}.gpkg",
        std::process::id()
    ))
}

fn hapus_berkas_sementara(path: &PathBuf) {
    let _ = std::fs::remove_file(path);
    let _ = std::fs::remove_file(path.with_extension("gpkg-journal"));
    let _ = std::fs::remove_file(path.with_extension("gpkg-wal"));
    let _ = std::fs::remove_file(path.with_extension("gpkg-shm"));
}

const WKT_4326: &str = "GEOGCS[\"WGS 84\",DATUM[\"WGS_1984\",SPHEROID[\"WGS 84\",6378137,298.257223563,AUTHORITY[\"EPSG\",\"7030\"]],AUTHORITY[\"EPSG\",\"6326\"]],PRIMEM[\"Greenwich\",0,AUTHORITY[\"EPSG\",\"8901\"]],UNIT[\"degree\",0.0174532925199433,AUTHORITY[\"EPSG\",\"9122\"]],AUTHORITY[\"EPSG\",\"4326\"]]";

/// Tipe geometri layer GeoPackage. Pipa dinyatakan MultiLineString
/// (garis tunggal dibungkus saat ditulis, dibuka lagi saat dibaca)
/// supaya QGIS/QField mengenal bentuk layernya dengan pasti.
fn tipe_geometri_layer(layer: &str) -> &'static str {
    match layer {
        LAYER_PIPA => "MULTILINESTRING",
        LAYER_BATAS_DESA => "MULTIPOLYGON",
        _ => "POINT",
    }
}

fn geometri_untuk_layer(layer: &str, geometry: &Value) -> Value {
    let tipe = geometry.get("type").and_then(Value::as_str).unwrap_or("");
    match (layer, tipe) {
        (LAYER_PIPA, "LineString") => json!({
            "type": "MultiLineString",
            "coordinates": [geometry["coordinates"].clone()],
        }),
        (LAYER_BATAS_DESA, "Polygon") => json!({
            "type": "MultiPolygon",
            "coordinates": [geometry["coordinates"].clone()],
        }),
        _ => geometry.clone(),
    }
}

fn envelope_layer<'a>(geometries: impl Iterator<Item = &'a Value>) -> Option<[f64; 4]> {
    let mut gabungan: Option<[f64; 4]> = None;
    for geometry in geometries {
        if let Some(env) = envelope_geometri(geometry) {
            gabungan = Some(match gabungan {
                None => env,
                Some(g) => [
                    g[0].min(env[0]),
                    g[1].max(env[1]),
                    g[2].min(env[2]),
                    g[3].max(env[3]),
                ],
            });
        }
    }
    gabungan
}

/// Tulis paket lapangan sebagai GeoPackage sungguhan dan kembalikan
/// bytes-nya. Berkas sementara di folder temp sistem, dihapus sesudah
/// dibaca.
pub async fn tulis_gpkg(paket: &PaketLapangan) -> Result<Vec<u8>, StoreError> {
    let layer_fitur: Vec<(&str, Vec<&FiturLapangan>)> = LAYER_DAPAT_DIUBAH
        .iter()
        .map(|layer| (*layer, paket.fitur.iter().filter(|f| f.layer == *layer).collect()))
        .collect();
    let batas: Vec<&BatasDesaPaket> = paket.batas_desa.iter().collect();
    tulis_gpkg_umum(
        &layer_fitur,
        &batas,
        Some(&paket.info),
        &[],
        &paket.info.dibuat_pada,
    )
    .await
}

/// Penulis GeoPackage umum, dipakai paket lapangan tahap 3 dan ekspor
/// layer terverifikasi tahap 5 (`interop`). Layer yang ditulis persis
/// `layer_fitur` ditambah `batas_desa`; pemanggil tahap 5 tidak
/// menyertakan layer `sr`, jadi titik SR tidak ada di berkasnya sama
/// sekali. `metadata` ditulis sebagai tabel atribut `metadata_layer`
/// bila tidak kosong.
pub(crate) async fn tulis_gpkg_umum(
    layer_fitur: &[(&str, Vec<&FiturLapangan>)],
    batas: &[&BatasDesaPaket],
    info: Option<&InfoPaket>,
    metadata: &[MetadataLayer],
    dibuat_pada: &str,
) -> Result<Vec<u8>, StoreError> {
    let path = berkas_sementara();
    let hasil = tulis_gpkg_ke(layer_fitur, batas, info, metadata, dibuat_pada, &path).await;
    let bytes = match hasil {
        Ok(()) => std::fs::read(&path).map_err(|e| StoreError::Data(format!("GeoPackage tidak terbaca: {e}"))),
        Err(e) => Err(e),
    };
    hapus_berkas_sementara(&path);
    bytes
}

async fn tulis_gpkg_ke(
    layer_fitur: &[(&str, Vec<&FiturLapangan>)],
    batas: &[&BatasDesaPaket],
    info: Option<&InfoPaket>,
    metadata: &[MetadataLayer],
    dibuat_pada: &str,
    path: &PathBuf,
) -> Result<(), StoreError> {
    let opsi = sqlx::sqlite::SqliteConnectOptions::new()
        .filename(path)
        .create_if_missing(true);
    let pool = sqlx::sqlite::SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(opsi)
        .await
        .map_err(|e| StoreError::Data(format!("GeoPackage tidak bisa dibuat: {e}")))?;
    let hasil = tulis_gpkg_isi(layer_fitur, batas, info, metadata, dibuat_pada, &pool).await;
    pool.close().await;
    hasil
}

async fn tulis_gpkg_isi(
    layer_fitur: &[(&str, Vec<&FiturLapangan>)],
    batas_daftar: &[&BatasDesaPaket],
    info_paket: Option<&InfoPaket>,
    metadata: &[MetadataLayer],
    dibuat_pada: &str,
    pool: &sqlx::SqlitePool,
) -> Result<(), StoreError> {
    let gagal = |e: sqlx::Error| StoreError::Data(format!("GeoPackage gagal ditulis: {e}"));
    let mut tx = pool.begin().await.map_err(gagal)?;
    // Penanda GeoPackage 1.3: application_id 'GPKG', user_version 10300.
    sqlx::query("PRAGMA application_id = 1196444487").execute(&mut *tx).await.map_err(gagal)?;
    sqlx::query("PRAGMA user_version = 10300").execute(&mut *tx).await.map_err(gagal)?;
    for pernyataan in [
        "CREATE TABLE gpkg_spatial_ref_sys (\
            srs_name TEXT NOT NULL, srs_id INTEGER PRIMARY KEY, \
            organization TEXT NOT NULL, organization_coordsys_id INTEGER NOT NULL, \
            definition TEXT NOT NULL, description TEXT)",
        "CREATE TABLE gpkg_contents (\
            table_name TEXT PRIMARY KEY, data_type TEXT NOT NULL, \
            identifier TEXT UNIQUE, description TEXT DEFAULT '', \
            last_change DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), \
            min_x DOUBLE, min_y DOUBLE, max_x DOUBLE, max_y DOUBLE, \
            srs_id INTEGER, CONSTRAINT fk_gc_r_srs_id FOREIGN KEY (srs_id) \
            REFERENCES gpkg_spatial_ref_sys(srs_id))",
        "CREATE TABLE gpkg_geometry_columns (\
            table_name TEXT NOT NULL, column_name TEXT NOT NULL, \
            geometry_type_name TEXT NOT NULL, srs_id INTEGER NOT NULL, \
            z TINYINT NOT NULL, m TINYINT NOT NULL, \
            CONSTRAINT pk_geom_cols PRIMARY KEY (table_name, column_name), \
            CONSTRAINT fk_gc_tn FOREIGN KEY (table_name) REFERENCES gpkg_contents(table_name), \
            CONSTRAINT fk_gc_srs FOREIGN KEY (srs_id) REFERENCES gpkg_spatial_ref_sys(srs_id))",
    ] {
        sqlx::query(pernyataan).execute(&mut *tx).await.map_err(gagal)?;
    }
    for (nama, id, organisasi, kode, definisi, keterangan) in [
        ("Undefined cartesian SRS", -1i64, "NONE", -1i64, "undefined", "undefined cartesian coordinate reference system"),
        ("Undefined geographic SRS", 0, "NONE", 0, "undefined", "undefined geographic coordinate reference system"),
        ("WGS 84 geodetic", 4326, "EPSG", 4326, WKT_4326, "longitude/latitude coordinates in decimal degrees on the WGS 84 spheroid"),
    ] {
        sqlx::query(
            "INSERT INTO gpkg_spatial_ref_sys \
             (srs_name, srs_id, organization, organization_coordsys_id, definition, description) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        )
        .bind(nama)
        .bind(id)
        .bind(organisasi)
        .bind(kode)
        .bind(definisi)
        .bind(keterangan)
        .execute(&mut *tx)
        .await
        .map_err(gagal)?;
    }

    let kolom_sql = KOLOM_FITUR
        .iter()
        .map(|(nama, tipe)| format!("\"{nama}\" {tipe}"))
        .collect::<Vec<_>>()
        .join(", ");
    let mut layer_isi: Vec<(&str, Vec<&FiturLapangan>)> = layer_fitur.to_vec();
    layer_isi.push((LAYER_BATAS_DESA, Vec::new()));

    for (layer, fitur_layer) in &layer_isi {
        let tipe_geom = tipe_geometri_layer(layer);
        sqlx::query(&format!(
            "CREATE TABLE \"{layer}\" (fid INTEGER PRIMARY KEY AUTOINCREMENT, geom {tipe_geom}, {kolom_sql})"
        ))
        .execute(&mut *tx)
        .await
        .map_err(gagal)?;
        let envelope = if *layer == LAYER_BATAS_DESA {
            envelope_layer(batas_daftar.iter().map(|b| &b.geometry))
        } else {
            envelope_layer(fitur_layer.iter().filter_map(|f| f.geometry.as_ref()))
        };
        let keterangan = match *layer {
            "aset" => "Aset titik SPAM selain SR dan hidran umum",
            "pipa" => "Jaringan pipa SPAM",
            "sr" => "Sambungan rumah (data lapangan terbatas, jangan disebar)",
            "hidran_umum" => "Hidran umum",
            _ => "Batas desa acuan (baca-saja)",
        };
        sqlx::query(
            "INSERT INTO gpkg_contents \
             (table_name, data_type, identifier, description, last_change, min_x, min_y, max_x, max_y, srs_id) \
             VALUES (?1, 'features', ?1, ?2, ?3, ?4, ?5, ?6, ?7, 4326)",
        )
        .bind(layer)
        .bind(keterangan)
        .bind(dibuat_pada)
        .bind(envelope.map(|e| e[0]))
        .bind(envelope.map(|e| e[2]))
        .bind(envelope.map(|e| e[1]))
        .bind(envelope.map(|e| e[3]))
        .execute(&mut *tx)
        .await
        .map_err(gagal)?;
        sqlx::query(
            "INSERT INTO gpkg_geometry_columns \
             (table_name, column_name, geometry_type_name, srs_id, z, m) \
             VALUES (?1, 'geom', ?2, 4326, 0, 0)",
        )
        .bind(layer)
        .bind(tipe_geom)
        .execute(&mut *tx)
        .await
        .map_err(gagal)?;

        if *layer == LAYER_BATAS_DESA {
            for batas in batas_daftar {
                let geometry = geometri_untuk_layer(layer, &batas.geometry);
                let blob = geometri_ke_blob_gpkg(&geometry)
                    .map_err(|e| StoreError::Data(format!("batas desa gagal ditulis: {e}")))?;
                sqlx::query(&format!(
                    "INSERT INTO \"{layer}\" (geom, layer, nama, kode_aset) VALUES (?1, ?2, ?3, ?4)"
                ))
                .bind(blob)
                .bind(LAYER_BATAS_DESA)
                .bind(format!("Desa {}, Kecamatan {}", batas.desa, batas.kecamatan))
                .bind(&batas.kode_bps)
                .execute(&mut *tx)
                .await
                .map_err(gagal)?;
            }
            continue;
        }
        for fitur in fitur_layer {
            let Some(geometry) = &fitur.geometry else {
                continue;
            };
            let geometry = geometri_untuk_layer(layer, geometry);
            let blob = geometri_ke_blob_gpkg(&geometry)
                .map_err(|e| StoreError::Data(format!("geometri fitur gagal ditulis: {e}")))?;
            let penanda = (1..=KOLOM_FITUR.len() + 1)
                .map(|i| format!("?{i}"))
                .collect::<Vec<_>>()
                .join(", ");
            let nama_kolom = KOLOM_FITUR
                .iter()
                .map(|(nama, _)| format!("\"{nama}\""))
                .collect::<Vec<_>>()
                .join(", ");
            let pernyataan = format!(
                "INSERT INTO \"{layer}\" (geom, {nama_kolom}) VALUES ({penanda})"
            );
            let mut query = sqlx::query(&pernyataan).bind(blob);
            query = ikat_nilai_fitur(query, fitur);
            query.execute(&mut *tx).await.map_err(gagal)?;
        }
    }

    // Tabel atribut keterangan paket (identitas SIMAMAD dan status
    // verifikasi saat ekspor), bukan layer spasial.
    if let Some(info) = info_paket {
    sqlx::query(
        "CREATE TABLE info_paket (\
            fid INTEGER PRIMARY KEY AUTOINCREMENT, versi_skema INTEGER, \
            network_id INTEGER, nama_unit TEXT, desa_id INTEGER, desa_nama TEXT, \
            kecamatan TEXT, kode_simspam TEXT, kode_kemendagri_desa TEXT, \
            status_verifikasi TEXT, dibuat_pada TEXT, dibuat_oleh TEXT)",
    )
    .execute(&mut *tx)
    .await
    .map_err(gagal)?;
    sqlx::query(
        "INSERT INTO gpkg_contents (table_name, data_type, identifier, description, last_change, srs_id) \
         VALUES ('info_paket', 'attributes', 'info_paket', 'Keterangan paket lapangan arsgis', ?1, NULL)",
    )
    .bind(dibuat_pada)
    .execute(&mut *tx)
    .await
    .map_err(gagal)?;
    sqlx::query(
        "INSERT INTO info_paket (versi_skema, network_id, nama_unit, desa_id, desa_nama, \
            kecamatan, kode_simspam, kode_kemendagri_desa, status_verifikasi, dibuat_pada, dibuat_oleh) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
    )
    .bind(info.versi_skema)
    .bind(info.network_id)
    .bind(&info.nama_unit)
    .bind(info.desa_id)
    .bind(&info.desa_nama)
    .bind(&info.kecamatan)
    .bind(&info.kode_simspam)
    .bind(&info.kode_kemendagri_desa)
    .bind(&info.status_verifikasi)
    .bind(&info.dibuat_pada)
    .bind(&info.dibuat_oleh)
    .execute(&mut *tx)
    .await
    .map_err(gagal)?;
    }

    // Tabel atribut metadata per layer (tahap 5): sumber, tanggal
    // pemutakhiran, penanggung jawab, lisensi, dan atribusi ikut
    // terbawa di dalam berkas ekspor.
    if !metadata.is_empty() {
        sqlx::query(
            "CREATE TABLE metadata_layer (\
                fid INTEGER PRIMARY KEY AUTOINCREMENT, kode TEXT, judul TEXT, \
                keterangan TEXT, sumber TEXT, penanggung_jawab TEXT, \
                lisensi TEXT, atribusi TEXT, publik INTEGER, \
                diperbarui_oleh TEXT, diperbarui_pada TEXT)",
        )
        .execute(&mut *tx)
        .await
        .map_err(gagal)?;
        sqlx::query(
            "INSERT INTO gpkg_contents (table_name, data_type, identifier, description, last_change, srs_id) \
             VALUES ('metadata_layer', 'attributes', 'metadata_layer', 'Metadata per layer arsgis', ?1, NULL)",
        )
        .bind(dibuat_pada)
        .execute(&mut *tx)
        .await
        .map_err(gagal)?;
        for meta in metadata {
            sqlx::query(
                "INSERT INTO metadata_layer (kode, judul, keterangan, sumber, penanggung_jawab, \
                    lisensi, atribusi, publik, diperbarui_oleh, diperbarui_pada) \
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            )
            .bind(&meta.kode)
            .bind(&meta.judul)
            .bind(&meta.keterangan)
            .bind(&meta.sumber)
            .bind(&meta.penanggung_jawab)
            .bind(&meta.lisensi)
            .bind(&meta.atribusi)
            .bind(i64::from(meta.publik))
            .bind(&meta.diperbarui_oleh)
            .bind(&meta.diperbarui_pada)
            .execute(&mut *tx)
            .await
            .map_err(gagal)?;
        }
    }
    tx.commit().await.map_err(gagal)?;
    Ok(())
}

/// Ikat nilai atribut satu fitur sesuai urutan KOLOM_FITUR.
fn ikat_nilai_fitur<'q>(
    query: sqlx::query::Query<'q, sqlx::Sqlite, sqlx::sqlite::SqliteArguments<'q>>,
    f: &'q FiturLapangan,
) -> sqlx::query::Query<'q, sqlx::Sqlite, sqlx::sqlite::SqliteArguments<'q>> {
    let a = &f.atribut;
    let ak = &f.akurasi;
    query
        .bind(f.arsgis_id)
        .bind(&f.kode_aset)
        .bind(f.network_id)
        .bind(&f.feature_type)
        .bind(&a.nama)
        .bind(a.diameter_mm)
        .bind(&a.material)
        .bind(a.tahun_pasang)
        .bind(&a.kondisi)
        .bind(&a.status)
        .bind(a.kapasitas_m3)
        .bind(a.debit_lps)
        .bind(a.elevasi_m)
        .bind(a.tahun_bangun)
        .bind(&a.sumber_dana)
        .bind(a.head_m)
        .bind(a.daya_kw)
        .bind(a.kedalaman_m)
        .bind(&a.jenis_pompa)
        .bind(&a.fungsi)
        .bind(ak.akurasi_m)
        .bind(&ak.metode)
        .bind(&ak.alat_aplikasi)
        .bind(&ak.waktu_ambil)
        .bind(&ak.foto_ref)
        .bind(Option::<String>::None) // foto_baru: diisi petugas di lapangan
        .bind(i64::from(ak.foto_bercap_waktu))
        .bind(&ak.catatan)
        .bind(batas_akurasi_m(&f.feature_type))
        .bind(&f.sidik_ekspor)
        .bind(&f.layer)
}

/// Baca GeoPackage hasil lapangan. Berkas yang bukan GeoPackage paket
/// lapangan ditolak utuh; baris rusak dikembalikan dengan galat_parse.
pub async fn baca_gpkg(bytes: &[u8]) -> Result<HasilBacaLapangan, StoreError> {
    if !bytes.starts_with(b"SQLite format 3\0") {
        return aturan("berkas bukan GeoPackage (SQLite) yang valid");
    }
    let path = berkas_sementara();
    std::fs::write(&path, bytes)
        .map_err(|e| StoreError::Data(format!("berkas unggahan tidak bisa disiapkan: {e}")))?;
    let hasil = baca_gpkg_dari(&path).await;
    hapus_berkas_sementara(&path);
    hasil
}

async fn baca_gpkg_dari(path: &PathBuf) -> Result<HasilBacaLapangan, StoreError> {
    let opsi = sqlx::sqlite::SqliteConnectOptions::new()
        .filename(path)
        .read_only(true);
    let pool = sqlx::sqlite::SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(opsi)
        .await
        .map_err(|_| StoreError::Aturan("berkas GeoPackage tidak bisa dibuka".into()))?;
    let hasil = baca_gpkg_isi(&pool).await;
    pool.close().await;
    hasil
}

async fn baca_gpkg_isi(pool: &sqlx::SqlitePool) -> Result<HasilBacaLapangan, StoreError> {
    let rusak = |pesan: &str| StoreError::Aturan(pesan.to_string());
    let isi: Vec<(String, String)> = sqlx::query_as(
        "SELECT table_name, data_type FROM gpkg_contents",
    )
    .fetch_all(pool)
    .await
    .map_err(|_| rusak("berkas bukan GeoPackage: tabel gpkg_contents tidak ada"))?;
    let tabel: HashSet<&str> = isi.iter().map(|(nama, _)| nama.as_str()).collect();
    let layer_ada: Vec<&str> = LAYER_DAPAT_DIUBAH
        .iter()
        .copied()
        .filter(|layer| tabel.contains(layer))
        .collect();
    if layer_ada.is_empty() {
        return Err(rusak(
            "GeoPackage tidak berisi layer paket lapangan (aset, pipa, sr, hidran_umum)",
        ));
    }

    let mut hasil = HasilBacaLapangan::default();
    if tabel.contains(LAYER_BATAS_DESA) {
        let jumlah: i64 = sqlx::query_scalar(&format!(
            "SELECT COUNT(*) FROM \"{LAYER_BATAS_DESA}\""
        ))
        .fetch_one(pool)
        .await
        .unwrap_or(0);
        hasil.batas_diabaikan = jumlah.max(0) as usize;
    }
    if tabel.contains(LAYER_INFO_PAKET) {
        if let Ok(Some(r)) = sqlx::query(
            "SELECT versi_skema, network_id, nama_unit, desa_id, desa_nama, kecamatan, \
                    kode_simspam, kode_kemendagri_desa, status_verifikasi, dibuat_pada, dibuat_oleh \
             FROM info_paket LIMIT 1",
        )
        .fetch_optional(pool)
        .await
        {
            hasil.info = Some(InfoPaket {
                versi_skema: r.try_get("versi_skema").unwrap_or(VERSI_SKEMA_PAKET),
                network_id: r.try_get("network_id").unwrap_or(0),
                nama_unit: r.try_get("nama_unit").unwrap_or_default(),
                desa_id: r.try_get("desa_id").unwrap_or(None),
                desa_nama: r.try_get("desa_nama").unwrap_or(None),
                kecamatan: r.try_get("kecamatan").unwrap_or(None),
                kode_simspam: r.try_get("kode_simspam").unwrap_or(None),
                kode_kemendagri_desa: r.try_get("kode_kemendagri_desa").unwrap_or(None),
                status_verifikasi: r.try_get("status_verifikasi").unwrap_or_default(),
                dibuat_pada: r.try_get("dibuat_pada").unwrap_or_default(),
                dibuat_oleh: r.try_get("dibuat_oleh").unwrap_or_default(),
            });
        }
    }

    for layer in layer_ada {
        // Kolom geometri menurut gpkg_geometry_columns; bawaan 'geom'.
        let kolom_geom: String = sqlx::query_scalar(
            "SELECT column_name FROM gpkg_geometry_columns WHERE table_name = ?1 LIMIT 1",
        )
        .bind(layer)
        .fetch_optional(pool)
        .await
        .ok()
        .flatten()
        .filter(|nama: &String| {
            !nama.is_empty()
                && nama.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
        })
        .unwrap_or_else(|| "geom".to_string());
        let kolom_tabel: Vec<String> = sqlx::query_scalar(&format!(
            "SELECT name FROM pragma_table_info('{layer}')"
        ))
        .fetch_all(pool)
        .await
        .map_err(|_| rusak("struktur layer GeoPackage tidak terbaca"))?;
        let kolom_ada: Vec<&str> = KOLOM_FITUR
            .iter()
            .map(|(nama, _)| *nama)
            .filter(|nama| kolom_tabel.iter().any(|k| k == nama))
            .collect();
        let pilihan_kolom = kolom_ada
            .iter()
            .map(|nama| format!("CAST(\"{nama}\" AS TEXT) AS \"{nama}\""))
            .collect::<Vec<_>>()
            .join(", ");
        let pilihan = if pilihan_kolom.is_empty() {
            format!("\"{kolom_geom}\" AS geom_blob")
        } else {
            format!("\"{kolom_geom}\" AS geom_blob, {pilihan_kolom}")
        };
        let rows = sqlx::query(&format!(
            "SELECT {pilihan} FROM \"{layer}\" LIMIT {}",
            MAKS_BARIS_IMPOR + 1
        ))
        .fetch_all(pool)
        .await
        .map_err(|_| rusak("layer GeoPackage tidak terbaca"))?;
        for r in &rows {
            let mut props = Map::new();
            for nama in &kolom_ada {
                if let Ok(Some(nilai)) = r.try_get::<Option<String>, _>(*nama) {
                    props.insert(nama.to_string(), Value::String(nilai));
                }
            }
            let blob: Option<Vec<u8>> = r.try_get("geom_blob").unwrap_or(None);
            let (geometry, galat_parse) = match blob {
                None => (None, Some("geometri kosong".to_string())),
                Some(blob) => match blob_gpkg_ke_geometri(&blob) {
                    Ok(geometry) => (Some(geometry), None),
                    Err(pesan) => (None, Some(format!("geometri rusak: {pesan}"))),
                },
            };
            let mut fitur = fitur_dari_properti(layer, geometry, &props);
            fitur.galat_parse = galat_parse;
            hasil.fitur.push(fitur);
            if hasil.fitur.len() > MAKS_BARIS_IMPOR {
                return Err(rusak("jumlah baris hasil lapangan melebihi batas 100000"));
            }
        }
    }
    Ok(hasil)
}

// ---------------------------------------------------------------------------
// Staging impor, pratinjau, commit, batal
// ---------------------------------------------------------------------------

fn ringkasan_klasifikasi(
    daftar: &[(
        FiturLapangan,
        pipa_core::qfield::HasilKlasifikasi,
        bool,
    )],
    batas_diabaikan: usize,
) -> Value {
    let mut hitung = Map::new();
    for kunci in ["baru", "berubah", "duplikat", "konflik", "tidak_berubah"] {
        hitung.insert(kunci.to_string(), json!(0));
    }
    for (_, hasil, _) in daftar {
        let kunci = hasil.klasifikasi.as_str();
        if let Some(Value::Number(n)) = hitung.get_mut(kunci) {
            *n = serde_json::Number::from(n.as_i64().unwrap_or(0) + 1);
        }
    }
    json!({
        "total": daftar.len(),
        "baru": hitung["baru"],
        "berubah": hitung["berubah"],
        "duplikat": hitung["duplikat"],
        "konflik": hitung["konflik"],
        "tidak_berubah": hitung["tidak_berubah"],
        "batas_desa_diabaikan": batas_diabaikan,
    })
}

impl Store {
    /// network_id pemilik batch, untuk pemeriksaan scope 404.
    pub async fn batch_lapangan_network(&self, id: i64) -> Result<Option<i64>, StoreError> {
        let network_id: Option<i64> = sqlx::query_scalar(
            "SELECT network_id FROM qfield_impor_batch WHERE id = $1",
        )
        .bind(id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(network_id)
    }

    /// Daftar batch impor lapangan, tersaring scope unit bila diberikan.
    pub async fn daftar_batch_lapangan(
        &self,
        scope: Option<&[i64]>,
        network_id: Option<i64>,
    ) -> Result<Vec<BatchLapanganRow>, StoreError> {
        if let Some(ids) = scope {
            if ids.is_empty() {
                return Ok(Vec::new());
            }
        }
        let rows = sqlx::query(&format!(
            "SELECT {BATCH_COLS} {BATCH_FROM} \
             WHERE ($1::bigint[] IS NULL OR b.network_id = ANY($1)) \
               AND ($2::bigint IS NULL OR b.network_id = $2) \
             ORDER BY b.dibuat_pada DESC, b.id DESC LIMIT 100"
        ))
        .bind(scope.map(|ids| ids.to_vec()))
        .bind(network_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.iter().map(batch_row).collect())
    }

    /// Detail satu batch beserta baris pratinjaunya (dipotong 1000 baris
    /// untuk tampilan; ringkasan tetap utuh).
    pub async fn detail_batch_lapangan(
        &self,
        id: i64,
    ) -> Result<Option<DetailBatchLapangan>, StoreError> {
        let batch = sqlx::query(&format!(
            "SELECT {BATCH_COLS} {BATCH_FROM} WHERE b.id = $1"
        ))
        .bind(id)
        .fetch_optional(&self.pool)
        .await?;
        let Some(batch) = batch else {
            return Ok(None);
        };
        let total: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM qfield_impor_baris WHERE batch_id = $1",
        )
        .bind(id)
        .fetch_one(&self.pool)
        .await?;
        let rows = sqlx::query(
            "SELECT id, layer, feature_type, arsgis_id, kode_aset, \
                    data->'atribut'->>'nama' AS nama, klasifikasi, alasan, perubahan, \
                    peringatan, hasil_commit, hasil_alasan, feature_id_hasil \
             FROM qfield_impor_baris WHERE batch_id = $1 \
             ORDER BY CASE klasifikasi \
                        WHEN 'konflik' THEN 0 WHEN 'duplikat' THEN 1 \
                        WHEN 'baru' THEN 2 WHEN 'berubah' THEN 3 ELSE 4 END, id \
             LIMIT 1000",
        )
        .bind(id)
        .fetch_all(&self.pool)
        .await?;
        Ok(Some(DetailBatchLapangan {
            batch: batch_row(&batch),
            baris_dipotong: total > rows.len() as i64,
            baris: rows
                .iter()
                .map(|r| BarisLapanganRow {
                    id: r.get("id"),
                    layer: r.get("layer"),
                    feature_type: r.get("feature_type"),
                    arsgis_id: r.get("arsgis_id"),
                    kode_aset: r.get("kode_aset"),
                    nama: r.get("nama"),
                    klasifikasi: r.get("klasifikasi"),
                    alasan: r.get("alasan"),
                    perubahan: r.get("perubahan"),
                    peringatan: r.get("peringatan"),
                    hasil_commit: r.get("hasil_commit"),
                    hasil_alasan: r.get("hasil_alasan"),
                    feature_id_hasil: r.get("feature_id_hasil"),
                })
                .collect(),
        }))
    }

    /// Unggah hasil lapangan (GeoPackage atau GeoJSON) masuk staging:
    /// setiap baris diklasifikasikan terhadap data server sekarang dan
    /// disimpan untuk pratinjau. Tidak ada data existing yang diubah.
    pub async fn stage_impor_lapangan(
        &self,
        network_id: i64,
        nama_file: &str,
        bytes: &[u8],
        file_sha256: &str,
        oleh: &str,
    ) -> Result<DetailBatchLapangan, StoreError> {
        let (format, baca) = if bytes.starts_with(b"SQLite format 3\0") {
            ("geopackage", baca_gpkg(bytes).await?)
        } else if bytes.iter().take_while(|b| b.is_ascii_whitespace()).count() < bytes.len()
            && bytes
                .iter()
                .find(|b| !b.is_ascii_whitespace())
                .is_some_and(|b| *b == b'{')
        {
            (
                "geojson",
                baca_geojson_lapangan(bytes).map_err(StoreError::Aturan)?,
            )
        } else {
            return aturan(
                "format berkas tidak dikenal: unggah GeoPackage (.gpkg) atau GeoJSON hasil paket lapangan",
            );
        };
        if let Some(info) = &baca.info {
            if info.network_id != 0 && info.network_id != network_id {
                return aturan(format!(
                    "paket ini untuk unit {} ({}), bukan unit tujuan {}; unggah ke unit yang benar",
                    info.network_id, info.nama_unit, network_id
                ));
            }
        }
        if baca.fitur.is_empty() {
            return aturan("berkas tidak berisi baris fitur lapangan");
        }
        if baca.fitur.len() > MAKS_BARIS_IMPOR {
            return aturan("jumlah baris hasil lapangan melebihi batas 100000");
        }

        let existing = fitur_unit(&self.pool, network_id).await?;
        let per_id: HashMap<i64, &FiturLapangan> = existing
            .iter()
            .filter_map(|f| f.arsgis_id.map(|id| (id, f)))
            .collect();
        let per_kode: HashMap<&str, &FiturLapangan> = existing
            .iter()
            .filter_map(|f| f.kode_aset.as_deref().map(|kode| (kode, f)))
            .collect();

        let mut daftar: Vec<FiturLapangan> = baca.fitur;
        let galat_per_baris: Vec<Vec<String>> = daftar
            .iter_mut()
            .map(normalisasi_dan_validasi)
            .collect();

        // Dalam batas desa dan cocok dekat dihitung massal di PostGIS.
        let dalam_batas = self.dalam_batas_massal(network_id, &daftar).await?;
        let cocok_dekat = self.cocok_dekat_massal(network_id, &daftar, &per_id, &per_kode).await?;

        let mut terlihat: HashSet<String> = HashSet::new();
        let mut terklasifikasi: Vec<(
            FiturLapangan,
            pipa_core::qfield::HasilKlasifikasi,
            bool,
        )> =
            Vec::with_capacity(daftar.len());
        for (indeks, fitur) in daftar.into_iter().enumerate() {
            let existing_cocok = fitur
                .arsgis_id
                .and_then(|id| per_id.get(&id).copied())
                .or_else(|| {
                    fitur
                        .kode_aset
                        .as_deref()
                        .and_then(|kode| per_kode.get(kode).copied())
                });
            let rujukan_tidak_ditemukan = existing_cocok.is_none()
                && (fitur.arsgis_id.is_some() || fitur.kode_aset.is_some());
            let kunci_duplikat = match fitur.arsgis_id {
                Some(id) => format!("id:{id}"),
                None => format!(
                    "baru:{}:{}",
                    fitur.feature_type,
                    fitur
                        .geometry
                        .as_ref()
                        .map(|g| g.to_string())
                        .unwrap_or_default()
                ),
            };
            let duplikat_dalam_berkas = !terlihat.insert(kunci_duplikat);
            let konteks = KonteksKlasifikasi {
                network_id,
                existing: existing_cocok.cloned(),
                rujukan_tidak_ditemukan,
                duplikat_dalam_berkas,
                cocok_dekat: cocok_dekat.get(&indeks).cloned(),
                dalam_batas: dalam_batas.get(&indeks).copied().flatten(),
                galat: galat_per_baris[indeks].clone(),
            };
            let hasil = klasifikasikan(&fitur, &konteks);
            let geometri_sah = galat_per_baris[indeks].is_empty();
            terklasifikasi.push((fitur, hasil, geometri_sah));
        }

        let ringkasan = ringkasan_klasifikasi(&terklasifikasi, baca.batas_diabaikan);
        let mut tx = self.pool.begin().await?;
        let batch_id: i64 = sqlx::query_scalar(
            "INSERT INTO qfield_impor_batch \
                (network_id, nama_file, format, file_sha256, ringkasan, dibuat_oleh) \
             VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
        )
        .bind(network_id)
        .bind(nama_file)
        .bind(format)
        .bind(file_sha256)
        .bind(&ringkasan)
        .bind(oleh)
        .fetch_one(&mut *tx)
        .await?;
        for (fitur, hasil, geometri_sah) in &terklasifikasi {
            let sidik_saat_staging = fitur
                .arsgis_id
                .and_then(|id| per_id.get(&id).copied())
                .or_else(|| {
                    fitur
                        .kode_aset
                        .as_deref()
                        .and_then(|kode| per_kode.get(kode).copied())
                })
                .map(sidik_fitur);
            sqlx::query(
                "INSERT INTO qfield_impor_baris \
                    (batch_id, layer, feature_type, arsgis_id, kode_aset, klasifikasi, \
                     alasan, perubahan, peringatan, data, geom, sidik_saat_staging) \
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, \
                         CASE WHEN $11::text IS NULL THEN NULL \
                              ELSE ST_SetSRID(ST_GeomFromGeoJSON($11), 4326) END, $12)",
            )
            .bind(batch_id)
            .bind(&fitur.layer)
            .bind(&fitur.feature_type)
            .bind(fitur.arsgis_id)
            .bind(&fitur.kode_aset)
            .bind(hasil.klasifikasi.as_str())
            .bind(json!(hasil.alasan))
            .bind(json!(hasil.perubahan))
            .bind(json!(hasil.peringatan))
            .bind(serde_json::to_value(fitur).unwrap_or(Value::Null))
            .bind(
                fitur
                    .geometry
                    .as_ref()
                    .filter(|_| *geometri_sah)
                    .map(|g| g.to_string()),
            )
            .bind(sidik_saat_staging)
            .execute(&mut *tx)
            .await?;
        }
        tx.commit().await?;
        self.detail_batch_lapangan(batch_id)
            .await?
            .ok_or_else(|| StoreError::Data("batch impor lapangan hilang sesaat setelah dibuat".into()))
    }

    /// Dalam batas desa per baris (indeks -> Some(true/false)/None).
    /// Titik harus tertutup poligon desa; garis cukup separuh panjangnya
    /// di dalam, sama seperti impor KML existing (pipa transmisi bisa
    /// melintasi desa tetangga).
    async fn dalam_batas_massal(
        &self,
        network_id: i64,
        daftar: &[FiturLapangan],
    ) -> Result<HashMap<usize, Option<bool>>, StoreError> {
        let mut hasil = HashMap::new();
        let geometri: Vec<String> = daftar
            .iter()
            .map(|f| {
                f.geometry
                    .as_ref()
                    .map(|g| g.to_string())
                    .unwrap_or_default()
            })
            .collect();
        let rows = sqlx::query(
            "SELECT t.idx::bigint AS idx, \
                    CASE WHEN b.geom IS NULL OR t.geojson = '' THEN NULL \
                         WHEN GeometryType(g.geom) = 'POINT' THEN ST_Covers(b.geom, g.geom) \
                         ELSE ST_Length(ST_Intersection(b.geom, g.geom)) \
                              >= 0.5 * ST_Length(g.geom) END AS dalam \
             FROM unnest($2::text[]) WITH ORDINALITY AS t(geojson, idx) \
             LEFT JOIN (SELECT b.geom FROM networks n \
                        JOIN ref_desa d ON d.id = n.desa_id \
                        JOIN ref_batas_desa b ON b.kode_bps = d.kode_bps \
                        WHERE n.id = $1) b ON true \
             CROSS JOIN LATERAL (SELECT CASE WHEN t.geojson = '' THEN NULL \
                        ELSE ST_SetSRID(ST_GeomFromGeoJSON(t.geojson), 4326) END AS geom) g",
        )
        .bind(network_id)
        .bind(&geometri)
        .fetch_all(&self.pool)
        .await?;
        for r in &rows {
            let idx: i64 = r.get("idx");
            hasil.insert((idx - 1) as usize, r.get::<Option<bool>, _>("dalam"));
        }
        Ok(hasil)
    }

    /// Aset existing sejenis yang nyaris sama untuk baris baru:
    /// titik dalam 2 meter, pipa dengan geometri sama persis.
    async fn cocok_dekat_massal(
        &self,
        network_id: i64,
        daftar: &[FiturLapangan],
        per_id: &HashMap<i64, &FiturLapangan>,
        per_kode: &HashMap<&str, &FiturLapangan>,
    ) -> Result<HashMap<usize, (String, f64)>, StoreError> {
        let mut hasil = HashMap::new();
        let mut indeks_baru: Vec<usize> = Vec::new();
        let mut jenis: Vec<String> = Vec::new();
        let mut geometri: Vec<String> = Vec::new();
        for (indeks, fitur) in daftar.iter().enumerate() {
            let sudah_ada = fitur
                .arsgis_id
                .is_some_and(|id| per_id.contains_key(&id))
                || fitur
                    .kode_aset
                    .as_deref()
                    .is_some_and(|kode| per_kode.contains_key(kode));
            if sudah_ada || fitur.geometry.is_none() {
                continue;
            }
            indeks_baru.push(indeks);
            jenis.push(fitur.feature_type.clone());
            geometri.push(fitur.geometry.as_ref().unwrap().to_string());
        }
        if indeks_baru.is_empty() {
            return Ok(hasil);
        }
        let rows = sqlx::query(
            "SELECT t.idx::bigint AS idx, dekat.kode_aset, dekat.jarak \
             FROM unnest($2::text[], $3::text[]) WITH ORDINALITY AS t(jenis, geojson, idx) \
             CROSS JOIN LATERAL (SELECT ST_SetSRID(ST_GeomFromGeoJSON(t.geojson), 4326) AS geom) g \
             LEFT JOIN LATERAL (\
                 SELECT f.kode_aset, \
                        CASE WHEN GeometryType(g.geom) = 'POINT' \
                             THEN ST_DistanceSphere(f.geom, g.geom) ELSE 0 END AS jarak \
                 FROM features f \
                 WHERE f.network_id = $1 AND f.deleted_at IS NULL \
                   AND f.feature_type = t.jenis \
                   AND ((GeometryType(g.geom) = 'POINT' \
                         AND ST_DWithin(f.geom, g.geom, 0.0001) \
                         AND ST_DistanceSphere(f.geom, g.geom) <= $4) \
                        OR (GeometryType(g.geom) <> 'POINT' AND ST_Equals(f.geom, g.geom))) \
                 ORDER BY jarak LIMIT 1) dekat ON true",
        )
        .bind(network_id)
        .bind(&jenis)
        .bind(&geometri)
        .bind(pipa_core::qfield::JARAK_DUPLIKAT_TITIK_M)
        .fetch_all(&self.pool)
        .await?;
        for r in &rows {
            let idx: i64 = r.get("idx");
            if let (Some(kode), Some(jarak)) = (
                r.get::<Option<String>, _>("kode_aset"),
                r.get::<Option<f64>, _>("jarak"),
            ) {
                hasil.insert(indeks_baru[(idx - 1) as usize], (kode, jarak));
            }
        }
        Ok(hasil)
    }
}

/// Upsert metadata akurasi/foto hasil lapangan. Bidang yang kosong di
/// hasil lapangan tidak menghapus metadata existing (COALESCE), foto
/// bercap waktu hanya bisa naik menjadi true.
async fn simpan_akurasi_lapangan(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    feature_id: i64,
    fitur: &FiturLapangan,
    oleh: &str,
) -> Result<(), StoreError> {
    let ak = &fitur.akurasi;
    if !ak.terisi() && !ak.foto_bercap_waktu {
        return Ok(());
    }
    sqlx::query(
        "INSERT INTO metadata_akurasi_titik \
            (feature_id, akurasi_m, metode, alat_aplikasi, waktu_ambil, \
             foto_bercap_waktu, foto_ref, catatan, dibuat_oleh, diperbarui_oleh) \
         VALUES ($1, $2, $3, $4, $5::timestamptz, $6, $7, $8, $9, $9) \
         ON CONFLICT (feature_id) DO UPDATE SET \
            akurasi_m = COALESCE(EXCLUDED.akurasi_m, metadata_akurasi_titik.akurasi_m), \
            metode = COALESCE(EXCLUDED.metode, metadata_akurasi_titik.metode), \
            alat_aplikasi = COALESCE(EXCLUDED.alat_aplikasi, metadata_akurasi_titik.alat_aplikasi), \
            waktu_ambil = COALESCE(EXCLUDED.waktu_ambil, metadata_akurasi_titik.waktu_ambil), \
            foto_bercap_waktu = EXCLUDED.foto_bercap_waktu \
                                OR metadata_akurasi_titik.foto_bercap_waktu, \
            foto_ref = COALESCE(EXCLUDED.foto_ref, metadata_akurasi_titik.foto_ref), \
            catatan = COALESCE(EXCLUDED.catatan, metadata_akurasi_titik.catatan), \
            diperbarui_oleh = EXCLUDED.diperbarui_oleh, diperbarui_pada = now()",
    )
    .bind(feature_id)
    .bind(ak.akurasi_m)
    .bind(&ak.metode)
    .bind(&ak.alat_aplikasi)
    .bind(&ak.waktu_ambil)
    .bind(ak.foto_bercap_waktu)
    .bind(&ak.foto_ref)
    .bind(&ak.catatan)
    .bind(oleh)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

impl Store {
    /// Commit staging: terapkan baris baru dan berubah, lewati
    /// duplikat/konflik/tidak berubah. Baris berubah yang data
    /// servernya berubah lagi sesudah pratinjau dilewati sebagai
    /// konflik. Bila ada yang diterapkan dan status verifikasi unit
    /// diajukan/terverifikasi, status kembali ke draf dengan riwayat
    /// 'impor_lapangan' (perlu verifikasi ulang tahap 2).
    pub async fn commit_impor_lapangan(
        &self,
        batch_id: i64,
        oleh: &str,
        peran: Role,
    ) -> Result<HasilCommitLapangan, StoreError> {
        let mut tx = self.pool.begin().await?;
        let batch = sqlx::query(
            "SELECT network_id, nama_file, status FROM qfield_impor_batch \
             WHERE id = $1 FOR UPDATE",
        )
        .bind(batch_id)
        .fetch_optional(&mut *tx)
        .await?;
        let Some(batch) = batch else {
            return aturan("batch impor lapangan tidak ditemukan");
        };
        let network_id: i64 = batch.get("network_id");
        let nama_file: String = batch.get("nama_file");
        let status_batch: String = batch.get("status");
        match status_batch.as_str() {
            "staged" => {}
            "committed" => return konflik("batch impor lapangan sudah di-commit"),
            "dibatalkan" => return konflik("batch impor lapangan sudah dibatalkan"),
            lain => return konflik(format!("status batch tidak dikenal: {lain}")),
        }

        let baris_rows = sqlx::query(
            "SELECT id, klasifikasi, data, sidik_saat_staging \
             FROM qfield_impor_baris WHERE batch_id = $1 ORDER BY id FOR UPDATE",
        )
        .bind(batch_id)
        .fetch_all(&mut *tx)
        .await?;

        // Isi existing dimuat sekali untuk pemeriksaan sidik baris
        // berubah; baris baru yang diterapkan tidak mengubah sidik
        // fitur existing.
        let existing_rows = fitur_unit_tx(&mut tx, network_id).await?;
        let mut diterapkan: i64 = 0;
        let mut dilewati: i64 = 0;
        for r in &baris_rows {
            let baris_id: i64 = r.get("id");
            let klasifikasi: String = r.get("klasifikasi");
            let data: Value = r.get("data");
            let fitur: FiturLapangan = serde_json::from_value(data)
                .map_err(|e| StoreError::Data(format!("data staging tidak terbaca: {e}")))?;
            let mut hasil = "dilewati";
            let mut alasan: Option<String> = None;
            let mut feature_id_hasil: Option<i64> = None;

            match klasifikasi.as_str() {
                "baru" => {
                    let a = &fitur.atribut;
                    let geometry = fitur
                        .geometry
                        .as_ref()
                        .ok_or_else(|| StoreError::Data("baris baru tanpa geometri".into()))?;
                    let row = sqlx::query(&format!(
                        "INSERT INTO features \
                            (network_id, feature_type, geom, nama, diameter_mm, material, \
                             tahun_pasang, kondisi, status, kapasitas_m3, debit_lps, elevasi_m, \
                             tahun_bangun, sumber_dana, head_m, daya_kw, kedalaman_m, \
                             jenis_pompa, fungsi) \
                         VALUES ($1, $2, ST_SetSRID(ST_GeomFromGeoJSON($3), 4326), $4, $5, $6, \
                                 $7, $8, COALESCE($9, 'aktif'), $10, $11, $12, $13, $14, $15, \
                                 $16, $17, $18, $19) \
                         RETURNING {FITUR_COLS}"
                    ))
                    .bind(network_id)
                    .bind(&fitur.feature_type)
                    .bind(geometry.to_string())
                    .bind(&a.nama)
                    .bind(a.diameter_mm.map(|n| n as i32))
                    .bind(&a.material)
                    .bind(a.tahun_pasang.map(|n| n as i16))
                    .bind(&a.kondisi)
                    .bind(&a.status)
                    .bind(a.kapasitas_m3)
                    .bind(a.debit_lps)
                    .bind(a.elevasi_m)
                    .bind(a.tahun_bangun.map(|n| n as i16))
                    .bind(&a.sumber_dana)
                    .bind(a.head_m)
                    .bind(a.daya_kw)
                    .bind(a.kedalaman_m)
                    .bind(&a.jenis_pompa)
                    .bind(&a.fungsi)
                    .fetch_one(&mut *tx)
                    .await?;
                    let tersimpan = fitur_dari_baris(&row)?;
                    sqlx::query(
                        "INSERT INTO feature_riwayat (feature_id, aksi, diubah_oleh, sesudah) \
                         VALUES ($1, 'tambah', $2, $3)",
                    )
                    .bind(tersimpan.id)
                    .bind(oleh)
                    .bind(fitur_geojson(&tersimpan))
                    .execute(&mut *tx)
                    .await?;
                    simpan_akurasi_lapangan(&mut tx, tersimpan.id, &fitur, oleh).await?;
                    hasil = "diterapkan";
                    feature_id_hasil = Some(tersimpan.id);
                }
                "berubah" => {
                    let existing = fitur
                        .arsgis_id
                        .and_then(|id| existing_rows.iter().find(|f| f.arsgis_id == Some(id)))
                        .or_else(|| {
                            fitur.kode_aset.as_deref().and_then(|kode| {
                                existing_rows
                                    .iter()
                                    .find(|f| f.kode_aset.as_deref() == Some(kode))
                            })
                        });
                    match existing {
                        None => {
                            alasan = Some(
                                "aset sudah tidak ada di unit ini saat commit".to_string(),
                            );
                        }
                        Some(existing) => {
                            let sidik_staging: Option<String> = r.get("sidik_saat_staging");
                            if sidik_staging.as_deref() != Some(sidik_fitur(existing).as_str()) {
                                alasan = Some(
                                    "data aset berubah di server sesudah pratinjau; ekspor paket baru dan periksa ulang"
                                        .to_string(),
                                );
                            } else {
                                let feature_id = existing.arsgis_id.unwrap_or_default();
                                let sebelum_row = sqlx::query(&format!(
                                    "SELECT {FITUR_COLS} FROM features \
                                     WHERE id = $1 AND deleted_at IS NULL FOR UPDATE"
                                ))
                                .bind(feature_id)
                                .fetch_optional(&mut *tx)
                                .await?;
                                match sebelum_row {
                                    None => {
                                        alasan = Some(
                                            "aset sudah tidak ada di unit ini saat commit"
                                                .to_string(),
                                        );
                                    }
                                    Some(sebelum_row) => {
                                        let sebelum = fitur_dari_baris(&sebelum_row)?;
                                        let a = &fitur.atribut;
                                        let geometry = fitur.geometry.as_ref().ok_or_else(|| {
                                            StoreError::Data(
                                                "baris berubah tanpa geometri".into(),
                                            )
                                        })?;
                                        let sesudah_row = sqlx::query(&format!(
                                            "UPDATE features SET nama = $2, diameter_mm = $3, \
                                                material = $4, tahun_pasang = $5, kondisi = $6, \
                                                status = COALESCE($7, 'aktif'), kapasitas_m3 = $8, \
                                                debit_lps = $9, elevasi_m = $10, tahun_bangun = $11, \
                                                sumber_dana = $12, head_m = $13, daya_kw = $14, \
                                                kedalaman_m = $15, jenis_pompa = $16, fungsi = $17, \
                                                geom = ST_SetSRID(ST_GeomFromGeoJSON($18), 4326) \
                                             WHERE id = $1 RETURNING {FITUR_COLS}"
                                        ))
                                        .bind(feature_id)
                                        .bind(&a.nama)
                                        .bind(a.diameter_mm.map(|n| n as i32))
                                        .bind(&a.material)
                                        .bind(a.tahun_pasang.map(|n| n as i16))
                                        .bind(&a.kondisi)
                                        .bind(&a.status)
                                        .bind(a.kapasitas_m3)
                                        .bind(a.debit_lps)
                                        .bind(a.elevasi_m)
                                        .bind(a.tahun_bangun.map(|n| n as i16))
                                        .bind(&a.sumber_dana)
                                        .bind(a.head_m)
                                        .bind(a.daya_kw)
                                        .bind(a.kedalaman_m)
                                        .bind(&a.jenis_pompa)
                                        .bind(&a.fungsi)
                                        .bind(geometry.to_string())
                                        .fetch_one(&mut *tx)
                                        .await?;
                                        let sesudah = fitur_dari_baris(&sesudah_row)?;
                                        let snap_sebelum = fitur_geojson(&sebelum);
                                        let snap_sesudah = fitur_geojson(&sesudah);
                                        if snap_sebelum != snap_sesudah {
                                            sqlx::query(
                                                "INSERT INTO feature_riwayat \
                                                    (feature_id, aksi, diubah_oleh, sebelum, sesudah) \
                                                 VALUES ($1, 'ubah', $2, $3, $4)",
                                            )
                                            .bind(feature_id)
                                            .bind(oleh)
                                            .bind(snap_sebelum)
                                            .bind(snap_sesudah)
                                            .execute(&mut *tx)
                                            .await?;
                                        }
                                        simpan_akurasi_lapangan(
                                            &mut tx,
                                            feature_id,
                                            &fitur,
                                            oleh,
                                        )
                                        .await?;
                                        hasil = "diterapkan";
                                        feature_id_hasil = Some(feature_id);
                                    }
                                }
                            }
                        }
                    }
                }
                "duplikat" => {
                    alasan = Some("duplikat tidak diterapkan".to_string());
                }
                "konflik" => {
                    alasan = Some("konflik tidak diterapkan; perbaiki lalu impor ulang".to_string());
                }
                "tidak_berubah" => {
                    alasan = Some("isi sama dengan data server".to_string());
                }
                lain => {
                    alasan = Some(format!("klasifikasi tidak dikenal: {lain}"));
                }
            }

            if hasil == "diterapkan" {
                diterapkan += 1;
            } else {
                dilewati += 1;
            }
            sqlx::query(
                "UPDATE qfield_impor_baris \
                 SET hasil_commit = $2, hasil_alasan = $3, feature_id_hasil = $4 \
                 WHERE id = $1",
            )
            .bind(baris_id)
            .bind(hasil)
            .bind(&alasan)
            .bind(feature_id_hasil)
            .execute(&mut *tx)
            .await?;
        }

        // Status verifikasi: perubahan hasil lapangan pada unit yang
        // sedang diajukan/terverifikasi mengembalikan status ke draf.
        let status_row = sqlx::query(
            "SELECT status, tahap, putaran::bigint AS putaran \
             FROM verifikasi_data WHERE network_id = $1 FOR UPDATE",
        )
        .bind(network_id)
        .fetch_optional(&mut *tx)
        .await?;
        let (status_sebelum, tahap_sebelum, putaran) = match &status_row {
            Some(r) => (
                r.get::<String, _>("status"),
                r.get::<String, _>("tahap"),
                r.get::<i64, _>("putaran"),
            ),
            None => ("draf".to_string(), "pengaju".to_string(), 0),
        };
        let mut status_sesudah = status_sebelum.clone();
        if diterapkan > 0
            && matches!(status_sebelum.as_str(), "diajukan" | "terverifikasi")
        {
            sqlx::query(
                "UPDATE verifikasi_data \
                 SET status = 'draf', tahap = 'pengaju', \
                     ditetapkan_oleh = NULL, ditetapkan_pada = NULL, \
                     diperbarui_oleh = $2, diperbarui_pada = now() \
                 WHERE network_id = $1",
            )
            .bind(network_id)
            .bind(oleh)
            .execute(&mut *tx)
            .await?;
            sqlx::query(
                "INSERT INTO verifikasi_riwayat \
                    (network_id, putaran, aksi, status_sebelum, status_sesudah, \
                     tahap_sebelum, tahap_sesudah, catatan, hasil_validasi, pelaku, peran) \
                 VALUES ($1, $2, 'impor_lapangan', $3, 'draf', $4, 'pengaju', $5, \
                         '[]'::jsonb, $6, $7)",
            )
            .bind(network_id)
            .bind(putaran as i32)
            .bind(&status_sebelum)
            .bind(&tahap_sebelum)
            .bind(format!(
                "Impor hasil lapangan batch #{batch_id} ({nama_file}): {diterapkan} baris diterapkan, {dilewati} dilewati. Data perlu verifikasi ulang."
            ))
            .bind(oleh)
            .bind(peran.as_str())
            .execute(&mut *tx)
            .await?;
            status_sesudah = "draf".to_string();
        }

        sqlx::query(
            "UPDATE qfield_impor_batch \
             SET status = 'committed', commit_oleh = $2, commit_pada = now(), \
                 status_verifikasi_sebelum = $3, status_verifikasi_sesudah = $4, \
                 ringkasan = ringkasan || jsonb_build_object( \
                     'diterapkan', $5::bigint, 'dilewati', $6::bigint) \
             WHERE id = $1",
        )
        .bind(batch_id)
        .bind(oleh)
        .bind(&status_sebelum)
        .bind(&status_sesudah)
        .bind(diterapkan)
        .bind(dilewati)
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;

        let detail = self
            .detail_batch_lapangan(batch_id)
            .await?
            .ok_or_else(|| StoreError::Data("batch impor lapangan tidak ditemukan".into()))?;
        Ok(HasilCommitLapangan {
            batch: detail.batch,
            diterapkan,
            dilewati,
            status_verifikasi_sebelum: status_sebelum,
            status_verifikasi_sesudah: status_sesudah,
        })
    }

    /// Batalkan batch yang masih staged. Batch committed tidak bisa
    /// dibatalkan dari sini (perubahan sudah masuk data; perbaiki lewat
    /// editor aset dan verifikasi ulang).
    pub async fn batal_impor_lapangan(
        &self,
        batch_id: i64,
        oleh: &str,
    ) -> Result<BatchLapanganRow, StoreError> {
        let hasil = sqlx::query(
            "UPDATE qfield_impor_batch \
             SET status = 'dibatalkan', dibatalkan_oleh = $2, dibatalkan_pada = now() \
             WHERE id = $1 AND status = 'staged'",
        )
        .bind(batch_id)
        .bind(oleh)
        .execute(&self.pool)
        .await?;
        if hasil.rows_affected() == 0 {
            let status: Option<String> = sqlx::query_scalar(
                "SELECT status FROM qfield_impor_batch WHERE id = $1",
            )
            .bind(batch_id)
            .fetch_optional(&self.pool)
            .await?;
            return match status.as_deref() {
                None => aturan("batch impor lapangan tidak ditemukan"),
                Some("committed") => {
                    konflik("batch sudah di-commit dan tidak bisa dibatalkan")
                }
                Some("dibatalkan") => konflik("batch sudah dibatalkan"),
                Some(lain) => konflik(format!("status batch tidak dikenal: {lain}")),
            };
        }
        let detail = self
            .detail_batch_lapangan(batch_id)
            .await?
            .ok_or_else(|| StoreError::Data("batch impor lapangan tidak ditemukan".into()))?;
        Ok(detail.batch)
    }
}

/// Fitur existing satu unit di dalam transaksi commit (untuk sidik).
async fn fitur_unit_tx(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    network_id: i64,
) -> Result<Vec<FiturLapangan>, StoreError> {
    // Baca lewat pool transaksi dengan query yang sama seperti fitur_unit,
    // tetapi di dalam transaksi supaya sidik konsisten dengan commit.
    let rows = sqlx::query(
        "SELECT f.id, f.kode_aset, f.network_id, f.feature_type, f.nama, f.diameter_mm, \
                f.material, f.tahun_pasang, f.kondisi, f.status, \
                f.kapasitas_m3::float8 AS kapasitas_m3, f.debit_lps::float8 AS debit_lps, \
                f.elevasi_m::float8 AS elevasi_m, f.tahun_bangun, f.sumber_dana, \
                f.head_m::float8 AS head_m, f.daya_kw::float8 AS daya_kw, \
                f.kedalaman_m::float8 AS kedalaman_m, f.jenis_pompa, f.fungsi, \
                ST_AsGeoJSON(f.geom)::text AS geometry, \
                m.akurasi_m, m.metode, m.alat_aplikasi, \
                to_char(m.waktu_ambil, 'YYYY-MM-DD\"T\"HH24:MI:SSOF') AS waktu_ambil, \
                COALESCE(m.foto_bercap_waktu, false) AS foto_bercap_waktu, \
                m.foto_ref, m.catatan \
         FROM features f \
         LEFT JOIN metadata_akurasi_titik m ON m.feature_id = f.id \
         WHERE f.network_id = $1 AND f.deleted_at IS NULL",
    )
    .bind(network_id)
    .fetch_all(&mut **tx)
    .await?;
    let mut daftar = Vec::with_capacity(rows.len());
    for r in &rows {
        let feature_type: String = r.get("feature_type");
        let geometry_text: String = r.get("geometry");
        daftar.push(FiturLapangan {
            layer: layer_untuk(&feature_type).to_string(),
            arsgis_id: Some(r.get("id")),
            kode_aset: Some(r.get("kode_aset")),
            network_id: Some(r.get("network_id")),
            feature_type,
            geometry: Some(
                serde_json::from_str(&geometry_text)
                    .map_err(|e| StoreError::Data(format!("geometri fitur tidak terbaca: {e}")))?,
            ),
            atribut: AtributLapangan {
                nama: r.get("nama"),
                diameter_mm: r.get::<Option<i32>, _>("diameter_mm").map(i64::from),
                material: r.get("material"),
                tahun_pasang: r.get::<Option<i16>, _>("tahun_pasang").map(i64::from),
                kondisi: r.get("kondisi"),
                status: Some(r.get("status")),
                kapasitas_m3: r.get("kapasitas_m3"),
                debit_lps: r.get("debit_lps"),
                elevasi_m: r.get("elevasi_m"),
                tahun_bangun: r.get::<Option<i16>, _>("tahun_bangun").map(i64::from),
                sumber_dana: r.get("sumber_dana"),
                head_m: r.get("head_m"),
                daya_kw: r.get("daya_kw"),
                kedalaman_m: r.get("kedalaman_m"),
                jenis_pompa: r.get("jenis_pompa"),
                fungsi: r.get("fungsi"),
            },
            akurasi: AkurasiLapangan {
                akurasi_m: r.get("akurasi_m"),
                metode: r.get("metode"),
                alat_aplikasi: r.get("alat_aplikasi"),
                waktu_ambil: r.get("waktu_ambil"),
                foto_ref: r.get("foto_ref"),
                foto_bercap_waktu: r.get("foto_bercap_waktu"),
                catatan: r.get("catatan"),
            },
            sidik_ekspor: None,
            galat_parse: None,
        });
    }
    Ok(daftar)
}

#[cfg(test)]
mod tests {
    use super::*;
    use pipa_core::qfield::LAYER_SR;
    use sqlx::PgPool;

    fn paket_contoh() -> PaketLapangan {
        let mut sr = FiturLapangan {
            layer: LAYER_SR.to_string(),
            arsgis_id: Some(11),
            kode_aset: Some("0001-sr-000011".into()),
            network_id: Some(7),
            feature_type: "sr".into(),
            geometry: Some(json!({ "type": "Point", "coordinates": [107.1, -6.8] })),
            atribut: AtributLapangan {
                nama: Some("SR Contoh".into()),
                status: Some("aktif".into()),
                ..Default::default()
            },
            akurasi: AkurasiLapangan {
                akurasi_m: Some(3.5),
                metode: Some("gnss_ponsel".into()),
                alat_aplikasi: Some("QField".into()),
                waktu_ambil: Some("2026-12-22T09:30:00+07:00".into()),
                foto_ref: Some("DCIM/foto-sr.jpg".into()),
                foto_bercap_waktu: true,
                catatan: None,
            },
            ..Default::default()
        };
        sr.sidik_ekspor = Some(sidik_fitur(&sr));
        let mut pipa = FiturLapangan {
            layer: LAYER_PIPA.to_string(),
            arsgis_id: Some(12),
            kode_aset: Some("0001-pipa-000012".into()),
            network_id: Some(7),
            feature_type: "pipa".into(),
            geometry: Some(json!({
                "type": "LineString",
                "coordinates": [[107.1, -6.8], [107.11, -6.81]]
            })),
            atribut: AtributLapangan {
                diameter_mm: Some(110),
                material: Some("PVC".into()),
                status: Some("aktif".into()),
                fungsi: Some("distribusi".into()),
                ..Default::default()
            },
            ..Default::default()
        };
        pipa.sidik_ekspor = Some(sidik_fitur(&pipa));
        PaketLapangan {
            info: InfoPaket {
                versi_skema: VERSI_SKEMA_PAKET,
                network_id: 7,
                nama_unit: "Unit Contoh".into(),
                desa_id: Some(1),
                desa_nama: Some("Desa Contoh".into()),
                kecamatan: Some("Kecamatan Contoh".into()),
                kode_simspam: Some("SIM-001".into()),
                kode_kemendagri_desa: None,
                status_verifikasi: "draf".into(),
                dibuat_pada: "2026-12-22T10:00:00+07:00".into(),
                dibuat_oleh: "uji".into(),
            },
            fitur: vec![sr, pipa],
            batas_desa: Some(BatasDesaPaket {
                kode_bps: "3203012001".into(),
                kecamatan: "Kecamatan Contoh".into(),
                desa: "Desa Contoh".into(),
                geometry: json!({
                    "type": "MultiPolygon",
                    "coordinates": [[[[107.0, -6.9], [107.2, -6.9], [107.2, -6.7], [107.0, -6.9]]]]
                }),
            }),
        }
    }

    #[tokio::test]
    async fn geopackage_bolak_balik_terbaca_kembali() {
        let paket = paket_contoh();
        let bytes = tulis_gpkg(&paket).await.unwrap();
        assert!(bytes.starts_with(b"SQLite format 3\0"));

        // Struktur GeoPackage terbaca kembali sebagai SQLite biasa.
        let path = berkas_sementara();
        std::fs::write(&path, &bytes).unwrap();
        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(
                sqlx::sqlite::SqliteConnectOptions::new()
                    .filename(&path)
                    .read_only(true),
            )
            .await
            .unwrap();
        let application_id: i64 = sqlx::query_scalar("PRAGMA application_id")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(application_id, 1196444487); // 'GPKG'
        let layer: Vec<String> =
            sqlx::query_scalar("SELECT table_name FROM gpkg_contents ORDER BY table_name")
                .fetch_all(&pool)
                .await
                .unwrap();
        assert_eq!(
            layer,
            vec!["aset", "batas_desa", "hidran_umum", "info_paket", "pipa", "sr"]
        );
        let geom_cols: Vec<(String, String)> = sqlx::query_as(
            "SELECT table_name, geometry_type_name FROM gpkg_geometry_columns ORDER BY table_name",
        )
        .fetch_all(&pool)
        .await
        .unwrap();
        assert!(geom_cols.contains(&("pipa".into(), "MULTILINESTRING".into())));
        assert!(geom_cols.contains(&("sr".into(), "POINT".into())));
        pool.close().await;
        hapus_berkas_sementara(&path);

        // Isi terbaca kembali sama, termasuk sidik dan metadata akurasi.
        let baca = baca_gpkg(&bytes).await.unwrap();
        assert_eq!(baca.batas_diabaikan, 1);
        assert_eq!(baca.info.as_ref().unwrap().network_id, 7);
        assert_eq!(baca.info.as_ref().unwrap().kode_simspam.as_deref(), Some("SIM-001"));
        assert_eq!(baca.fitur.len(), 2);
        for asli in &paket.fitur {
            let mut kembali = baca
                .fitur
                .iter()
                .find(|f| f.arsgis_id == asli.arsgis_id)
                .unwrap()
                .clone();
            assert!(normalisasi_dan_validasi(&mut kembali).is_empty());
            assert_eq!(kembali.geometry, asli.geometry, "{}", asli.feature_type);
            assert_eq!(sidik_fitur(&kembali), sidik_fitur(asli), "{}", asli.feature_type);
        }
    }

    #[tokio::test]
    async fn berkas_rusak_dan_format_salah_ditolak() {
        assert!(baca_gpkg(b"bukan sqlite").await.is_err());
        assert!(baca_gpkg(b"SQLite format 3\0sampah").await.is_err());
        // SQLite sah tetapi bukan GeoPackage paket lapangan.
        let path = berkas_sementara();
        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(
                sqlx::sqlite::SqliteConnectOptions::new()
                    .filename(&path)
                    .create_if_missing(true),
            )
            .await
            .unwrap();
        sqlx::query("CREATE TABLE lain (id INTEGER)")
            .execute(&pool)
            .await
            .unwrap();
        pool.close().await;
        let bytes = std::fs::read(&path).unwrap();
        hapus_berkas_sementara(&path);
        assert!(baca_gpkg(&bytes).await.is_err());
    }

    #[ignore = "butuh database PostgreSQL"]
    #[sqlx::test(migrator = "crate::MIGRATOR")]
    async fn impor_lapangan_staging_commit_dan_reset_verifikasi(pool: PgPool) {
        let store = Store::from_pool(pool.clone());
        sqlx::query(
            "INSERT INTO ref_batas_desa (kode_bps, kecamatan, desa, geom) \
             VALUES ('3203012001', 'Kecamatan Contoh', 'Desa Contoh', \
                 ST_Multi(ST_MakeEnvelope(107.0, -6.9, 107.2, -6.7, 4326)))",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO ref_desa (id, nama, kecamatan, kode_bps, jp_kk) \
             VALUES (1, 'Desa Contoh', 'Kecamatan Contoh', '3203012001', 150)",
        )
        .execute(&pool)
        .await
        .unwrap();
        let unit: i64 = sqlx::query_scalar(
            "INSERT INTO networks (nama, unit_spam_id, desa_id) \
             VALUES ('Unit Contoh', 1, 1) RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        let sr_lama: i64 = sqlx::query_scalar(
            "INSERT INTO features (network_id, feature_type, geom, nama) \
             VALUES ($1, 'sr', ST_SetSRID(ST_MakePoint(107.1, -6.8), 4326), 'SR Lama') \
             RETURNING id",
        )
        .bind(unit)
        .fetch_one(&pool)
        .await
        .unwrap();
        // Unit sudah terverifikasi sebelum impor lapangan.
        sqlx::query(
            "INSERT INTO verifikasi_data \
                (network_id, status, tahap, putaran, diperbarui_oleh) \
             VALUES ($1, 'terverifikasi', 'selesai', 1, 'admin1')",
        )
        .bind(unit)
        .execute(&pool)
        .await
        .unwrap();

        // Paket ekspor berisi SR lama; hasil lapangan mengubah kondisinya,
        // menambah SR baru, dan satu SR duplikat nyaris sama.
        let paket = store.paket_lapangan(unit, "uji").await.unwrap().unwrap();
        assert_eq!(paket.fitur.len(), 1);
        assert!(paket.batas_desa.is_some());
        let mut hasil = paket.clone();
        hasil.fitur[0].atribut.kondisi = Some("rusak_ringan".into());
        hasil.fitur[0].akurasi.akurasi_m = Some(4.0);
        hasil.fitur[0].akurasi.foto_ref = Some("DCIM/sr-lama.jpg".into());
        hasil.fitur[0].akurasi.foto_bercap_waktu = true;
        let sr_baru = FiturLapangan {
            layer: LAYER_SR.to_string(),
            network_id: Some(unit),
            feature_type: "sr".into(),
            geometry: Some(json!({ "type": "Point", "coordinates": [107.12, -6.82] })),
            atribut: AtributLapangan { nama: Some("SR Baru".into()), ..Default::default() },
            akurasi: AkurasiLapangan { akurasi_m: Some(12.0), ..Default::default() },
            ..Default::default()
        };
        let sr_duplikat = FiturLapangan {
            geometry: Some(json!({ "type": "Point", "coordinates": [107.100001, -6.8] })),
            atribut: AtributLapangan { nama: Some("SR Sama".into()), ..Default::default() },
            ..sr_baru.clone()
        };
        hasil.fitur.push(sr_baru);
        hasil.fitur.push(sr_duplikat);
        let bytes = tulis_gpkg(&hasil).await.unwrap();

        let detail = store
            .stage_impor_lapangan(unit, "hasil.gpkg", &bytes, "abc", "kpspam1")
            .await
            .unwrap();
        assert_eq!(detail.batch.ringkasan["baru"], json!(1));
        assert_eq!(detail.batch.ringkasan["berubah"], json!(1));
        assert_eq!(detail.batch.ringkasan["duplikat"], json!(1));
        assert_eq!(detail.batch.ringkasan["batas_desa_diabaikan"], json!(1));

        let commit = store
            .commit_impor_lapangan(detail.batch.id, "kpspam1", Role::Kpspam)
            .await
            .unwrap();
        assert_eq!(commit.diterapkan, 2);
        assert_eq!(commit.dilewati, 1);
        assert_eq!(commit.status_verifikasi_sebelum, "terverifikasi");
        assert_eq!(commit.status_verifikasi_sesudah, "draf");

        let kondisi: Option<String> =
            sqlx::query_scalar("SELECT kondisi FROM features WHERE id = $1")
                .bind(sr_lama)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(kondisi.as_deref(), Some("rusak_ringan"));
        let foto_ref: Option<String> = sqlx::query_scalar(
            "SELECT foto_ref FROM metadata_akurasi_titik WHERE feature_id = $1",
        )
        .bind(sr_lama)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(foto_ref.as_deref(), Some("DCIM/sr-lama.jpg"));
        let jumlah_sr: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM features WHERE network_id = $1 AND feature_type = 'sr' \
             AND deleted_at IS NULL",
        )
        .bind(unit)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(jumlah_sr, 2);
        let riwayat: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM verifikasi_riwayat \
             WHERE network_id = $1 AND aksi = 'impor_lapangan'",
        )
        .bind(unit)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(riwayat, 1);
        // Commit kedua ditolak.
        assert!(store
            .commit_impor_lapangan(detail.batch.id, "kpspam1", Role::Kpspam)
            .await
            .is_err());
    }
}
