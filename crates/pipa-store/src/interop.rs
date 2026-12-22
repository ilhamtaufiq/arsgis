//! Interoperabilitas (penyesuaian KAK tahap 5): ekspor variabel
//! SIMSPAM/SIMAMAD per sistem, ekspor GeoPackage layer terverifikasi,
//! agregat dan fitur publik untuk API publik serta OGC API Features /
//! WFS, dan metadata per layer (migrasi 0038).
//!
//! Aturan murni ada di `pipa_core::interop`. Pemanggil (pipa-api)
//! wajib memeriksa izin dan scope unit sebelum memanggil; modul ini
//! tidak tahu peran. Batasan data ditegakkan di query:
//! - layer publik dan ekspor GeoPackage hanya unit berstatus
//!   terverifikasi tahap 2, tanpa fitur `sr` (titik SR/pelanggan);
//! - agregat publik disaring terverifikasi di pipa-core, query di sini
//!   hanya membawa agregat per sistem;
//! - ekspor SIMAMAD mengikuti scope pemanggil; mode resmi (`resmi=1`)
//!   hanya data terverifikasi, mode internal semua sistem dalam scope
//!   dengan kolom status verifikasi tertulis.

use std::collections::HashMap;

use pipa_core::interop::{
    jenis_untuk_layer, keberfungsian_dari_kinerja, BarisEksporSimamad, MetadataIsian,
    MetadataLayer, SistemAgregat,
};
use pipa_core::qfield::{
    layer_untuk, AkurasiLapangan, AtributLapangan, BatasDesaPaket, FiturLapangan, InfoPaket,
    VERSI_SKEMA_PAKET,
};
use pipa_core::Bbox;
use serde::Serialize;
use serde_json::{json, Map, Value};
use sqlx::Row;

use crate::qfield::tulis_gpkg_umum;
use crate::{Store, StoreError};

/// Turunan triwulan keuangan transaksional satu unit (pola tahap 1).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TurunanTriwulan {
    pub tahun: i64,
    pub triwulan: i64,
    pub iuran_rp: i64,
    pub biaya_om_rp: i64,
    pub jumlah_pembayar: i64,
}

/// Pilih turunan yang ditampilkan di ekspor: periode kinerja terakhir
/// bila ada transaksinya, selain itu periode transaksional terakhir.
/// Periode yang dipakai selalu tertulis di kolom turunan ekspor,
/// supaya tidak terbaca seolah periode kinerja.
pub fn pilih_turunan(
    daftar: &[TurunanTriwulan],
    kinerja: Option<(i64, i64)>,
) -> Option<TurunanTriwulan> {
    if let Some((tahun, triwulan)) = kinerja {
        if let Some(cocok) = daftar
            .iter()
            .find(|t| t.tahun == tahun && t.triwulan == triwulan)
        {
            return Some(*cocok);
        }
    }
    daftar.iter().max_by_key(|t| (t.tahun, t.triwulan)).copied()
}

/// Satu fitur layer publik siap GeoJSON (OGC/WFS).
#[derive(Debug, Clone, Serialize)]
pub struct FiturPublik {
    /// Id fitur untuk GeoJSON: id aset, atau kode BPS untuk batas desa.
    pub id: Value,
    pub geometry: Value,
    pub properties: Map<String, Value>,
}

/// Hasil unduhan ekspor GeoPackage terverifikasi.
#[derive(Debug, Clone)]
pub struct EksporGeopackage {
    pub nama_file: String,
    pub bytes: Vec<u8>,
    pub jumlah_fitur: usize,
    pub jumlah_batas_desa: usize,
    pub jumlah_unit_terverifikasi: i64,
}

const METADATA_COLS: &str = "kode, judul, keterangan, sumber, penanggung_jawab, lisensi, \
    atribusi, publik, diperbarui_oleh, \
    to_char(diperbarui_pada, 'YYYY-MM-DD HH24:MI') AS diperbarui_pada";

fn metadata_row(r: &sqlx::postgres::PgRow) -> MetadataLayer {
    MetadataLayer {
        kode: r.get("kode"),
        judul: r.get("judul"),
        keterangan: r.get("keterangan"),
        sumber: r.get("sumber"),
        penanggung_jawab: r.get("penanggung_jawab"),
        lisensi: r.get("lisensi"),
        atribusi: r.get("atribusi"),
        publik: r.get("publik"),
        diperbarui_oleh: r.get("diperbarui_oleh"),
        diperbarui_pada: r.get("diperbarui_pada"),
    }
}

/// Baris fitur mentah dari query fitur terverifikasi, diubah menjadi
/// GeoJSON publik atau fitur GeoPackage sesuai kebutuhan pemanggil.
/// Tidak ada kolom pelanggan di sini.
pub(crate) struct FiturMentah {
    id: i64,
    kode_aset: String,
    network_id: i64,
    nama_sistem: String,
    pub(crate) desa: Option<String>,
    pub(crate) kecamatan: Option<String>,
    pub(crate) feature_type: String,
    geometry: Value,
    atribut: AtributLapangan,
    panjang_m: Option<f64>,
}

impl FiturMentah {
    pub(crate) fn ke_publik(&self) -> FiturPublik {
        let a = &self.atribut;
        let mut properties = Map::new();
        let mut isi = |kunci: &str, nilai: Value| {
            if !nilai.is_null() {
                properties.insert(kunci.to_string(), nilai);
            }
        };
        isi("arsgis_id", json!(self.id));
        isi("kode_aset", json!(self.kode_aset));
        isi("network_id", json!(self.network_id));
        isi("nama_sistem", json!(self.nama_sistem));
        isi("desa", json!(self.desa));
        isi("kecamatan", json!(self.kecamatan));
        isi("feature_type", json!(self.feature_type));
        isi("nama", json!(a.nama));
        isi("diameter_mm", json!(a.diameter_mm));
        isi("material", json!(a.material));
        isi("tahun_pasang", json!(a.tahun_pasang));
        isi("kondisi", json!(a.kondisi));
        isi("status", json!(a.status));
        isi("kapasitas_m3", json!(a.kapasitas_m3));
        isi("debit_lps", json!(a.debit_lps));
        isi("elevasi_m", json!(a.elevasi_m));
        isi("tahun_bangun", json!(a.tahun_bangun));
        isi("sumber_dana", json!(a.sumber_dana));
        isi("head_m", json!(a.head_m));
        isi("daya_kw", json!(a.daya_kw));
        isi("kedalaman_m", json!(a.kedalaman_m));
        isi("jenis_pompa", json!(a.jenis_pompa));
        isi("fungsi", json!(a.fungsi));
        isi("panjang_m", json!(self.panjang_m));
        FiturPublik {
            id: json!(self.id),
            geometry: self.geometry.clone(),
            properties,
        }
    }

    fn ke_lapangan(&self) -> FiturLapangan {
        FiturLapangan {
            layer: layer_untuk(&self.feature_type).to_string(),
            arsgis_id: Some(self.id),
            kode_aset: Some(self.kode_aset.clone()),
            network_id: Some(self.network_id),
            feature_type: self.feature_type.clone(),
            geometry: Some(self.geometry.clone()),
            atribut: self.atribut.clone(),
            // Metadata akurasi dan referensi foto tidak ikut ekspor
            // geospasial; ekspor ini layer terverifikasi, bukan paket
            // lapangan.
            akurasi: AkurasiLapangan::default(),
            sidik_ekspor: None,
            galat_parse: None,
        }
    }
}

impl Store {
    /// Baris ekspor SIMSPAM/SIMAMAD per sistem dalam scope. Mode resmi
    /// hanya sistem terverifikasi; mode internal semua sistem dalam
    /// scope dengan status verifikasinya.
    pub async fn ekspor_simamad(
        &self,
        scope: Option<&[i64]>,
        hanya_resmi: bool,
    ) -> Result<Vec<BarisEksporSimamad>, StoreError> {
        let rows = sqlx::query(
            "SELECT n.id AS network_id, n.nama AS nama_sistem, \
                    s.kode_simspam, s.kode_kemendagri_desa, d.nama AS desa, d.kecamatan, \
                    s.bentuk_pengelola, s.dasar_pembentukan, \
                    s.tahun_pembentukan::bigint AS tahun_pembentukan, s.status_keaktifan, \
                    COALESCE(v.status, 'draf') AS status_verifikasi, \
                    k.tahun::bigint AS kinerja_tahun, k.triwulan::bigint AS kinerja_triwulan, \
                    k.sr_terpasang, k.sr_mengalir, k.hu_terpasang, k.hu_mengalir, \
                    k.ku_terpasang, k.ku_mengalir, k.kk_sr, k.jiwa_sr, k.kk_non_sr, \
                    k.jiwa_non_sr, k.kontinuitas_jam_per_hari, k.jumlah_pembayar, \
                    k.iuran_terkumpul_rp, k.biaya_om_rp, \
                    ka.tanggal_pemeriksaan::text AS kualitas_tanggal, \
                    ka.hasil AS kualitas_hasil, \
                    ka.parameter_tidak_memenuhi AS kualitas_parameter, \
                    COALESCE(src.jumlah, 0) AS jumlah_sumber, \
                    src.debit_hujan_total, src.debit_kemarau_total \
             FROM networks n \
             LEFT JOIN ref_desa d ON d.id = n.desa_id \
             LEFT JOIN simamad_sistem s ON s.network_id = n.id \
             LEFT JOIN verifikasi_data v ON v.network_id = n.id \
             LEFT JOIN LATERAL ( \
                 SELECT * FROM simamad_kinerja_triwulan \
                 WHERE network_id = n.id \
                 ORDER BY tahun DESC, triwulan DESC LIMIT 1 \
             ) k ON true \
             LEFT JOIN LATERAL ( \
                 SELECT tanggal_pemeriksaan, hasil, parameter_tidak_memenuhi \
                 FROM simamad_kualitas_air \
                 WHERE network_id = n.id AND dihapus_pada IS NULL \
                 ORDER BY tanggal_pemeriksaan DESC, id DESC LIMIT 1 \
             ) ka ON true \
             LEFT JOIN LATERAL ( \
                 SELECT COUNT(*)::bigint AS jumlah, \
                        SUM(debit_hujan_lps) AS debit_hujan_total, \
                        SUM(debit_kemarau_lps) AS debit_kemarau_total \
                 FROM simamad_sumber_air \
                 WHERE network_id = n.id AND dihapus_pada IS NULL \
             ) src ON true \
             WHERE ($1::bigint[] IS NULL OR n.id = ANY($1)) \
               AND (NOT $2 OR COALESCE(v.status, 'draf') = 'terverifikasi') \
             ORDER BY d.kecamatan NULLS LAST, d.nama NULLS LAST, n.nama, n.id",
        )
        .bind(scope.map(|ids| ids.to_vec()))
        .bind(hanya_resmi)
        .fetch_all(&self.pool)
        .await?;

        // Turunan transaksional per unit dan triwulan, pola tahap 1:
        // kas iuran masuk, seluruh kas keluar, pembayar dari
        // pembayaran; baris void tidak dihitung.
        let turunan_rows = sqlx::query(
            "WITH kas AS ( \
                 SELECT network_id, \
                        EXTRACT(YEAR FROM tanggal)::int AS tahun, \
                        EXTRACT(QUARTER FROM tanggal)::int AS triwulan, \
                        COALESCE(SUM(jumlah_rp) FILTER (WHERE jenis = 'masuk' AND kategori = 'iuran'), 0)::bigint AS iuran_rp, \
                        COALESCE(SUM(jumlah_rp) FILTER (WHERE jenis = 'keluar'), 0)::bigint AS biaya_om_rp \
                 FROM keuangan_kas \
                 WHERE divoid_pada IS NULL \
                   AND ($1::bigint[] IS NULL OR network_id = ANY($1)) \
                 GROUP BY 1, 2, 3 \
             ), bayar AS ( \
                 SELECT network_id, \
                        EXTRACT(YEAR FROM tanggal)::int AS tahun, \
                        EXTRACT(QUARTER FROM tanggal)::int AS triwulan, \
                        COUNT(DISTINCT pelanggan_id)::bigint AS jumlah_pembayar \
                 FROM keuangan_pembayaran \
                 WHERE divoid_pada IS NULL \
                   AND ($1::bigint[] IS NULL OR network_id = ANY($1)) \
                 GROUP BY 1, 2, 3 \
             ) \
             SELECT COALESCE(k.network_id, b.network_id) AS network_id, \
                    COALESCE(k.tahun, b.tahun)::bigint AS tahun, \
                    COALESCE(k.triwulan, b.triwulan)::bigint AS triwulan, \
                    COALESCE(k.iuran_rp, 0) AS iuran_rp, \
                    COALESCE(k.biaya_om_rp, 0) AS biaya_om_rp, \
                    COALESCE(b.jumlah_pembayar, 0) AS jumlah_pembayar \
             FROM kas k FULL JOIN bayar b \
               ON b.network_id = k.network_id AND b.tahun = k.tahun AND b.triwulan = k.triwulan",
        )
        .bind(scope.map(|ids| ids.to_vec()))
        .fetch_all(&self.pool)
        .await?;
        let mut turunan_per_unit: HashMap<i64, Vec<TurunanTriwulan>> = HashMap::new();
        for r in &turunan_rows {
            turunan_per_unit
                .entry(r.get("network_id"))
                .or_default()
                .push(TurunanTriwulan {
                    tahun: r.get("tahun"),
                    triwulan: r.get("triwulan"),
                    iuran_rp: r.get("iuran_rp"),
                    biaya_om_rp: r.get("biaya_om_rp"),
                    jumlah_pembayar: r.get("jumlah_pembayar"),
                });
        }

        Ok(rows
            .iter()
            .map(|r| {
                let network_id: i64 = r.get("network_id");
                let kinerja_tahun: Option<i64> = r.get("kinerja_tahun");
                let kinerja_triwulan: Option<i64> = r.get("kinerja_triwulan");
                let (keberfungsian, persen) = keberfungsian_dari_kinerja(
                    r.get("sr_terpasang"),
                    r.get("sr_mengalir"),
                    r.get("hu_terpasang"),
                    r.get("hu_mengalir"),
                    r.get("ku_terpasang"),
                    r.get("ku_mengalir"),
                );
                let turunan = pilih_turunan(
                    turunan_per_unit
                        .get(&network_id)
                        .map(Vec::as_slice)
                        .unwrap_or(&[]),
                    kinerja_tahun.zip(kinerja_triwulan),
                );
                BarisEksporSimamad {
                    network_id,
                    nama_sistem: r.get("nama_sistem"),
                    kode_simspam: r.get("kode_simspam"),
                    kode_kemendagri_desa: r.get("kode_kemendagri_desa"),
                    desa: r.get("desa"),
                    kecamatan: r.get("kecamatan"),
                    bentuk_pengelola: r.get("bentuk_pengelola"),
                    dasar_pembentukan: r.get("dasar_pembentukan"),
                    tahun_pembentukan: r.get("tahun_pembentukan"),
                    status_keaktifan: r.get("status_keaktifan"),
                    status_verifikasi: r.get("status_verifikasi"),
                    kinerja_tahun,
                    kinerja_triwulan,
                    sr_terpasang: r.get("sr_terpasang"),
                    sr_mengalir: r.get("sr_mengalir"),
                    hu_terpasang: r.get("hu_terpasang"),
                    hu_mengalir: r.get("hu_mengalir"),
                    ku_terpasang: r.get("ku_terpasang"),
                    ku_mengalir: r.get("ku_mengalir"),
                    kk_sr: r.get("kk_sr"),
                    jiwa_sr: r.get("jiwa_sr"),
                    kk_non_sr: r.get("kk_non_sr"),
                    jiwa_non_sr: r.get("jiwa_non_sr"),
                    kontinuitas_jam_per_hari: r.get("kontinuitas_jam_per_hari"),
                    status_keberfungsian: keberfungsian.as_str().to_string(),
                    persen_keberfungsian: persen,
                    jumlah_pembayar: r.get("jumlah_pembayar"),
                    iuran_manual_rp: r.get("iuran_terkumpul_rp"),
                    biaya_om_manual_rp: r.get("biaya_om_rp"),
                    turunan_tahun: turunan.map(|t| t.tahun),
                    turunan_triwulan: turunan.map(|t| t.triwulan),
                    iuran_transaksional_rp: turunan.map(|t| t.iuran_rp),
                    biaya_om_transaksional_rp: turunan.map(|t| t.biaya_om_rp),
                    pembayar_transaksional: turunan.map(|t| t.jumlah_pembayar),
                    kualitas_tanggal: r.get("kualitas_tanggal"),
                    kualitas_hasil: r.get("kualitas_hasil"),
                    kualitas_parameter_tidak_memenuhi: r.get("kualitas_parameter"),
                    jumlah_sumber: r.get("jumlah_sumber"),
                    debit_hujan_total_lps: r.get("debit_hujan_total"),
                    debit_kemarau_total_lps: r.get("debit_kemarau_total"),
                }
            })
            .collect())
    }

    /// Masukan agregat publik per sistem (semua sistem; penyaringan
    /// terverifikasi dilakukan pipa-core::interop::agregat_publik).
    pub async fn sistem_agregat_publik(&self) -> Result<Vec<SistemAgregat>, StoreError> {
        let rows = sqlx::query(
            "SELECT n.id AS network_id, n.nama AS nama_sistem, \
                    s.kode_simspam, s.kode_kemendagri_desa, d.nama AS desa, d.kecamatan, \
                    COALESCE(v.status, 'draf') AS status_verifikasi, \
                    k.sr_terpasang, k.sr_mengalir, k.hu_terpasang, k.hu_mengalir, \
                    k.ku_terpasang, k.ku_mengalir, k.jiwa_sr, k.jiwa_non_sr \
             FROM networks n \
             LEFT JOIN ref_desa d ON d.id = n.desa_id \
             LEFT JOIN simamad_sistem s ON s.network_id = n.id \
             LEFT JOIN verifikasi_data v ON v.network_id = n.id \
             LEFT JOIN LATERAL ( \
                 SELECT * FROM simamad_kinerja_triwulan \
                 WHERE network_id = n.id \
                 ORDER BY tahun DESC, triwulan DESC LIMIT 1 \
             ) k ON true \
             ORDER BY d.kecamatan NULLS LAST, d.nama NULLS LAST, n.nama, n.id",
        )
        .fetch_all(&self.pool)
        .await?;
        Ok(rows
            .iter()
            .map(|r| {
                let (keberfungsian, _) = keberfungsian_dari_kinerja(
                    r.get("sr_terpasang"),
                    r.get("sr_mengalir"),
                    r.get("hu_terpasang"),
                    r.get("hu_mengalir"),
                    r.get("ku_terpasang"),
                    r.get("ku_mengalir"),
                );
                let jiwa_sr: Option<i64> = r.get("jiwa_sr");
                let jiwa_non_sr: Option<i64> = r.get("jiwa_non_sr");
                SistemAgregat {
                    network_id: r.get("network_id"),
                    nama_sistem: r.get("nama_sistem"),
                    kode_simspam: r.get("kode_simspam"),
                    kode_kemendagri_desa: r.get("kode_kemendagri_desa"),
                    desa: r.get("desa"),
                    kecamatan: r.get("kecamatan"),
                    status_verifikasi: r.get("status_verifikasi"),
                    sr_terpasang: r.get("sr_terpasang"),
                    sr_mengalir: r.get("sr_mengalir"),
                    jiwa_terlayani: match (jiwa_sr, jiwa_non_sr) {
                        (None, None) => None,
                        (sr, non) => Some(sr.unwrap_or(0) + non.unwrap_or(0)),
                    },
                    status_keberfungsian: keberfungsian.as_str().to_string(),
                }
            })
            .collect())
    }

    /// Fitur satu layer publik dari unit terverifikasi saja, untuk
    /// OGC API Features dan WFS. Mengembalikan (fitur, ada_lagi) untuk
    /// penanda halaman berikutnya. Layer harus sudah divalidasi
    /// pemanggil dengan `layer_publik_valid`; layer tak dikenal
    /// menghasilkan daftar kosong, bukan data SR.
    pub async fn fitur_layer_publik(
        &self,
        layer: &str,
        bbox: Option<Bbox>,
        limit: i64,
        offset: i64,
    ) -> Result<(Vec<FiturPublik>, bool), StoreError> {
        if layer == "batas_desa" {
            let (batas, ada_lagi) = self
                .batas_desa_terverifikasi(None, bbox, Some((limit, offset)))
                .await?;
            let fitur = batas
                .into_iter()
                .map(|b| {
                    let mut properties = Map::new();
                    properties.insert("kode_bps".into(), json!(b.kode_bps));
                    properties.insert("desa".into(), json!(b.desa));
                    properties.insert("kecamatan".into(), json!(b.kecamatan));
                    FiturPublik {
                        id: json!(b.kode_bps),
                        geometry: b.geometry,
                        properties,
                    }
                })
                .collect();
            return Ok((fitur, ada_lagi));
        }
        let jenis = jenis_untuk_layer(layer);
        if jenis.is_empty() {
            return Ok((Vec::new(), false));
        }
        let (mentah, ada_lagi) = self
            .fitur_terverifikasi(None, jenis, bbox, Some((limit, offset)))
            .await?;
        Ok((
            mentah.iter().map(FiturMentah::ke_publik).collect(),
            ada_lagi,
        ))
    }

    /// Ekspor GeoPackage layer terverifikasi dalam scope: aset non-SR,
    /// pipa, hidran umum, batas desa, info ekspor, dan tabel metadata
    /// layer. Tanpa layer dan tanpa titik SR.
    pub async fn ekspor_geopackage_terverifikasi(
        &self,
        scope: Option<&[i64]>,
        oleh: &str,
    ) -> Result<EksporGeopackage, StoreError> {
        let jenis_semua: Vec<&str> = ["aset", "pipa", "hidran_umum"]
            .iter()
            .flat_map(|layer| jenis_untuk_layer(layer).iter().copied())
            .collect();
        let (mentah, _) = self
            .fitur_terverifikasi(scope, &jenis_semua, None, None)
            .await?;
        let (batas, _) = self.batas_desa_terverifikasi(scope, None, None).await?;
        let metadata = self.metadata_layer_daftar(false).await?;
        let jumlah_unit: i64 = sqlx::query_scalar(
            "SELECT COUNT(*)::bigint FROM verifikasi_data v \
             WHERE v.status = 'terverifikasi' \
               AND ($1::bigint[] IS NULL OR v.network_id = ANY($1))",
        )
        .bind(scope.map(|ids| ids.to_vec()))
        .fetch_one(&self.pool)
        .await?;
        let dibuat_pada: String = sqlx::query_scalar(
            "SELECT to_char(now() AT TIME ZONE 'Asia/Jakarta', \
                            'YYYY-MM-DD\"T\"HH24:MI:SS') || '+07:00'",
        )
        .fetch_one(&self.pool)
        .await?;

        let fitur: Vec<FiturLapangan> = mentah.iter().map(FiturMentah::ke_lapangan).collect();
        let layer_fitur: Vec<(&str, Vec<&FiturLapangan>)> = ["aset", "pipa", "hidran_umum"]
            .iter()
            .map(|layer| (*layer, fitur.iter().filter(|f| f.layer == *layer).collect()))
            .collect();
        let batas_ref: Vec<&BatasDesaPaket> = batas.iter().collect();
        let info = InfoPaket {
            versi_skema: VERSI_SKEMA_PAKET,
            // Ekspor lintas unit terverifikasi, bukan satu unit.
            network_id: 0,
            nama_unit: "Ekspor layer terverifikasi arsgis".into(),
            desa_id: None,
            desa_nama: None,
            kecamatan: None,
            kode_simspam: None,
            kode_kemendagri_desa: None,
            status_verifikasi: "terverifikasi".into(),
            dibuat_pada: dibuat_pada.clone(),
            dibuat_oleh: oleh.to_string(),
        };
        let bytes = tulis_gpkg_umum(
            &layer_fitur,
            &batas_ref,
            Some(&info),
            &metadata,
            &dibuat_pada,
        )
        .await?;
        Ok(EksporGeopackage {
            nama_file: "arsgis-layer-terverifikasi.gpkg".into(),
            bytes,
            jumlah_fitur: fitur.len(),
            jumlah_batas_desa: batas.len(),
            jumlah_unit_terverifikasi: jumlah_unit,
        })
    }

    /// Fitur jaringan dari unit terverifikasi saja. `jenis` adalah
    /// daftar feature_type yang diizinkan pemanggil (tidak pernah
    /// memuat `sr` dari jalur tahap 5); penjaga tambahan di query
    /// menolak `sr` walaupun daftarnya salah.
    pub(crate) async fn fitur_terverifikasi(
        &self,
        scope: Option<&[i64]>,
        jenis: &[&str],
        bbox: Option<Bbox>,
        halaman: Option<(i64, i64)>,
    ) -> Result<(Vec<FiturMentah>, bool), StoreError> {
        let (limit, offset) = match halaman {
            Some((limit, offset)) => (limit + 1, offset),
            None => (i64::MAX, 0),
        };
        let rows = sqlx::query(
            "SELECT f.id, f.kode_aset, f.network_id, n.nama AS nama_sistem, \
                    d.nama AS desa, d.kecamatan, f.feature_type, f.nama, \
                    f.diameter_mm, f.material, f.tahun_pasang, f.kondisi, f.status, \
                    f.kapasitas_m3::float8 AS kapasitas_m3, f.debit_lps::float8 AS debit_lps, \
                    f.elevasi_m::float8 AS elevasi_m, f.tahun_bangun, f.sumber_dana, \
                    f.head_m::float8 AS head_m, f.daya_kw::float8 AS daya_kw, \
                    f.kedalaman_m::float8 AS kedalaman_m, f.jenis_pompa, f.fungsi, \
                    f.panjang_m, ST_AsGeoJSON(f.geom)::text AS geometry \
             FROM features f \
             JOIN networks n ON n.id = f.network_id \
             JOIN verifikasi_data v \
               ON v.network_id = f.network_id AND v.status = 'terverifikasi' \
             LEFT JOIN ref_desa d ON d.id = n.desa_id \
             WHERE f.deleted_at IS NULL \
               AND f.feature_type <> 'sr' \
               AND f.feature_type = ANY($1) \
               AND ($2::bigint[] IS NULL OR f.network_id = ANY($2)) \
               AND ($3::float8 IS NULL OR ST_Intersects( \
                        f.geom, ST_MakeEnvelope($3, $4, $5, $6, 4326))) \
             ORDER BY f.id \
             LIMIT $7 OFFSET $8",
        )
        .bind(jenis.iter().map(|j| j.to_string()).collect::<Vec<_>>())
        .bind(scope.map(|ids| ids.to_vec()))
        .bind(bbox.map(|b| b.west))
        .bind(bbox.map(|b| b.south))
        .bind(bbox.map(|b| b.east))
        .bind(bbox.map(|b| b.north))
        .bind(limit)
        .bind(offset)
        .fetch_all(&self.pool)
        .await?;
        let ada_lagi = halaman.is_some() && rows.len() as i64 > halaman.map(|h| h.0).unwrap_or(0);
        let ambil = match halaman {
            Some((limit, _)) => (limit.max(0) as usize).min(rows.len()),
            None => rows.len(),
        };
        let mut daftar = Vec::with_capacity(ambil);
        for r in rows.iter().take(ambil) {
            let geometry_text: String = r.get("geometry");
            daftar.push(FiturMentah {
                id: r.get("id"),
                kode_aset: r.get("kode_aset"),
                network_id: r.get("network_id"),
                nama_sistem: r.get("nama_sistem"),
                desa: r.get("desa"),
                kecamatan: r.get("kecamatan"),
                feature_type: r.get("feature_type"),
                geometry: serde_json::from_str(&geometry_text)
                    .map_err(|e| StoreError::Data(format!("geometri fitur tidak terbaca: {e}")))?,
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
                panjang_m: r.get("panjang_m"),
            });
        }
        Ok((daftar, ada_lagi))
    }

    /// Batas desa layanan unit terverifikasi saja (satu poligon per
    /// desa walaupun beberapa unit terverifikasi di desa yang sama).
    pub(crate) async fn batas_desa_terverifikasi(
        &self,
        scope: Option<&[i64]>,
        bbox: Option<Bbox>,
        halaman: Option<(i64, i64)>,
    ) -> Result<(Vec<BatasDesaPaket>, bool), StoreError> {
        let (limit, offset) = match halaman {
            Some((limit, offset)) => (limit + 1, offset),
            None => (i64::MAX, 0),
        };
        let rows = sqlx::query(
            "SELECT b.kode_bps, b.kecamatan, b.desa, \
                    ST_AsGeoJSON(b.geom)::text AS geometry \
             FROM ref_batas_desa b \
             WHERE EXISTS ( \
                 SELECT 1 FROM networks n \
                 JOIN verifikasi_data v \
                   ON v.network_id = n.id AND v.status = 'terverifikasi' \
                 JOIN ref_desa d ON d.id = n.desa_id \
                 WHERE d.kode_bps = b.kode_bps \
                   AND ($1::bigint[] IS NULL OR n.id = ANY($1)) \
             ) \
             AND ($2::float8 IS NULL OR ST_Intersects( \
                      b.geom, ST_MakeEnvelope($2, $3, $4, $5, 4326))) \
             ORDER BY b.kode_bps \
             LIMIT $6 OFFSET $7",
        )
        .bind(scope.map(|ids| ids.to_vec()))
        .bind(bbox.map(|b| b.west))
        .bind(bbox.map(|b| b.south))
        .bind(bbox.map(|b| b.east))
        .bind(bbox.map(|b| b.north))
        .bind(limit)
        .bind(offset)
        .fetch_all(&self.pool)
        .await?;
        let ada_lagi = halaman.is_some() && rows.len() as i64 > halaman.map(|h| h.0).unwrap_or(0);
        let ambil = match halaman {
            Some((limit, _)) => (limit.max(0) as usize).min(rows.len()),
            None => rows.len(),
        };
        let mut daftar = Vec::with_capacity(ambil);
        for r in rows.iter().take(ambil) {
            let geometry_text: String = r.get("geometry");
            daftar.push(BatasDesaPaket {
                kode_bps: r.get("kode_bps"),
                kecamatan: r.get("kecamatan"),
                desa: r.get("desa"),
                geometry: serde_json::from_str(&geometry_text).map_err(|e| {
                    StoreError::Data(format!("geometri batas desa tidak terbaca: {e}"))
                })?,
            });
        }
        Ok((daftar, ada_lagi))
    }

    /// Daftar metadata layer. `hanya_publik` untuk endpoint tanpa
    /// login; daftar penuh untuk halaman internal.
    pub async fn metadata_layer_daftar(
        &self,
        hanya_publik: bool,
    ) -> Result<Vec<MetadataLayer>, StoreError> {
        let rows = sqlx::query(&format!(
            "SELECT {METADATA_COLS} FROM metadata_layer \
             WHERE (NOT $1 OR publik) ORDER BY publik DESC, kode"
        ))
        .bind(hanya_publik)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.iter().map(metadata_row).collect())
    }

    /// Ubah metadata satu layer (admin saja, ditegakkan pipa-api).
    /// None bila kode layer tidak ada; baris seed tidak ditambah atau
    /// dihapus dari endpoint ini.
    pub async fn metadata_layer_ubah(
        &self,
        kode: &str,
        isian: &MetadataIsian,
        oleh: &str,
    ) -> Result<Option<MetadataLayer>, StoreError> {
        let row = sqlx::query(&format!(
            "UPDATE metadata_layer SET judul = $2, keterangan = $3, sumber = $4, \
                    penanggung_jawab = $5, lisensi = $6, atribusi = $7, \
                    diperbarui_oleh = $8, diperbarui_pada = now() \
             WHERE kode = $1 \
             RETURNING {METADATA_COLS}"
        ))
        .bind(kode)
        .bind(&isian.judul)
        .bind(&isian.keterangan)
        .bind(&isian.sumber)
        .bind(&isian.penanggung_jawab)
        .bind(&isian.lisensi)
        .bind(&isian.atribusi)
        .bind(oleh)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.as_ref().map(metadata_row))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use pipa_core::interop::SEED_METADATA;

    #[test]
    fn pilih_turunan_memakai_periode_kinerja_lalu_terakhir() {
        let daftar = vec![
            TurunanTriwulan {
                tahun: 2026,
                triwulan: 2,
                iuran_rp: 1,
                biaya_om_rp: 2,
                jumlah_pembayar: 3,
            },
            TurunanTriwulan {
                tahun: 2026,
                triwulan: 4,
                iuran_rp: 4,
                biaya_om_rp: 5,
                jumlah_pembayar: 6,
            },
        ];
        // Periode kinerja ada transaksinya: pakai periode itu.
        assert_eq!(pilih_turunan(&daftar, Some((2026, 2))).unwrap().iuran_rp, 1);
        // Periode kinerja tanpa transaksi: periode transaksional terakhir,
        // periodenya tertulis di ekspor.
        assert_eq!(pilih_turunan(&daftar, Some((2026, 3))).unwrap().triwulan, 4);
        assert_eq!(pilih_turunan(&daftar, None).unwrap().triwulan, 4);
        assert!(pilih_turunan(&[], Some((2026, 4))).is_none());
    }

    #[test]
    fn seed_migrasi_0038_sesuai_seed_core_tanpa_sr() {
        // Migrasi adalah sumber seed di database; test ini menjaga
        // isinya tetap sama dengan SEED_METADATA pipa-core dan tidak
        // memuat layer sr.
        let migrasi = include_str!("../migrations/0038_interop_metadata_layer.sql");
        for (kode, judul, publik) in SEED_METADATA {
            assert!(migrasi.contains(&format!("('{kode}', '{judul}'")), "{kode}");
            assert!(migrasi.contains(if publik {
                "true, 'seed migrasi 0038'"
            } else {
                "false, 'seed migrasi 0038'"
            }));
        }
        assert!(!migrasi.contains("('sr',"));
        assert!(migrasi.contains("CREATE TABLE metadata_layer"));
    }

    /// GeoPackage ekspor terbaca kembali sebagai SQLite/GPKG dan tidak
    /// memuat layer sr. Memakai penulis umum yang sama dengan jalur
    /// ekspor terverifikasi, tanpa database PostGIS.
    #[tokio::test]
    async fn geopackage_ekspor_terbaca_kembali_tanpa_layer_sr() {
        let fitur = vec![FiturLapangan {
            layer: "pipa".into(),
            arsgis_id: Some(11),
            kode_aset: Some("PP-001".into()),
            network_id: Some(7),
            feature_type: "pipa".into(),
            geometry: Some(json!({
                "type": "LineString",
                "coordinates": [[107.14, -6.82], [107.15, -6.83]],
            })),
            atribut: AtributLapangan {
                nama: Some("Pipa distribusi contoh".into()),
                diameter_mm: Some(75),
                material: Some("HDPE".into()),
                status: Some("aktif".into()),
                ..Default::default()
            },
            akurasi: AkurasiLapangan::default(),
            sidik_ekspor: None,
            galat_parse: None,
        }];
        let batas = vec![BatasDesaPaket {
            kode_bps: "3203090009".into(),
            kecamatan: "Sukaluyu".into(),
            desa: "Babakansari".into(),
            geometry: json!({
                "type": "Polygon",
                "coordinates": [[[107.13, -6.84], [107.16, -6.84], [107.16, -6.81], [107.13, -6.81], [107.13, -6.84]]],
            }),
        }];
        let metadata = vec![MetadataLayer {
            kode: "pipa".into(),
            judul: "Jaringan pipa SPAM".into(),
            keterangan: None,
            sumber: "Data terverifikasi arsgis".into(),
            penanggung_jawab: "Bidang AMS".into(),
            lisensi: "Mengikuti kewenangan instansi terkait".into(),
            atribusi: "arumanis".into(),
            publik: true,
            diperbarui_oleh: "uji".into(),
            diperbarui_pada: "2026-12-22 11:32".into(),
        }];
        let layer_fitur: Vec<(&str, Vec<&FiturLapangan>)> = ["aset", "pipa", "hidran_umum"]
            .iter()
            .map(|layer| (*layer, fitur.iter().filter(|f| f.layer == *layer).collect()))
            .collect();
        let batas_ref: Vec<&BatasDesaPaket> = batas.iter().collect();
        let bytes = tulis_gpkg_umum(
            &layer_fitur,
            &batas_ref,
            None,
            &metadata,
            "2026-12-22T11:32:00+07:00",
        )
        .await
        .unwrap();
        assert!(bytes.starts_with(b"SQLite format 3\0"));

        // Baca kembali sebagai SQLite: daftar layer dari gpkg_contents.
        let path =
            std::env::temp_dir().join(format!("arsgis-interop-uji-{}.gpkg", std::process::id()));
        std::fs::write(&path, &bytes).unwrap();
        let opsi = sqlx::sqlite::SqliteConnectOptions::new()
            .filename(&path)
            .read_only(true);
        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(opsi)
            .await
            .unwrap();
        let tabel: Vec<String> =
            sqlx::query_scalar("SELECT table_name FROM gpkg_contents ORDER BY table_name")
                .fetch_all(&pool)
                .await
                .unwrap();
        assert_eq!(
            tabel,
            vec![
                "aset",
                "batas_desa",
                "hidran_umum",
                "metadata_layer",
                "pipa"
            ]
        );
        assert!(!tabel.iter().any(|t| t == "sr"));
        let jumlah_pipa: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM pipa")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(jumlah_pipa, 1);
        let jumlah_batas: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM batas_desa")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(jumlah_batas, 1);
        let sumber: String =
            sqlx::query_scalar("SELECT sumber FROM metadata_layer WHERE kode = 'pipa'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(sumber, "Data terverifikasi arsgis");
        pool.close().await;
        let _ = std::fs::remove_file(&path);
    }
}
