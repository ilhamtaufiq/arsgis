//! Keluaran dan kesiapan serah terima (penyesuaian KAK tahap 6):
//! layer cakupan layanan Perumdam (migrasi 0039), data profil
//! desa/sistem, dan fitur album peta A3.
//!
//! Aturan murni ada di `pipa_core::keluaran`. Pemanggil (pipa-api)
//! wajib memeriksa izin dan scope unit sebelum memanggil; modul ini
//! tidak tahu peran. Batasan data ditegakkan di query:
//! - profil publik dan album hanya unit berstatus terverifikasi
//!   tahap 2, tanpa fitur `sr` (titik SR/pelanggan); SR hanya jumlah
//!   agregat dari kinerja triwulan;
//! - cakupan Perumdam kosong sampai admin mengimpor; baris terhapus
//!   lunak tidak tampil ke publik/peta.

use pipa_core::interop::jenis_untuk_layer;
use pipa_core::keluaran::{
    geojson_perumdam, saring_fitur_album, ImporPerumdamIsian, RingkasanPerumdam,
    SistemProfil,
};
use serde::Serialize;
use serde_json::{json, Value};
use sqlx::Row;

use crate::{Store, StoreError};

/// Satu baris cakupan Perumdam tersimpan.
#[derive(Debug, Clone, Serialize)]
pub struct CakupanPerumdamRow {
    pub id: i64,
    pub nama_wilayah: String,
    pub geometri: Value,
    pub sumber: String,
    pub tanggal_data: String,
    pub catatan: Option<String>,
    pub luas_km2: f64,
    pub batch_id: String,
    pub diunggah_oleh: String,
    pub diunggah_pada: String,
}

/// Satu baris riwayat unggah cakupan Perumdam.
#[derive(Debug, Clone, Serialize)]
pub struct RiwayatPerumdamRow {
    pub id: i64,
    pub batch_id: String,
    pub sumber: String,
    pub tanggal_data: String,
    pub catatan: Option<String>,
    pub jumlah_fitur: i64,
    pub jumlah_titik: i64,
    pub total_luas_km2: f64,
    pub diunggah_oleh: String,
    pub diunggah_pada: String,
}

/// Data album peta A3 satu desa/kecamatan, siap dirender klien sebagai
/// peta vektor skematik (tanpa basemap raster) plus ringkasan tabel.
#[derive(Debug, Clone, Serialize)]
pub struct AlbumPeta {
    /// desa | kecamatan
    pub cakupan: String,
    pub judul: String,
    pub kecamatan: Option<String>,
    pub desa: Option<String>,
    /// Fitur GeoJSON terverifikasi non-SR (aset, pipa, hidran umum)
    /// beserta batas desa; tanpa titik SR dan properti pribadi.
    pub fitur: Value,
    /// Layer cakupan Perumdam aktif (GeoJSON), untuk konteks wilayah.
    pub perumdam: Value,
    pub jumlah_fitur: i64,
    pub jumlah_pipa: i64,
    pub jumlah_hidran_umum: i64,
    pub jumlah_aset_lain: i64,
    pub panjang_pipa_m: f64,
    /// SR hanya agregat jumlah dari kinerja sistem terverifikasi.
    pub sr_terpasang: i64,
    pub sr_mengalir: i64,
    pub jumlah_sistem_terverifikasi: i64,
    /// True bila fitur dipotong batas album; dinyatakan di dokumen.
    pub terpotong: bool,
    pub tanggal_data: String,
    pub atribusi: String,
    pub keterbatasan: String,
}

/// Batas fitur satu album supaya berkas dan render klien tetap wajar.
pub const ALBUM_FITUR_MAKS: usize = 20_000;

const PERUMDAM_COLS: &str = "id, nama_wilayah, geometri, sumber, \
    tanggal_data::text AS tanggal_data, catatan, luas_km2, batch_id, \
    diunggah_oleh, to_char(diunggah_pada, 'YYYY-MM-DD HH24:MI') AS diunggah_pada";

fn perumdam_row(r: &sqlx::postgres::PgRow) -> CakupanPerumdamRow {
    CakupanPerumdamRow {
        id: r.get("id"),
        nama_wilayah: r.get("nama_wilayah"),
        geometri: r.get("geometri"),
        sumber: r.get("sumber"),
        tanggal_data: r.get("tanggal_data"),
        catatan: r.get("catatan"),
        luas_km2: r.get("luas_km2"),
        batch_id: r.get("batch_id"),
        diunggah_oleh: r.get("diunggah_oleh"),
        diunggah_pada: r.get("diunggah_pada"),
    }
}

impl Store {
    /// Daftar cakupan Perumdam aktif (belum dihapus lunak).
    pub async fn perumdam_daftar(&self) -> Result<Vec<CakupanPerumdamRow>, StoreError> {
        let rows = sqlx::query(&format!(
            "SELECT {PERUMDAM_COLS} FROM cakupan_perumdam \
             WHERE dihapus_pada IS NULL ORDER BY nama_wilayah, id"
        ))
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.iter().map(perumdam_row).collect())
    }

    /// Ringkasan agregat cakupan Perumdam aktif untuk dasbor.
    pub async fn perumdam_ringkasan(&self) -> Result<RingkasanPerumdam, StoreError> {
        let row = sqlx::query(
            "SELECT COUNT(*)::bigint AS jumlah, \
                    COALESCE(SUM(luas_km2), 0)::float8 AS total_luas, \
                    (SELECT sumber FROM cakupan_perumdam WHERE dihapus_pada IS NULL \
                     ORDER BY diunggah_pada DESC, id DESC LIMIT 1) AS sumber_terakhir, \
                    (SELECT tanggal_data::text FROM cakupan_perumdam \
                     WHERE dihapus_pada IS NULL \
                     ORDER BY tanggal_data DESC, id DESC LIMIT 1) AS tanggal_terakhir \
             FROM cakupan_perumdam WHERE dihapus_pada IS NULL",
        )
        .fetch_one(&self.pool)
        .await?;
        Ok(RingkasanPerumdam {
            jumlah_wilayah: row.get("jumlah"),
            total_luas_km2: row.get("total_luas"),
            sumber_terakhir: row.get("sumber_terakhir"),
            tanggal_data_terakhir: row.get("tanggal_terakhir"),
        })
    }

    /// GeoJSON layer cakupan Perumdam aktif.
    pub async fn perumdam_geojson(&self) -> Result<Value, StoreError> {
        let daftar = self.perumdam_daftar().await?;
        let baris: Vec<(i64, String, Value, String, String, f64)> = daftar
            .into_iter()
            .map(|r| {
                (
                    r.id,
                    r.nama_wilayah,
                    r.geometri,
                    r.sumber,
                    r.tanggal_data,
                    r.luas_km2,
                )
            })
            .collect();
        Ok(geojson_perumdam(&baris))
    }

    /// Simpan impor Perumdam yang sudah tervalidasi pipa-core beserta
    /// riwayat unggahnya, dalam satu transaksi.
    pub async fn perumdam_impor(
        &self,
        isian: &ImporPerumdamIsian,
        oleh: &str,
    ) -> Result<Vec<CakupanPerumdamRow>, StoreError> {
        let batch_id = format!(
            "perumdam-{}-{}",
            isian.tanggal_data.replace('-', ""),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_millis())
                .unwrap_or_default()
        );
        let mut tx = self.pool.begin().await?;
        sqlx::query(
            "INSERT INTO cakupan_perumdam_riwayat \
             (batch_id, sumber, tanggal_data, catatan, jumlah_fitur, \
              jumlah_titik, total_luas_km2, diunggah_oleh) \
             VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8)",
        )
        .bind(&batch_id)
        .bind(&isian.sumber)
        .bind(&isian.tanggal_data)
        .bind(&isian.catatan)
        .bind(isian.pratinjau.jumlah_fitur as i32)
        .bind(isian.pratinjau.jumlah_titik as i32)
        .bind(isian.pratinjau.total_luas_km2)
        .bind(oleh)
        .execute(&mut *tx)
        .await?;
        let mut hasil = Vec::with_capacity(isian.wilayah.len());
        for wilayah in &isian.wilayah {
            let row = sqlx::query(&format!(
                "INSERT INTO cakupan_perumdam \
                 (nama_wilayah, geometri, sumber, tanggal_data, catatan, \
                  luas_km2, batch_id, diunggah_oleh) \
                 VALUES ($1, $2, $3, $4::date, $5, $6, $7, $8) \
                 RETURNING {PERUMDAM_COLS}"
            ))
            .bind(&wilayah.nama_wilayah)
            .bind(&wilayah.geometri)
            .bind(&isian.sumber)
            .bind(&isian.tanggal_data)
            .bind(&isian.catatan)
            .bind(wilayah.luas_km2)
            .bind(&batch_id)
            .bind(oleh)
            .fetch_one(&mut *tx)
            .await?;
            hasil.push(perumdam_row(&row));
        }
        tx.commit().await?;
        Ok(hasil)
    }

    /// Hapus lunak satu wilayah cakupan Perumdam beralasan (admin;
    /// izin diperiksa pipa-api). False bila tidak ada/sudah terhapus.
    pub async fn perumdam_hapus(
        &self,
        id: i64,
        oleh: &str,
        alasan: &str,
    ) -> Result<bool, StoreError> {
        let hasil = sqlx::query(
            "UPDATE cakupan_perumdam \
             SET dihapus_pada = now(), dihapus_oleh = $2, alasan_hapus = $3 \
             WHERE id = $1 AND dihapus_pada IS NULL",
        )
        .bind(id)
        .bind(oleh)
        .bind(alasan)
        .execute(&self.pool)
        .await?;
        Ok(hasil.rows_affected() > 0)
    }

    /// Riwayat unggah cakupan Perumdam, terbaru dulu.
    pub async fn perumdam_riwayat(&self) -> Result<Vec<RiwayatPerumdamRow>, StoreError> {
        let rows = sqlx::query(
            "SELECT id, batch_id, sumber, tanggal_data::text AS tanggal_data, \
                    catatan, jumlah_fitur::bigint AS jumlah_fitur, \
                    jumlah_titik::bigint AS jumlah_titik, total_luas_km2, \
                    diunggah_oleh, \
                    to_char(diunggah_pada, 'YYYY-MM-DD HH24:MI') AS diunggah_pada \
             FROM cakupan_perumdam_riwayat ORDER BY diunggah_pada DESC, id DESC \
             LIMIT 100",
        )
        .fetch_all(&self.pool)
        .await?;
        Ok(rows
            .iter()
            .map(|r| RiwayatPerumdamRow {
                id: r.get("id"),
                batch_id: r.get("batch_id"),
                sumber: r.get("sumber"),
                tanggal_data: r.get("tanggal_data"),
                catatan: r.get("catatan"),
                jumlah_fitur: r.get("jumlah_fitur"),
                jumlah_titik: r.get("jumlah_titik"),
                total_luas_km2: r.get("total_luas_km2"),
                diunggah_oleh: r.get("diunggah_oleh"),
                diunggah_pada: r.get("diunggah_pada"),
            })
            .collect())
    }

    /// Sistem untuk profil desa/sistem dalam scope. `hanya_terverifikasi`
    /// untuk profil publik; profil internal memuat status verifikasi
    /// per sistem. Neraca ringkas dihitung dari asumsi tersimpan
    /// tahap 4 bila datanya cukup.
    pub async fn profil_sistem_daftar(
        &self,
        scope: Option<&[i64]>,
        hanya_terverifikasi: bool,
    ) -> Result<Vec<SistemProfil>, StoreError> {
        let baris = self.ekspor_simamad(scope, hanya_terverifikasi).await?;
        let pengaturan = self.neraca_pengaturan().await?;
        let neraca = self.neraca_sistem_daftar(scope, &pengaturan.asumsi).await?;
        let neraca_per_unit: std::collections::HashMap<i64, _> =
            neraca.into_iter().map(|n| (n.network_id, n)).collect();
        Ok(baris
            .into_iter()
            .map(|b| {
                let jiwa = match (b.jiwa_sr, b.jiwa_non_sr) {
                    (None, None) => None,
                    (sr, non) => Some(sr.unwrap_or(0) + non.unwrap_or(0)),
                };
                let n = neraca_per_unit.get(&b.network_id);
                SistemProfil {
                    network_id: b.network_id,
                    nama_sistem: b.nama_sistem,
                    kode_simspam: b.kode_simspam,
                    desa: b.desa,
                    kecamatan: b.kecamatan,
                    bentuk_pengelola: b.bentuk_pengelola,
                    status_keaktifan: b.status_keaktifan,
                    status_verifikasi: b.status_verifikasi,
                    kinerja_tahun: b.kinerja_tahun,
                    kinerja_triwulan: b.kinerja_triwulan,
                    sr_terpasang: b.sr_terpasang,
                    sr_mengalir: b.sr_mengalir,
                    hu_terpasang: b.hu_terpasang,
                    hu_mengalir: b.hu_mengalir,
                    jiwa_terlayani: jiwa,
                    kontinuitas_jam_per_hari: b.kontinuitas_jam_per_hari,
                    status_keberfungsian: b.status_keberfungsian,
                    persen_keberfungsian: b.persen_keberfungsian,
                    kualitas_hasil: b.kualitas_hasil,
                    debit_kemarau_total_lps: b.debit_kemarau_total_lps,
                    neraca_status: n.map(|n| n.neraca.status.as_str().to_string()),
                    neraca_sisa_lps: n.and_then(|n| n.neraca.sisa_lps),
                    neraca_potensi_tambah_sr: n.and_then(|n| n.neraca.potensi_tambah_sr),
                    neraca_alasan: n
                        .map(|n| n.neraca.alasan_belum_cukup.clone())
                        .unwrap_or_default(),
                }
            })
            .collect())
    }

    /// Album peta A3 per desa/kecamatan dari fitur terverifikasi
    /// non-SR dalam scope, disaring nama desa/kecamatan sistemnya.
    /// Batas desa terverifikasi ikut; SR hanya agregat jumlah.
    pub async fn album_peta(
        &self,
        scope: Option<&[i64]>,
        cakupan: &str,
        kecamatan: Option<&str>,
        desa: Option<&str>,
        tanggal_data: &str,
    ) -> Result<AlbumPeta, StoreError> {
        let jenis_semua: Vec<&str> = ["aset", "pipa", "hidran_umum"]
            .iter()
            .flat_map(|layer| jenis_untuk_layer(layer).iter().copied())
            .collect();
        let (mentah, _) = self
            .fitur_terverifikasi(scope, &jenis_semua, None, None)
            .await?;
        let cocok = |kec: &Option<String>, ds: &Option<String>| {
            kecamatan.map_or(true, |k| kec.as_deref() == Some(k))
                && desa.map_or(true, |d| ds.as_deref() == Some(d))
        };
        let mut fitur_json: Vec<Value> = Vec::new();
        let (mut jumlah_pipa, mut jumlah_hu, mut jumlah_aset) = (0i64, 0i64, 0i64);
        let mut panjang_pipa_m = 0.0f64;
        for f in mentah.iter().filter(|f| cocok(&f.kecamatan, &f.desa)) {
            match f.feature_type.as_str() {
                "pipa" => {
                    jumlah_pipa += 1;
                    let publik = f.ke_publik();
                    panjang_pipa_m += publik
                        .properties
                        .get("panjang_m")
                        .and_then(Value::as_f64)
                        .unwrap_or(0.0);
                    fitur_json.push(fitur_ke_geojson(&publik));
                }
                "hidran_umum" => {
                    jumlah_hu += 1;
                    fitur_json.push(fitur_ke_geojson(&f.ke_publik()));
                }
                _ => {
                    jumlah_aset += 1;
                    fitur_json.push(fitur_ke_geojson(&f.ke_publik()));
                }
            }
        }
        let (batas, _) = self.batas_desa_terverifikasi(scope, None, None).await?;
        for b in batas
            .iter()
            .filter(|b| cocok(&Some(b.kecamatan.clone()), &Some(b.desa.clone())))
        {
            fitur_json.push(json!({
                "type": "Feature",
                "id": b.kode_bps,
                "geometry": b.geometry,
                "properties": {
                    "feature_type": "batas_desa",
                    "desa": b.desa,
                    "kecamatan": b.kecamatan,
                    "kode_bps": b.kode_bps,
                }
            }));
        }
        // Penjaga kedua: buang SR/properti pribadi apa pun yang lolos.
        let (mut bersih, _sr_dibuang) = saring_fitur_album(&fitur_json);
        let terpotong = bersih.len() > ALBUM_FITUR_MAKS;
        bersih.truncate(ALBUM_FITUR_MAKS);

        // Agregat SR dari sistem terverifikasi pada cakupan yang sama.
        let sistem = self.profil_sistem_daftar(scope, true).await?;
        let sistem_cakupan: Vec<_> = sistem
            .into_iter()
            .filter(|s| cocok(&s.kecamatan, &s.desa))
            .collect();
        let judul = match (cakupan, desa, kecamatan) {
            ("desa", Some(d), Some(k)) => format!("Album Peta Desa {d}, Kecamatan {k}"),
            ("desa", Some(d), None) => format!("Album Peta Desa {d}"),
            (_, _, Some(k)) => format!("Album Peta Kecamatan {k}"),
            _ => "Album Peta".to_string(),
        };
        Ok(AlbumPeta {
            cakupan: cakupan.to_string(),
            judul,
            kecamatan: kecamatan.map(str::to_string),
            desa: desa.map(str::to_string),
            jumlah_fitur: bersih.len() as i64,
            fitur: json!({"type": "FeatureCollection", "features": bersih}),
            perumdam: self.perumdam_geojson().await?,
            jumlah_pipa,
            jumlah_hidran_umum: jumlah_hu,
            jumlah_aset_lain: jumlah_aset,
            panjang_pipa_m,
            sr_terpasang: sistem_cakupan
                .iter()
                .map(|s| s.sr_terpasang.unwrap_or(0))
                .sum(),
            sr_mengalir: sistem_cakupan
                .iter()
                .map(|s| s.sr_mengalir.unwrap_or(0))
                .sum(),
            jumlah_sistem_terverifikasi: sistem_cakupan.len() as i64,
            terpotong,
            tanggal_data: tanggal_data.to_string(),
            atribusi: pipa_core::keluaran::ATRIBUSI_KELUARAN.to_string(),
            keterbatasan: "Peta vektor skematik dari geometri GeoJSON data terverifikasi, \
                 tanpa basemap raster; skala dan posisi mengikuti koordinat data, \
                 bukan peta dasar resmi. Titik SR tidak digambar; SR hanya jumlah agregat."
                .to_string(),
        })
    }
}

fn fitur_ke_geojson(fitur: &crate::FiturPublik) -> Value {
    json!({
        "type": "Feature",
        "id": fitur.id,
        "geometry": fitur.geometry,
        "properties": fitur.properties,
    })
}
