//! Verifikasi berjenjang data SPAM per sistem/desa (penyesuaian KAK
//! tahap 2): status dan tahap pemeriksaan, riwayat transisi dengan
//! catatan koreksi per putaran, berita acara verifikasi, metadata
//! akurasi titik aset/SR, dan validasi otomatis dari data existing
//! (kinerja SIMAMAD terakhir, sumber air, titik features, poligon batas
//! desa, jumlah KK referensi desa).
//!
//! Aturan murni ada di `pipa_core::verifikasi`. Pemanggil (pipa-api)
//! wajib memeriksa izin dan scope unit sebelum memanggil fungsi di sini;
//! modul ini menerima peran hanya untuk aturan transisi. Unit yang belum
//! pernah mengajukan tidak punya baris `verifikasi_data` dan dibaca
//! sebagai draf tahap pengaju, jadi membaca tidak menulis apa pun dan
//! data existing tidak berubah oleh migrasi 0035.
//!
//! Penanda agregat resmi tahap 4-6: `masuk_agregat_resmi` pada setiap
//! baris dan saringan `hanya_resmi` pada `verifikasi_daftar`, keduanya
//! hanya benar untuk status terverifikasi.

use pipa_core::verifikasi::{
    ada_galat_keras, masuk_agregat_resmi, transisi, validasi_otomatis, AksiVerifikasi,
    AkurasiIsian, BeritaAcaraIsian, MasukanValidasi, RingkasanTitik, StatusData, SumberCek,
    TahapPemeriksaan, TemuanValidasi, BATAS_AKURASI_ASET_UTAMA_M, BATAS_AKURASI_SR_HU_M,
};
use pipa_core::Role;
use serde::Serialize;
use sqlx::Row;

use crate::{Store, StoreError};

fn aturan<T>(pesan: impl Into<String>) -> Result<T, StoreError> {
    Err(StoreError::Aturan(pesan.into()))
}
fn konflik<T>(pesan: impl Into<String>) -> Result<T, StoreError> {
    Err(StoreError::Konflik(pesan.into()))
}

#[derive(Debug, Clone, Serialize)]
pub struct StatusVerifikasiRow {
    pub network_id: i64,
    pub nama_unit: String,
    pub desa_id: Option<i64>,
    pub desa_nama: Option<String>,
    pub kecamatan: Option<String>,
    pub status: String,
    pub tahap: String,
    pub putaran: i64,
    /// Penanda internal: false berarti data belum terverifikasi dan
    /// tidak masuk agregat resmi tahap 4-6.
    pub masuk_agregat_resmi: bool,
    pub diajukan_oleh: Option<String>,
    pub diajukan_pada: Option<String>,
    pub diperiksa_oleh: Option<String>,
    pub diperiksa_pada: Option<String>,
    pub ditetapkan_oleh: Option<String>,
    pub ditetapkan_pada: Option<String>,
    pub diperbarui_oleh: Option<String>,
    pub diperbarui_pada: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct RiwayatVerifikasiRow {
    pub id: i64,
    pub putaran: i64,
    pub aksi: String,
    pub status_sebelum: String,
    pub status_sesudah: String,
    pub tahap_sebelum: String,
    pub tahap_sesudah: String,
    pub catatan: Option<String>,
    pub hasil_validasi: serde_json::Value,
    pub pelaku: String,
    pub peran: String,
    pub dibuat_pada: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct BeritaAcaraRow {
    pub id: i64,
    pub network_id: i64,
    pub nama_unit: String,
    pub desa_nama: Option<String>,
    pub kecamatan: Option<String>,
    pub nomor: Option<String>,
    pub tanggal: String,
    pub tempat: Option<String>,
    pub nama_kepala_desa: String,
    pub nama_ketua_pengelola: String,
    pub status: String,
    pub catatan: Option<String>,
    pub diperbarui_oleh: String,
    pub diperbarui_pada: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct AkurasiTitikRow {
    pub feature_id: i64,
    pub network_id: i64,
    pub kode_aset: String,
    pub nama: Option<String>,
    pub feature_type: String,
    pub akurasi_m: Option<f64>,
    pub metode: Option<String>,
    pub alat_aplikasi: Option<String>,
    pub waktu_ambil: Option<String>,
    pub foto_bercap_waktu: bool,
    pub foto_ref: Option<String>,
    pub catatan: Option<String>,
    /// Batas akurasi KAK jenis ini; None untuk pipa (garis).
    pub batas_akurasi_m: Option<f64>,
    pub melebihi_batas: bool,
    pub diperbarui_oleh: Option<String>,
    pub diperbarui_pada: Option<String>,
}

/// Titik yang perlu perhatian: akurasi belum diisi, melebihi batas, atau
/// di luar batas desa. Dibatasi 50 baris untuk tampilan; jumlah penuh
/// ada di ringkasan validasi.
#[derive(Debug, Clone, Serialize)]
pub struct TitikPerhatianRow {
    pub feature_id: i64,
    pub kode_aset: String,
    pub nama: Option<String>,
    pub feature_type: String,
    pub akurasi_m: Option<f64>,
    pub batas_akurasi_m: Option<f64>,
    pub melebihi_batas: bool,
    pub di_luar_batas_desa: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct RingkasanValidasiRow {
    pub total_titik: i64,
    pub di_luar_batas_desa: i64,
    pub batas_desa_tersedia: bool,
    pub akurasi_melebihi_aset_utama: i64,
    pub akurasi_melebihi_sr_hu: i64,
    pub akurasi_belum_diisi: i64,
    pub kk_desa: Option<i64>,
    pub jumlah_galat: i64,
    pub jumlah_peringatan: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct VerifikasiUnit {
    pub status: StatusVerifikasiRow,
    pub validasi: Vec<TemuanValidasi>,
    pub ringkasan: RingkasanValidasiRow,
    pub titik_perhatian: Vec<TitikPerhatianRow>,
    pub berita_acara: Vec<BeritaAcaraRow>,
    pub riwayat: Vec<RiwayatVerifikasiRow>,
}

const STATUS_COLS: &str = "n.id AS network_id, n.nama AS nama_unit, n.desa_id, \
    d.nama AS desa_nama, d.kecamatan, \
    COALESCE(v.status, 'draf') AS status, \
    COALESCE(v.tahap, 'pengaju') AS tahap, \
    COALESCE(v.putaran, 0)::bigint AS putaran, \
    v.diajukan_oleh, to_char(v.diajukan_pada, 'YYYY-MM-DD HH24:MI') AS diajukan_pada, \
    v.diperiksa_oleh, to_char(v.diperiksa_pada, 'YYYY-MM-DD HH24:MI') AS diperiksa_pada, \
    v.ditetapkan_oleh, to_char(v.ditetapkan_pada, 'YYYY-MM-DD HH24:MI') AS ditetapkan_pada, \
    v.diperbarui_oleh, to_char(v.diperbarui_pada, 'YYYY-MM-DD HH24:MI') AS diperbarui_pada";

const STATUS_FROM: &str = "FROM networks n \
    LEFT JOIN ref_desa d ON d.id = n.desa_id \
    LEFT JOIN verifikasi_data v ON v.network_id = n.id";

fn status_row(r: &sqlx::postgres::PgRow) -> StatusVerifikasiRow {
    let status: String = r.get("status");
    StatusVerifikasiRow {
        network_id: r.get("network_id"),
        nama_unit: r.get("nama_unit"),
        desa_id: r.get("desa_id"),
        desa_nama: r.get("desa_nama"),
        kecamatan: r.get("kecamatan"),
        masuk_agregat_resmi: masuk_agregat_resmi(&status),
        status,
        tahap: r.get("tahap"),
        putaran: r.get("putaran"),
        diajukan_oleh: r.get("diajukan_oleh"),
        diajukan_pada: r.get("diajukan_pada"),
        diperiksa_oleh: r.get("diperiksa_oleh"),
        diperiksa_pada: r.get("diperiksa_pada"),
        ditetapkan_oleh: r.get("ditetapkan_oleh"),
        ditetapkan_pada: r.get("ditetapkan_pada"),
        diperbarui_oleh: r.get("diperbarui_oleh"),
        diperbarui_pada: r.get("diperbarui_pada"),
    }
}

const BERITA_ACARA_COLS: &str = "b.id, b.network_id, n.nama AS nama_unit, \
    d.nama AS desa_nama, d.kecamatan, b.nomor, \
    to_char(b.tanggal, 'YYYY-MM-DD') AS tanggal, b.tempat, \
    b.nama_kepala_desa, b.nama_ketua_pengelola, b.status, b.catatan, \
    b.diperbarui_oleh, to_char(b.diperbarui_pada, 'YYYY-MM-DD HH24:MI') AS diperbarui_pada";

const BERITA_ACARA_FROM: &str = "FROM verifikasi_berita_acara b \
    JOIN networks n ON n.id = b.network_id \
    LEFT JOIN ref_desa d ON d.id = n.desa_id";

fn berita_acara_row(r: &sqlx::postgres::PgRow) -> BeritaAcaraRow {
    BeritaAcaraRow {
        id: r.get("id"),
        network_id: r.get("network_id"),
        nama_unit: r.get("nama_unit"),
        desa_nama: r.get("desa_nama"),
        kecamatan: r.get("kecamatan"),
        nomor: r.get("nomor"),
        tanggal: r.get("tanggal"),
        tempat: r.get("tempat"),
        nama_kepala_desa: r.get("nama_kepala_desa"),
        nama_ketua_pengelola: r.get("nama_ketua_pengelola"),
        status: r.get("status"),
        catatan: r.get("catatan"),
        diperbarui_oleh: r.get("diperbarui_oleh"),
        diperbarui_pada: r.get("diperbarui_pada"),
    }
}

impl Store {
    /// Status verifikasi satu unit. None bila jaringan tidak ada.
    pub async fn verifikasi_status(
        &self,
        network_id: i64,
    ) -> Result<Option<StatusVerifikasiRow>, StoreError> {
        let row = sqlx::query(&format!(
            "SELECT {STATUS_COLS} {STATUS_FROM} WHERE n.id = $1"
        ))
        .bind(network_id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.as_ref().map(status_row))
    }

    /// Daftar status verifikasi untuk penanda internal dan penyaring
    /// agregat resmi tahap 4-6. `scope` None berarti semua unit;
    /// `hanya_resmi` menyaring hanya status terverifikasi.
    pub async fn verifikasi_daftar(
        &self,
        scope: Option<&[i64]>,
        hanya_resmi: bool,
    ) -> Result<Vec<StatusVerifikasiRow>, StoreError> {
        if let Some(ids) = scope {
            if ids.is_empty() {
                return Ok(Vec::new());
            }
        }
        let rows = sqlx::query(&format!(
            "SELECT {STATUS_COLS} {STATUS_FROM} \
             WHERE ($1::bigint[] IS NULL OR n.id = ANY($1)) \
               AND (NOT $2 OR v.status = 'terverifikasi') \
             ORDER BY d.kecamatan NULLS LAST, d.nama NULLS LAST, n.nama"
        ))
        .bind(scope.map(|ids| ids.to_vec()))
        .bind(hanya_resmi)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.iter().map(status_row).collect())
    }

    /// Masukan validasi otomatis dari data existing satu unit.
    async fn verifikasi_masukan(
        &self,
        network_id: i64,
    ) -> Result<(MasukanValidasi, RingkasanValidasiRow), StoreError> {
        let kinerja = sqlx::query(
            "SELECT sr_terpasang, sr_mengalir, hu_terpasang, hu_mengalir, \
                    ku_terpasang, ku_mengalir, jumlah_pembayar \
             FROM simamad_kinerja_triwulan WHERE network_id = $1 \
             ORDER BY tahun DESC, triwulan DESC LIMIT 1",
        )
        .bind(network_id)
        .fetch_optional(&self.pool)
        .await?;

        let kk_desa: Option<i64> = sqlx::query_scalar(
            "SELECT d.jp_kk::bigint FROM networks n \
             JOIN ref_desa d ON d.id = n.desa_id WHERE n.id = $1 AND d.jp_kk > 0",
        )
        .bind(network_id)
        .fetch_optional(&self.pool)
        .await?;

        let batas_tersedia: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM networks n \
                 JOIN ref_desa d ON d.id = n.desa_id \
                 JOIN ref_batas_desa b ON b.kode_bps = d.kode_bps \
                 WHERE n.id = $1)",
        )
        .bind(network_id)
        .fetch_one(&self.pool)
        .await?;

        let titik = sqlx::query(
            "SELECT count(*)::bigint AS total_titik, \
                    count(*) FILTER (WHERE b.geom IS NOT NULL \
                        AND NOT ST_Covers(b.geom, f.geom))::bigint AS di_luar_batas, \
                    count(*) FILTER (WHERE f.feature_type NOT IN ('sr', 'hidran_umum') \
                        AND m.akurasi_m > $2)::bigint AS melebihi_aset_utama, \
                    count(*) FILTER (WHERE f.feature_type IN ('sr', 'hidran_umum') \
                        AND m.akurasi_m > $3)::bigint AS melebihi_sr_hu, \
                    count(*) FILTER (WHERE m.akurasi_m IS NULL)::bigint AS belum_diisi \
             FROM features f \
             JOIN networks n ON n.id = f.network_id \
             LEFT JOIN ref_desa d ON d.id = n.desa_id \
             LEFT JOIN ref_batas_desa b ON b.kode_bps = d.kode_bps \
             LEFT JOIN metadata_akurasi_titik m ON m.feature_id = f.id \
             WHERE f.network_id = $1 AND f.deleted_at IS NULL \
               AND f.feature_type <> 'pipa'",
        )
        .bind(network_id)
        .bind(BATAS_AKURASI_ASET_UTAMA_M)
        .bind(BATAS_AKURASI_SR_HU_M)
        .fetch_one(&self.pool)
        .await?;
        let ringkasan_titik = RingkasanTitik {
            total_titik: titik.get("total_titik"),
            di_luar_batas: titik.get("di_luar_batas"),
            batas_desa_tersedia: batas_tersedia,
            akurasi_melebihi_aset_utama: titik.get("melebihi_aset_utama"),
            akurasi_melebihi_sr_hu: titik.get("melebihi_sr_hu"),
            akurasi_belum_diisi: titik.get("belum_diisi"),
        };

        let sumber = sqlx::query(
            "SELECT nama_sumber, \
                    (debit_hujan_lps IS NOT NULL OR debit_kemarau_lps IS NOT NULL) AS debit_terisi, \
                    (metode_pengukuran IS NOT NULL \
                     AND length(btrim(metode_pengukuran)) >= 1) AS metode_terisi \
             FROM simamad_sumber_air \
             WHERE network_id = $1 AND dihapus_pada IS NULL ORDER BY id",
        )
        .bind(network_id)
        .fetch_all(&self.pool)
        .await?
        .iter()
        .map(|r| SumberCek {
            nama_sumber: r.get("nama_sumber"),
            debit_terisi: r.get("debit_terisi"),
            metode_terisi: r.get("metode_terisi"),
        })
        .collect();

        let masukan = MasukanValidasi {
            kinerja_ada: kinerja.is_some(),
            sr_terpasang: kinerja.as_ref().and_then(|r| r.get("sr_terpasang")),
            sr_mengalir: kinerja.as_ref().and_then(|r| r.get("sr_mengalir")),
            hu_terpasang: kinerja.as_ref().and_then(|r| r.get("hu_terpasang")),
            hu_mengalir: kinerja.as_ref().and_then(|r| r.get("hu_mengalir")),
            ku_terpasang: kinerja.as_ref().and_then(|r| r.get("ku_terpasang")),
            ku_mengalir: kinerja.as_ref().and_then(|r| r.get("ku_mengalir")),
            jumlah_pembayar: kinerja.as_ref().and_then(|r| r.get("jumlah_pembayar")),
            kk_desa,
            titik: ringkasan_titik.clone(),
            sumber,
        };
        let ringkasan = RingkasanValidasiRow {
            total_titik: ringkasan_titik.total_titik,
            di_luar_batas_desa: ringkasan_titik.di_luar_batas,
            batas_desa_tersedia: ringkasan_titik.batas_desa_tersedia,
            akurasi_melebihi_aset_utama: ringkasan_titik.akurasi_melebihi_aset_utama,
            akurasi_melebihi_sr_hu: ringkasan_titik.akurasi_melebihi_sr_hu,
            akurasi_belum_diisi: ringkasan_titik.akurasi_belum_diisi,
            kk_desa,
            jumlah_galat: 0,
            jumlah_peringatan: 0,
        };
        Ok((masukan, ringkasan))
    }

    /// Hasil validasi otomatis satu unit beserta ringkasannya.
    pub async fn verifikasi_validasi(
        &self,
        network_id: i64,
    ) -> Result<(Vec<TemuanValidasi>, RingkasanValidasiRow), StoreError> {
        let (masukan, mut ringkasan) = self.verifikasi_masukan(network_id).await?;
        let temuan = validasi_otomatis(&masukan);
        ringkasan.jumlah_galat = temuan
            .iter()
            .filter(|t| t.tingkat == pipa_core::verifikasi::TingkatTemuan::Galat)
            .count() as i64;
        ringkasan.jumlah_peringatan = temuan.len() as i64 - ringkasan.jumlah_galat;
        Ok((temuan, ringkasan))
    }

    /// Seluruh panel verifikasi satu unit. None bila jaringan tidak ada.
    pub async fn verifikasi_unit(
        &self,
        network_id: i64,
    ) -> Result<Option<VerifikasiUnit>, StoreError> {
        let Some(status) = self.verifikasi_status(network_id).await? else {
            return Ok(None);
        };
        let (validasi, ringkasan) = self.verifikasi_validasi(network_id).await?;

        let titik_perhatian = sqlx::query(
            "SELECT f.id AS feature_id, f.kode_aset, f.nama, f.feature_type, \
                    m.akurasi_m, \
                    (b.geom IS NOT NULL AND NOT ST_Covers(b.geom, f.geom)) AS di_luar_batas \
             FROM features f \
             JOIN networks n ON n.id = f.network_id \
             LEFT JOIN ref_desa d ON d.id = n.desa_id \
             LEFT JOIN ref_batas_desa b ON b.kode_bps = d.kode_bps \
             LEFT JOIN metadata_akurasi_titik m ON m.feature_id = f.id \
             WHERE f.network_id = $1 AND f.deleted_at IS NULL \
               AND f.feature_type <> 'pipa' \
               AND (m.akurasi_m IS NULL \
                    OR (f.feature_type IN ('sr', 'hidran_umum') AND m.akurasi_m > $3) \
                    OR (f.feature_type NOT IN ('sr', 'hidran_umum') AND m.akurasi_m > $2) \
                    OR (b.geom IS NOT NULL AND NOT ST_Covers(b.geom, f.geom))) \
             ORDER BY (b.geom IS NOT NULL AND NOT ST_Covers(b.geom, f.geom)) DESC, \
                      f.feature_type, f.kode_aset \
             LIMIT 50",
        )
        .bind(network_id)
        .bind(BATAS_AKURASI_ASET_UTAMA_M)
        .bind(BATAS_AKURASI_SR_HU_M)
        .fetch_all(&self.pool)
        .await?
        .iter()
        .map(|r| {
            let feature_type: String = r.get("feature_type");
            let akurasi_m: Option<f64> = r.get("akurasi_m");
            TitikPerhatianRow {
                feature_id: r.get("feature_id"),
                kode_aset: r.get("kode_aset"),
                nama: r.get("nama"),
                batas_akurasi_m: pipa_core::verifikasi::batas_akurasi_m(&feature_type),
                melebihi_batas: pipa_core::verifikasi::akurasi_melebihi_batas(
                    &feature_type,
                    akurasi_m,
                ),
                feature_type,
                akurasi_m,
                di_luar_batas_desa: r.get("di_luar_batas"),
            }
        })
        .collect();

        let berita_acara = sqlx::query(&format!(
            "SELECT {BERITA_ACARA_COLS} {BERITA_ACARA_FROM} \
             WHERE b.network_id = $1 AND b.dihapus_pada IS NULL \
             ORDER BY b.tanggal DESC, b.id DESC"
        ))
        .bind(network_id)
        .fetch_all(&self.pool)
        .await?
        .iter()
        .map(berita_acara_row)
        .collect();

        let riwayat = sqlx::query(
            "SELECT id, putaran::bigint AS putaran, aksi, status_sebelum, status_sesudah, \
                    tahap_sebelum, tahap_sesudah, catatan, hasil_validasi, pelaku, peran, \
                    to_char(dibuat_pada, 'YYYY-MM-DD HH24:MI') AS dibuat_pada \
             FROM verifikasi_riwayat WHERE network_id = $1 \
             ORDER BY dibuat_pada DESC, id DESC LIMIT 100",
        )
        .bind(network_id)
        .fetch_all(&self.pool)
        .await?
        .iter()
        .map(|r| RiwayatVerifikasiRow {
            id: r.get("id"),
            putaran: r.get("putaran"),
            aksi: r.get("aksi"),
            status_sebelum: r.get("status_sebelum"),
            status_sesudah: r.get("status_sesudah"),
            tahap_sebelum: r.get("tahap_sebelum"),
            tahap_sesudah: r.get("tahap_sesudah"),
            catatan: r.get("catatan"),
            hasil_validasi: r.get("hasil_validasi"),
            pelaku: r.get("pelaku"),
            peran: r.get("peran"),
            dibuat_pada: r.get("dibuat_pada"),
        })
        .collect();

        Ok(Some(VerifikasiUnit {
            status,
            validasi,
            ringkasan,
            titik_perhatian,
            berita_acara,
            riwayat,
        }))
    }

    /// Jalankan satu transisi verifikasi. Aturan status/tahap/peran dari
    /// pipa-core; penetapan terverifikasi ditolak konflik bila validasi
    /// otomatis masih punya galat keras. Riwayat dan snapshot validasi
    /// ditulis dalam transaksi yang sama.
    pub async fn verifikasi_transisi(
        &self,
        network_id: i64,
        aksi: AksiVerifikasi,
        catatan: Option<&str>,
        pelaku: &str,
        peran: Role,
    ) -> Result<VerifikasiUnit, StoreError> {
        let (temuan, _) = self.verifikasi_validasi(network_id).await?;
        if aksi == AksiVerifikasi::TetapkanTerverifikasi && ada_galat_keras(&temuan) {
            let daftar = temuan
                .iter()
                .filter(|t| t.tingkat == pipa_core::verifikasi::TingkatTemuan::Galat)
                .map(|t| t.pesan.as_str())
                .collect::<Vec<_>>()
                .join(" ");
            return konflik(format!(
                "data belum bisa ditetapkan terverifikasi karena masih ada galat validasi: {daftar}"
            ));
        }
        let catatan = catatan.map(str::trim).filter(|s| !s.is_empty());

        let mut tx = self.pool.begin().await?;
        // Baris status dibuat pada transisi pertama saja; bila transisi
        // ditolak di bawah, transaksi batal dan tidak ada baris tersisa.
        sqlx::query(
            "INSERT INTO verifikasi_data (network_id, diperbarui_oleh) VALUES ($1, $2) \
             ON CONFLICT (network_id) DO NOTHING",
        )
        .bind(network_id)
        .bind(pelaku)
        .execute(&mut *tx)
        .await?;
        let sekarang = sqlx::query(
            "SELECT status, tahap, putaran::bigint AS putaran FROM verifikasi_data \
             WHERE network_id = $1 FOR UPDATE",
        )
        .bind(network_id)
        .fetch_optional(&mut *tx)
        .await?;
        let Some(sekarang) = sekarang else {
            return aturan("jaringan tidak ditemukan");
        };
        let status_sebelum = StatusData::parse(&sekarang.get::<String, _>("status"))
            .ok_or_else(|| StoreError::Data("status verifikasi tidak dikenal".into()))?;
        let tahap_sebelum = TahapPemeriksaan::parse(&sekarang.get::<String, _>("tahap"))
            .ok_or_else(|| StoreError::Data("tahap verifikasi tidak dikenal".into()))?;
        let putaran_sebelum: i64 = sekarang.get("putaran");

        let hasil = match transisi(status_sebelum, tahap_sebelum, aksi, peran, catatan) {
            Ok(h) => h,
            Err(pesan) => return konflik(pesan),
        };
        let putaran = if aksi == AksiVerifikasi::Ajukan {
            putaran_sebelum + 1
        } else {
            putaran_sebelum
        };

        sqlx::query(
            "UPDATE verifikasi_data SET status = $2, tahap = $3, putaran = $4, \
                 diajukan_oleh = CASE WHEN $5 = 'ajukan' THEN $6 ELSE diajukan_oleh END, \
                 diajukan_pada = CASE WHEN $5 = 'ajukan' THEN now() ELSE diajukan_pada END, \
                 diperiksa_oleh = CASE WHEN $5 IN ('kembalikan', 'teruskan') THEN $6 \
                                       ELSE diperiksa_oleh END, \
                 diperiksa_pada = CASE WHEN $5 IN ('kembalikan', 'teruskan') THEN now() \
                                       ELSE diperiksa_pada END, \
                 ditetapkan_oleh = CASE WHEN $5 = 'tetapkan_terverifikasi' THEN $6 \
                                        WHEN $5 = 'buka_kembali' THEN NULL \
                                        ELSE ditetapkan_oleh END, \
                 ditetapkan_pada = CASE WHEN $5 = 'tetapkan_terverifikasi' THEN now() \
                                        WHEN $5 = 'buka_kembali' THEN NULL \
                                        ELSE ditetapkan_pada END, \
                 diperbarui_oleh = $6, diperbarui_pada = now() \
             WHERE network_id = $1",
        )
        .bind(network_id)
        .bind(hasil.status.as_str())
        .bind(hasil.tahap.as_str())
        .bind(putaran as i32)
        .bind(aksi.as_str())
        .bind(pelaku)
        .execute(&mut *tx)
        .await?;

        sqlx::query(
            "INSERT INTO verifikasi_riwayat (network_id, putaran, aksi, status_sebelum, \
                 status_sesudah, tahap_sebelum, tahap_sesudah, catatan, hasil_validasi, \
                 pelaku, peran) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)",
        )
        .bind(network_id)
        .bind(putaran as i32)
        .bind(aksi.as_str())
        .bind(status_sebelum.as_str())
        .bind(hasil.status.as_str())
        .bind(tahap_sebelum.as_str())
        .bind(hasil.tahap.as_str())
        .bind(catatan)
        .bind(serde_json::to_value(&temuan).unwrap_or_else(|_| serde_json::json!([])))
        .bind(pelaku)
        .bind(peran.as_str())
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;

        self.verifikasi_unit(network_id)
            .await?
            .ok_or_else(|| StoreError::Data("jaringan tidak ditemukan".into()))
    }

    /// network_id pemilik berita acara, untuk pemeriksaan scope 404.
    pub async fn verifikasi_berita_acara_network(
        &self,
        id: i64,
    ) -> Result<Option<i64>, StoreError> {
        let network_id: Option<i64> = sqlx::query_scalar(
            "SELECT network_id FROM verifikasi_berita_acara \
             WHERE id = $1 AND dihapus_pada IS NULL",
        )
        .bind(id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(network_id)
    }

    pub async fn verifikasi_berita_acara_ambil(
        &self,
        id: i64,
    ) -> Result<Option<BeritaAcaraRow>, StoreError> {
        let row = sqlx::query(&format!(
            "SELECT {BERITA_ACARA_COLS} {BERITA_ACARA_FROM} \
             WHERE b.id = $1 AND b.dihapus_pada IS NULL"
        ))
        .bind(id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.as_ref().map(berita_acara_row))
    }

    pub async fn verifikasi_berita_acara_tambah(
        &self,
        network_id: i64,
        isian: &BeritaAcaraIsian,
        oleh: &str,
    ) -> Result<BeritaAcaraRow, StoreError> {
        let id: i64 = sqlx::query_scalar(
            "INSERT INTO verifikasi_berita_acara (network_id, nomor, tanggal, tempat, \
                 nama_kepala_desa, nama_ketua_pengelola, status, catatan, \
                 dibuat_oleh, diperbarui_oleh) \
             VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8, $9, $9) RETURNING id",
        )
        .bind(network_id)
        .bind(&isian.nomor)
        .bind(&isian.tanggal)
        .bind(&isian.tempat)
        .bind(&isian.nama_kepala_desa)
        .bind(&isian.nama_ketua_pengelola)
        .bind(&isian.status)
        .bind(&isian.catatan)
        .bind(oleh)
        .fetch_one(&self.pool)
        .await?;
        self.verifikasi_berita_acara_ambil(id)
            .await?
            .ok_or_else(|| StoreError::Data("berita acara tidak ditemukan".into()))
    }

    pub async fn verifikasi_berita_acara_ubah(
        &self,
        id: i64,
        isian: &BeritaAcaraIsian,
        oleh: &str,
    ) -> Result<BeritaAcaraRow, StoreError> {
        let hasil = sqlx::query(
            "UPDATE verifikasi_berita_acara SET nomor = $2, tanggal = $3::date, \
                 tempat = $4, nama_kepala_desa = $5, nama_ketua_pengelola = $6, \
                 status = $7, catatan = $8, diperbarui_oleh = $9, diperbarui_pada = now() \
             WHERE id = $1 AND dihapus_pada IS NULL",
        )
        .bind(id)
        .bind(&isian.nomor)
        .bind(&isian.tanggal)
        .bind(&isian.tempat)
        .bind(&isian.nama_kepala_desa)
        .bind(&isian.nama_ketua_pengelola)
        .bind(&isian.status)
        .bind(&isian.catatan)
        .bind(oleh)
        .execute(&self.pool)
        .await?;
        if hasil.rows_affected() == 0 {
            return aturan("berita acara tidak ditemukan");
        }
        self.verifikasi_berita_acara_ambil(id)
            .await?
            .ok_or_else(|| StoreError::Data("berita acara tidak ditemukan".into()))
    }

    pub async fn verifikasi_berita_acara_hapus(
        &self,
        id: i64,
        alasan: &str,
        oleh: &str,
    ) -> Result<(), StoreError> {
        let hasil = sqlx::query(
            "UPDATE verifikasi_berita_acara SET hapus_alasan = $2, dihapus_oleh = $3, \
                 dihapus_pada = now() \
             WHERE id = $1 AND dihapus_pada IS NULL",
        )
        .bind(id)
        .bind(alasan)
        .bind(oleh)
        .execute(&self.pool)
        .await?;
        if hasil.rows_affected() == 0 {
            return aturan("berita acara tidak ditemukan");
        }
        Ok(())
    }

    /// network_id pemilik fitur titik, untuk pemeriksaan scope 404.
    /// Fitur yang dihapus lunak dianggap tidak ada.
    pub async fn verifikasi_fitur_network(
        &self,
        feature_id: i64,
    ) -> Result<Option<i64>, StoreError> {
        let network_id: Option<i64> = sqlx::query_scalar(
            "SELECT network_id FROM features WHERE id = $1 AND deleted_at IS NULL",
        )
        .bind(feature_id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(network_id)
    }

    /// Metadata akurasi satu titik; baris kosong (semua None) bila belum
    /// pernah diisi. None bila fitur tidak ada atau sudah dihapus lunak.
    pub async fn verifikasi_akurasi_ambil(
        &self,
        feature_id: i64,
    ) -> Result<Option<AkurasiTitikRow>, StoreError> {
        let row = sqlx::query(
            "SELECT f.id AS feature_id, f.network_id, f.kode_aset, f.nama, f.feature_type, \
                    m.akurasi_m, m.metode, m.alat_aplikasi, \
                    to_char(m.waktu_ambil, 'YYYY-MM-DD\"T\"HH24:MI:SSOF') AS waktu_ambil, \
                    COALESCE(m.foto_bercap_waktu, false) AS foto_bercap_waktu, \
                    m.foto_ref, m.catatan, m.diperbarui_oleh, \
                    to_char(m.diperbarui_pada, 'YYYY-MM-DD HH24:MI') AS diperbarui_pada \
             FROM features f \
             LEFT JOIN metadata_akurasi_titik m ON m.feature_id = f.id \
             WHERE f.id = $1 AND f.deleted_at IS NULL",
        )
        .bind(feature_id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.as_ref().map(|r| {
            let feature_type: String = r.get("feature_type");
            let akurasi_m: Option<f64> = r.get("akurasi_m");
            AkurasiTitikRow {
                feature_id: r.get("feature_id"),
                network_id: r.get("network_id"),
                kode_aset: r.get("kode_aset"),
                nama: r.get("nama"),
                batas_akurasi_m: pipa_core::verifikasi::batas_akurasi_m(&feature_type),
                melebihi_batas: pipa_core::verifikasi::akurasi_melebihi_batas(
                    &feature_type,
                    akurasi_m,
                ),
                feature_type,
                akurasi_m,
                metode: r.get("metode"),
                alat_aplikasi: r.get("alat_aplikasi"),
                waktu_ambil: r.get("waktu_ambil"),
                foto_bercap_waktu: r.get("foto_bercap_waktu"),
                foto_ref: r.get("foto_ref"),
                catatan: r.get("catatan"),
                diperbarui_oleh: r.get("diperbarui_oleh"),
                diperbarui_pada: r.get("diperbarui_pada"),
            }
        }))
    }

    /// Simpan metadata akurasi satu titik (upsert). Pipa adalah garis,
    /// bukan titik, jadi ditolak; titik SR adalah fitur yang sama dengan
    /// sambungan pelanggan.
    pub async fn verifikasi_akurasi_simpan(
        &self,
        feature_id: i64,
        isian: &AkurasiIsian,
        oleh: &str,
    ) -> Result<AkurasiTitikRow, StoreError> {
        let feature_type: Option<String> = sqlx::query_scalar(
            "SELECT feature_type FROM features WHERE id = $1 AND deleted_at IS NULL",
        )
        .bind(feature_id)
        .fetch_optional(&self.pool)
        .await?;
        match feature_type.as_deref() {
            None => return aturan("aset tidak ditemukan"),
            Some("pipa") => {
                return aturan("metadata akurasi hanya untuk titik aset/SR; pipa adalah garis")
            }
            _ => {}
        }
        sqlx::query(
            "INSERT INTO metadata_akurasi_titik (feature_id, akurasi_m, metode, \
                 alat_aplikasi, waktu_ambil, foto_bercap_waktu, foto_ref, catatan, \
                 dibuat_oleh, diperbarui_oleh) \
             VALUES ($1, $2, $3, $4, $5::timestamptz, $6, $7, $8, $9, $9) \
             ON CONFLICT (feature_id) DO UPDATE SET \
                 akurasi_m = EXCLUDED.akurasi_m, metode = EXCLUDED.metode, \
                 alat_aplikasi = EXCLUDED.alat_aplikasi, \
                 waktu_ambil = EXCLUDED.waktu_ambil, \
                 foto_bercap_waktu = EXCLUDED.foto_bercap_waktu, \
                 foto_ref = EXCLUDED.foto_ref, catatan = EXCLUDED.catatan, \
                 diperbarui_oleh = EXCLUDED.diperbarui_oleh, diperbarui_pada = now()",
        )
        .bind(feature_id)
        .bind(isian.akurasi_m)
        .bind(&isian.metode)
        .bind(&isian.alat_aplikasi)
        .bind(&isian.waktu_ambil)
        .bind(isian.foto_bercap_waktu)
        .bind(&isian.foto_ref)
        .bind(&isian.catatan)
        .bind(oleh)
        .execute(&self.pool)
        .await?;
        self.verifikasi_akurasi_ambil(feature_id)
            .await?
            .ok_or_else(|| StoreError::Data("aset tidak ditemukan".into()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use pipa_core::simamad::{KinerjaMasukan, SumberAirMasukan};
    use pipa_core::verifikasi::{AkurasiMasukan, BeritaAcaraMasukan};
    use sqlx::PgPool;

    #[ignore = "butuh database PostgreSQL"]
    #[sqlx::test(migrator = "crate::MIGRATOR")]
    async fn verifikasi_alur_berita_acara_dan_akurasi(pool: PgPool) {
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

        // Awal: draf tanpa baris verifikasi, validasi galat kinerja+sumber.
        let awal = store.verifikasi_unit(unit).await.unwrap().unwrap();
        assert_eq!(awal.status.status, "draf");
        assert!(!awal.status.masuk_agregat_resmi);
        assert!(ada_galat_keras(&awal.validasi));

        // Kinerja dan sumber bersih, satu SR di dalam batas akurasi 12 m.
        let kinerja = KinerjaMasukan {
            tahun: Some(2026),
            triwulan: Some(3),
            sr_terpasang: Some(100),
            sr_mengalir: Some(90),
            jumlah_pembayar: Some(80),
            ..Default::default()
        }
        .validasi()
        .unwrap();
        store
            .simamad_kinerja_simpan(unit, &kinerja, "uji")
            .await
            .unwrap();
        let sumber = SumberAirMasukan {
            nama_sumber: Some("Mata Air Contoh".into()),
            debit_kemarau_lps: Some(2.5),
            metode_pengukuran: Some("current meter".into()),
            tanggal_pengukuran: Some("2026-09-15".into()),
            ..Default::default()
        }
        .validasi()
        .unwrap();
        store
            .simamad_sumber_tambah(unit, &sumber, "uji")
            .await
            .unwrap();
        let sr: i64 = sqlx::query_scalar(
            "INSERT INTO features (network_id, feature_type, geom) \
             VALUES ($1, 'sr', ST_SetSRID(ST_MakePoint(107.1, -6.8), 4326)) RETURNING id",
        )
        .bind(unit)
        .fetch_one(&pool)
        .await
        .unwrap();
        let akurasi = AkurasiMasukan {
            akurasi_m: Some(12.0),
            metode: Some("gnss_ponsel".into()),
            alat_aplikasi: Some("QField".into()),
            waktu_ambil: Some("2026-12-22T09:30:00+07:00".into()),
            foto_bercap_waktu: Some(true),
            ..Default::default()
        }
        .validasi()
        .unwrap();
        let tersimpan = store
            .verifikasi_akurasi_simpan(sr, &akurasi, "uji")
            .await
            .unwrap();
        assert!(tersimpan.melebihi_batas);
        assert_eq!(tersimpan.batas_akurasi_m, Some(10.0));

        // Akurasi melebihi batas hanya peringatan: penetapan tidak terhalang.
        let unit_data = store.verifikasi_unit(unit).await.unwrap().unwrap();
        assert!(!ada_galat_keras(&unit_data.validasi));
        assert_eq!(unit_data.ringkasan.akurasi_melebihi_sr_hu, 1);
        assert_eq!(unit_data.titik_perhatian.len(), 1);

        // Alur berjenjang dan penolakan peran.
        let h = store
            .verifikasi_transisi(unit, AksiVerifikasi::Ajukan, None, "kpspam1", Role::Kpspam)
            .await
            .unwrap();
        assert_eq!(
            (h.status.status.as_str(), h.status.tahap.as_str()),
            ("diajukan", "fasilitator")
        );
        assert_eq!(h.status.putaran, 1);
        assert!(store
            .verifikasi_transisi(
                unit,
                AksiVerifikasi::Teruskan,
                None,
                "kpspam1",
                Role::Kpspam
            )
            .await
            .is_err());
        let h = store
            .verifikasi_transisi(
                unit,
                AksiVerifikasi::Kembalikan,
                Some("perbaiki akurasi SR"),
                "editor1",
                Role::Editor,
            )
            .await
            .unwrap();
        assert_eq!(h.status.status, "perlu_perbaikan");
        store
            .verifikasi_transisi(unit, AksiVerifikasi::Ajukan, None, "kpspam1", Role::Kpspam)
            .await
            .unwrap();
        store
            .verifikasi_transisi(
                unit,
                AksiVerifikasi::Teruskan,
                None,
                "editor1",
                Role::Editor,
            )
            .await
            .unwrap();
        assert!(store
            .verifikasi_transisi(
                unit,
                AksiVerifikasi::TetapkanTerverifikasi,
                None,
                "editor1",
                Role::Editor,
            )
            .await
            .is_err());
        let h = store
            .verifikasi_transisi(
                unit,
                AksiVerifikasi::TetapkanTerverifikasi,
                None,
                "admin1",
                Role::Admin,
            )
            .await
            .unwrap();
        assert_eq!(h.status.status, "terverifikasi");
        assert!(h.status.masuk_agregat_resmi);
        assert_eq!(h.riwayat.len(), 5);
        let resmi = store.verifikasi_daftar(None, true).await.unwrap();
        assert_eq!(resmi.len(), 1);

        // Berita acara tambah, ubah status, hapus lunak.
        let ba = BeritaAcaraMasukan {
            tanggal: Some("2026-12-22".into()),
            nama_kepala_desa: Some("Kepala Desa Contoh".into()),
            nama_ketua_pengelola: Some("Ketua Pengelola Contoh".into()),
            ..Default::default()
        }
        .validasi()
        .unwrap();
        let ba = store
            .verifikasi_berita_acara_tambah(unit, &ba, "uji")
            .await
            .unwrap();
        assert_eq!(ba.status, "belum_ditandatangani");
        assert_eq!(ba.desa_nama.as_deref(), Some("Desa Contoh"));
        store
            .verifikasi_berita_acara_hapus(ba.id, "salah catat", "uji")
            .await
            .unwrap();
        assert!(store
            .verifikasi_berita_acara_ambil(ba.id)
            .await
            .unwrap()
            .is_none());
    }
}
