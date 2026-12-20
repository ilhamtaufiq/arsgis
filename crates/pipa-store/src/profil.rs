//! Profil KPSPAM per unit SPAM: profil pengelola, dokumen khusus dan
//! kelembagaan, RPAM dan audit, alokasi biaya OP, dan informasi SDM.
//!
//! Aturan murni ada di `pipa_core::profil`. Pemanggil (pipa-api) wajib
//! memeriksa izin dan scope unit sebelum memanggil fungsi di sini; modul ini
//! tidak tahu peran. Berkas fisik dokumen disimpan pipa-api di DOKUMEN_DIR;
//! modul ini hanya metadata. Tidak ada hapus permanen: dokumen, alokasi, dan
//! jabatan dihapus lunak beralasan tercatat.

use pipa_core::profil::{
    hitung_kelengkapan, membentuk_siklus_sdm, perbandingan_op, profil_inti_lengkap, urut_pohon_sdm,
    AlokasiOpIsian, DokumenKelembagaanIsian, DokumenKhususIsian, KelengkapanMasukan,
    KelengkapanProfil, PerbandinganOp, ProfilIsian, RpamIsian, SdmIsian, SdmPohon,
};
use serde::Serialize;
use sqlx::Row;

use crate::keuangan::TarifRow;
use crate::{Store, StoreError};

fn aturan<T>(pesan: impl Into<String>) -> Result<T, StoreError> {
    Err(StoreError::Aturan(pesan.into()))
}
fn konflik<T>(pesan: impl Into<String>) -> Result<T, StoreError> {
    Err(StoreError::Konflik(pesan.into()))
}

#[derive(Debug, Clone, Serialize)]
pub struct ProfilRow {
    pub network_id: i64,
    pub jenis_pengelola: Option<String>,
    pub nama_pengelola: Option<String>,
    pub kondisi_kinerja: Option<String>,
    pub alamat: Option<String>,
    pub kabupaten: Option<String>,
    pub desa_id: Option<i64>,
    pub desa_nama: Option<String>,
    pub kecamatan: Option<String>,
    pub nama_penanggung_jawab: Option<String>,
    pub email: Option<String>,
    pub no_handphone: Option<String>,
    pub pemilik_aset: Option<String>,
    pub tarif_laporan_rp_per_m3: Option<i64>,
    pub kebutuhan_biaya_op_tahunan_rp: Option<i64>,
    pub pendamping_penyusunan_rpam: Option<String>,
    pub tahun_pengesahan_rpam: Option<i64>,
    pub tahun_audit_internal: Option<i64>,
    pub tahun_audit_eksternal: Option<i64>,
    pub diperbarui_oleh: String,
    pub diperbarui_pada: String,
}

const PROFIL_SELECT: &str = "SELECT p.network_id, p.jenis_pengelola, p.nama_pengelola, \
    p.kondisi_kinerja, p.alamat, p.kabupaten, p.desa_id, d.nama AS desa_nama, \
    d.kecamatan, p.nama_penanggung_jawab, p.email, p.no_handphone, p.pemilik_aset, \
    p.tarif_laporan_rp_per_m3, p.kebutuhan_biaya_op_tahunan_rp, \
    p.pendamping_penyusunan_rpam, p.tahun_pengesahan_rpam::bigint AS tahun_pengesahan_rpam, \
    p.tahun_audit_internal::bigint AS tahun_audit_internal, \
    p.tahun_audit_eksternal::bigint AS tahun_audit_eksternal, p.diperbarui_oleh, \
    to_char(p.diperbarui_pada, 'YYYY-MM-DD HH24:MI') AS diperbarui_pada \
    FROM profil_kpspam p LEFT JOIN ref_desa d ON d.id = p.desa_id";

fn profil_row(r: &sqlx::postgres::PgRow) -> ProfilRow {
    ProfilRow {
        network_id: r.get("network_id"),
        jenis_pengelola: r.get("jenis_pengelola"),
        nama_pengelola: r.get("nama_pengelola"),
        kondisi_kinerja: r.get("kondisi_kinerja"),
        alamat: r.get("alamat"),
        kabupaten: r.get("kabupaten"),
        desa_id: r.get("desa_id"),
        desa_nama: r.get("desa_nama"),
        kecamatan: r.get("kecamatan"),
        nama_penanggung_jawab: r.get("nama_penanggung_jawab"),
        email: r.get("email"),
        no_handphone: r.get("no_handphone"),
        pemilik_aset: r.get("pemilik_aset"),
        tarif_laporan_rp_per_m3: r.get("tarif_laporan_rp_per_m3"),
        kebutuhan_biaya_op_tahunan_rp: r.get("kebutuhan_biaya_op_tahunan_rp"),
        pendamping_penyusunan_rpam: r.get("pendamping_penyusunan_rpam"),
        tahun_pengesahan_rpam: r.get("tahun_pengesahan_rpam"),
        tahun_audit_internal: r.get("tahun_audit_internal"),
        tahun_audit_eksternal: r.get("tahun_audit_eksternal"),
        diperbarui_oleh: r.get("diperbarui_oleh"),
        diperbarui_pada: r.get("diperbarui_pada"),
    }
}

/// Prefill tampilan dari data sinkron bila profil kosong. Hanya dibaca,
/// tidak pernah ditulis balik ke tabel sinkron.
#[derive(Debug, Clone, Serialize)]
pub struct PrefillProfil {
    pub network_id: i64,
    pub nama_unit: String,
    /// Nama Pokmas efektif desa unit (koreksi arsgis bila ada, selain itu
    /// hasil sinkron APIAMIS).
    pub nama_pengelola_pokmas: Option<String>,
    pub desa_id: Option<i64>,
    pub desa_nama: Option<String>,
    pub kecamatan: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DesaPilihan {
    pub id: i64,
    pub nama: String,
    pub kecamatan: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct DokumenKhususRow {
    pub id: i64,
    pub network_id: i64,
    pub jenis: String,
    pub ada: bool,
    pub legalitas: Option<String>,
    pub periode_awal: Option<i64>,
    pub periode_akhir: Option<i64>,
    pub tanggal_dokumen: Option<String>,
    pub punya_berkas: bool,
    pub nama_asli: Option<String>,
    pub mime: Option<String>,
    pub ukuran_bytes: Option<i64>,
    pub diperbarui_oleh: String,
    pub diperbarui_pada: String,
}

const DOKUMEN_KHUSUS_COLS: &str = "id, network_id, jenis, ada, legalitas, \
    periode_awal::bigint AS periode_awal, periode_akhir::bigint AS periode_akhir, \
    to_char(tanggal_dokumen, 'YYYY-MM-DD') AS tanggal_dokumen, \
    (berkas IS NOT NULL) AS punya_berkas, nama_asli, mime, ukuran_bytes, \
    diperbarui_oleh, to_char(diperbarui_pada, 'YYYY-MM-DD HH24:MI') AS diperbarui_pada";

fn dokumen_khusus_row(r: &sqlx::postgres::PgRow) -> DokumenKhususRow {
    DokumenKhususRow {
        id: r.get("id"),
        network_id: r.get("network_id"),
        jenis: r.get("jenis"),
        ada: r.get("ada"),
        legalitas: r.get("legalitas"),
        periode_awal: r.get("periode_awal"),
        periode_akhir: r.get("periode_akhir"),
        tanggal_dokumen: r.get("tanggal_dokumen"),
        punya_berkas: r.get("punya_berkas"),
        nama_asli: r.get("nama_asli"),
        mime: r.get("mime"),
        ukuran_bytes: r.get("ukuran_bytes"),
        diperbarui_oleh: r.get("diperbarui_oleh"),
        diperbarui_pada: r.get("diperbarui_pada"),
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct DokumenKelembagaanRow {
    pub id: i64,
    pub network_id: i64,
    pub jenis_dokumen: String,
    pub keterangan: Option<String>,
    pub tanggal: Option<String>,
    pub nama_asli: Option<String>,
    pub mime: String,
    pub ukuran_bytes: i64,
    pub dibuat_oleh: String,
    pub dibuat_pada: String,
}

const DOKUMEN_KELEMBAGAAN_COLS: &str = "id, network_id, jenis_dokumen, keterangan, \
    to_char(tanggal, 'YYYY-MM-DD') AS tanggal, nama_asli, mime, ukuran_bytes, dibuat_oleh, \
    to_char(dibuat_pada, 'YYYY-MM-DD HH24:MI') AS dibuat_pada";

fn dokumen_kelembagaan_row(r: &sqlx::postgres::PgRow) -> DokumenKelembagaanRow {
    DokumenKelembagaanRow {
        id: r.get("id"),
        network_id: r.get("network_id"),
        jenis_dokumen: r.get("jenis_dokumen"),
        keterangan: r.get("keterangan"),
        tanggal: r.get("tanggal"),
        nama_asli: r.get("nama_asli"),
        mime: r.get("mime"),
        ukuran_bytes: r.get("ukuran_bytes"),
        dibuat_oleh: r.get("dibuat_oleh"),
        dibuat_pada: r.get("dibuat_pada"),
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct AlokasiOpRow {
    pub id: i64,
    pub network_id: i64,
    pub tahun_anggaran: i64,
    pub sumber_dana: String,
    pub pagu_rp: i64,
    pub catatan: Option<String>,
    pub diperbarui_oleh: String,
    pub diperbarui_pada: String,
}

const ALOKASI_OP_COLS: &str = "id, network_id, tahun_anggaran::bigint AS tahun_anggaran, \
    sumber_dana, pagu_rp, catatan, diperbarui_oleh, \
    to_char(diperbarui_pada, 'YYYY-MM-DD HH24:MI') AS diperbarui_pada";

fn alokasi_op_row(r: &sqlx::postgres::PgRow) -> AlokasiOpRow {
    AlokasiOpRow {
        id: r.get("id"),
        network_id: r.get("network_id"),
        tahun_anggaran: r.get("tahun_anggaran"),
        sumber_dana: r.get("sumber_dana"),
        pagu_rp: r.get("pagu_rp"),
        catatan: r.get("catatan"),
        diperbarui_oleh: r.get("diperbarui_oleh"),
        diperbarui_pada: r.get("diperbarui_pada"),
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct SdmRow {
    pub id: i64,
    pub network_id: i64,
    pub jabatan: String,
    pub nama_lengkap: Option<String>,
    pub atasan_id: Option<i64>,
    pub urutan: i64,
    /// Tingkat indentasi pohon struktur, dihitung pipa-core.
    pub tingkat: i64,
    pub diperbarui_oleh: String,
    pub diperbarui_pada: String,
}

/// Metadata berkas yang sudah ditulis pipa-api ke DOKUMEN_DIR.
#[derive(Debug, Clone)]
pub struct BerkasBaru {
    pub berkas: String,
    pub nama_asli: Option<String>,
    pub mime: String,
    pub ukuran_bytes: i64,
}

/// Berkas aktif untuk unduhan terautentikasi.
#[derive(Debug, Clone)]
pub struct BerkasUnduhan {
    pub network_id: i64,
    pub berkas: String,
    pub nama_asli: Option<String>,
    pub mime: String,
}

/// Seluruh data tab Profil satu unit dalam satu respons.
#[derive(Debug, Clone, Serialize)]
pub struct ProfilUnit {
    pub prefill: PrefillProfil,
    pub profil: Option<ProfilRow>,
    /// Tarif keuangan yang berlaku periode berjalan per golongan, hanya-baca.
    /// Inilah tarif sumber perhitungan tagihan, bukan tarif laporan profil.
    pub tarif_aktif: Vec<TarifRow>,
    pub dokumen_khusus: Vec<DokumenKhususRow>,
    pub dokumen_kelembagaan: Vec<DokumenKelembagaanRow>,
    pub alokasi_op: Vec<AlokasiOpRow>,
    pub perbandingan_op: PerbandinganOp,
    pub sdm: Vec<SdmRow>,
    pub kelengkapan: KelengkapanProfil,
    pub desa_pilihan: Vec<DesaPilihan>,
}

impl Store {
    /// Data tab Profil satu unit. None bila jaringan tidak ada.
    /// `periode` YYYY-MM untuk tarif aktif, `tahun` untuk alokasi OP dan
    /// kelengkapan tahun berjalan.
    pub async fn profil_unit(
        &self,
        network_id: i64,
        periode: &str,
        tahun: i64,
    ) -> Result<Option<ProfilUnit>, StoreError> {
        let Some(prefill) = self.prefill_profil(network_id).await? else {
            return Ok(None);
        };
        let profil = self.profil_row(network_id).await?;
        let (_, tarif_aktif) = self.keuangan_tarif(network_id, periode).await?;
        let dokumen_khusus = self.daftar_dokumen_khusus(network_id).await?;
        let dokumen_kelembagaan = self.daftar_dokumen_kelembagaan(network_id).await?;
        let alokasi_op = self.daftar_alokasi_op(network_id).await?;
        let sdm = self.daftar_sdm(network_id).await?;
        let realisasi = self.realisasi_kas_keluar(network_id, tahun).await?;
        let pagu_tahun: Vec<i64> = alokasi_op
            .iter()
            .filter(|a| a.tahun_anggaran == tahun)
            .map(|a| a.pagu_rp)
            .collect();
        let perbandingan = perbandingan_op(
            tahun,
            profil
                .as_ref()
                .and_then(|p| p.kebutuhan_biaya_op_tahunan_rp),
            &pagu_tahun,
            realisasi,
        );
        let kelengkapan = hitung_kelengkapan(kelengkapan_masukan(
            profil.as_ref(),
            &dokumen_khusus,
            !pagu_tahun.is_empty(),
            !sdm.is_empty(),
        ));
        let desa_pilihan = sqlx::query(
            "SELECT id, nama, kecamatan FROM ref_desa WHERE aktif ORDER BY kecamatan, nama",
        )
        .fetch_all(&self.pool)
        .await?
        .iter()
        .map(|r| DesaPilihan {
            id: r.get("id"),
            nama: r.get("nama"),
            kecamatan: r.get("kecamatan"),
        })
        .collect();
        Ok(Some(ProfilUnit {
            prefill,
            profil,
            tarif_aktif,
            dokumen_khusus,
            dokumen_kelembagaan,
            alokasi_op,
            perbandingan_op: perbandingan,
            sdm,
            kelengkapan,
            desa_pilihan,
        }))
    }

    /// Kelengkapan profil saja, untuk panel Perlu dilengkapi di beranda.
    /// None bila jaringan tidak ada.
    pub async fn profil_kelengkapan(
        &self,
        network_id: i64,
        tahun: i64,
    ) -> Result<Option<KelengkapanProfil>, StoreError> {
        if self.prefill_profil(network_id).await?.is_none() {
            return Ok(None);
        }
        let profil = self.profil_row(network_id).await?;
        let dokumen_khusus = self.daftar_dokumen_khusus(network_id).await?;
        let ada_alokasi: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM alokasi_biaya_op_kpspam \
             WHERE network_id = $1 AND tahun_anggaran = $2 AND dihapus_pada IS NULL)",
        )
        .bind(network_id)
        .bind(tahun as i32)
        .fetch_one(&self.pool)
        .await?;
        let ada_sdm: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM sdm_kpspam \
             WHERE network_id = $1 AND dihapus_pada IS NULL)",
        )
        .bind(network_id)
        .fetch_one(&self.pool)
        .await?;
        Ok(Some(hitung_kelengkapan(kelengkapan_masukan(
            profil.as_ref(),
            &dokumen_khusus,
            ada_alokasi,
            ada_sdm,
        ))))
    }

    async fn prefill_profil(&self, network_id: i64) -> Result<Option<PrefillProfil>, StoreError> {
        let row = sqlx::query(
            "SELECT n.id, n.nama, n.desa_id, d.nama AS desa_nama, d.kecamatan, \
                    COALESCE(o.nama, p.nama) AS nama_pengelola_pokmas \
             FROM networks n \
             LEFT JOIN ref_desa d ON d.id = n.desa_id \
             LEFT JOIN ref_pokmas p ON p.desa_id = n.desa_id \
             LEFT JOIN pokmas_override o ON o.desa_id = n.desa_id \
             WHERE n.id = $1",
        )
        .bind(network_id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(|r| PrefillProfil {
            network_id: r.get("id"),
            nama_unit: r.get("nama"),
            nama_pengelola_pokmas: r.get("nama_pengelola_pokmas"),
            desa_id: r.get("desa_id"),
            desa_nama: r.get("desa_nama"),
            kecamatan: r.get("kecamatan"),
        }))
    }

    async fn profil_row(&self, network_id: i64) -> Result<Option<ProfilRow>, StoreError> {
        let row = sqlx::query(&format!("{PROFIL_SELECT} WHERE p.network_id = $1"))
            .bind(network_id)
            .fetch_optional(&self.pool)
            .await?;
        Ok(row.as_ref().map(profil_row))
    }

    async fn daftar_dokumen_khusus(
        &self,
        network_id: i64,
    ) -> Result<Vec<DokumenKhususRow>, StoreError> {
        Ok(sqlx::query(&format!(
            "SELECT {DOKUMEN_KHUSUS_COLS} FROM dokumen_khusus_kpspam \
             WHERE network_id = $1 AND status = 'aktif' ORDER BY jenis"
        ))
        .bind(network_id)
        .fetch_all(&self.pool)
        .await?
        .iter()
        .map(dokumen_khusus_row)
        .collect())
    }

    async fn daftar_dokumen_kelembagaan(
        &self,
        network_id: i64,
    ) -> Result<Vec<DokumenKelembagaanRow>, StoreError> {
        Ok(sqlx::query(&format!(
            "SELECT {DOKUMEN_KELEMBAGAAN_COLS} FROM dokumen_kelembagaan_kpspam \
             WHERE network_id = $1 AND dihapus_pada IS NULL ORDER BY id DESC"
        ))
        .bind(network_id)
        .fetch_all(&self.pool)
        .await?
        .iter()
        .map(dokumen_kelembagaan_row)
        .collect())
    }

    async fn daftar_alokasi_op(&self, network_id: i64) -> Result<Vec<AlokasiOpRow>, StoreError> {
        Ok(sqlx::query(&format!(
            "SELECT {ALOKASI_OP_COLS} FROM alokasi_biaya_op_kpspam \
             WHERE network_id = $1 AND dihapus_pada IS NULL \
             ORDER BY tahun_anggaran DESC, sumber_dana, id"
        ))
        .bind(network_id)
        .fetch_all(&self.pool)
        .await?
        .iter()
        .map(alokasi_op_row)
        .collect())
    }

    async fn daftar_sdm(&self, network_id: i64) -> Result<Vec<SdmRow>, StoreError> {
        let rows = sqlx::query(
            "SELECT id, network_id, jabatan, nama_lengkap, atasan_id, urutan::bigint AS urutan, \
                    diperbarui_oleh, to_char(diperbarui_pada, 'YYYY-MM-DD HH24:MI') AS diperbarui_pada \
             FROM sdm_kpspam WHERE network_id = $1 AND dihapus_pada IS NULL",
        )
        .bind(network_id)
        .fetch_all(&self.pool)
        .await?;
        let mut daftar: Vec<SdmRow> = rows
            .iter()
            .map(|r| SdmRow {
                id: r.get("id"),
                network_id: r.get("network_id"),
                jabatan: r.get("jabatan"),
                nama_lengkap: r.get("nama_lengkap"),
                atasan_id: r.get("atasan_id"),
                urutan: r.get("urutan"),
                tingkat: 0,
                diperbarui_oleh: r.get("diperbarui_oleh"),
                diperbarui_pada: r.get("diperbarui_pada"),
            })
            .collect();
        let pohon: Vec<SdmPohon> = daftar
            .iter()
            .map(|j| SdmPohon {
                id: j.id,
                atasan_id: j.atasan_id,
                urutan: j.urutan,
                jabatan: j.jabatan.clone(),
            })
            .collect();
        let urutan = urut_pohon_sdm(&pohon);
        daftar.sort_by_key(|j| {
            urutan
                .iter()
                .position(|(id, _)| *id == j.id)
                .unwrap_or(usize::MAX)
        });
        for j in &mut daftar {
            j.tingkat = urutan
                .iter()
                .find(|(id, _)| *id == j.id)
                .map(|(_, t)| *t as i64)
                .unwrap_or(0);
        }
        Ok(daftar)
    }

    /// Realisasi pengeluaran kas keuangan satu tahun: baris kas keluar yang
    /// tidak di-void. Dibaca dari buku kas tahap 4, tidak dicatat ulang.
    async fn realisasi_kas_keluar(&self, network_id: i64, tahun: i64) -> Result<i64, StoreError> {
        let total: i64 = sqlx::query_scalar(
            "SELECT COALESCE(SUM(jumlah_rp), 0)::bigint FROM keuangan_kas \
             WHERE network_id = $1 AND jenis = 'keluar' AND divoid_pada IS NULL \
               AND EXTRACT(YEAR FROM tanggal)::bigint = $2",
        )
        .bind(network_id)
        .bind(tahun)
        .fetch_one(&self.pool)
        .await?;
        Ok(total)
    }

    /// Simpan Edit Profil (upsert per unit) beserta riwayatnya. Kolom RPAM
    /// tidak disentuh. Desa harus ada di ref_desa.
    pub async fn profil_simpan(
        &self,
        network_id: i64,
        isian: &ProfilIsian,
        oleh: &str,
    ) -> Result<ProfilRow, StoreError> {
        if let Some(desa_id) = isian.desa_id {
            let ada: bool = sqlx::query_scalar(
                "SELECT EXISTS (SELECT 1 FROM ref_desa WHERE id = $1 AND aktif)",
            )
            .bind(desa_id)
            .fetch_one(&self.pool)
            .await?;
            if !ada {
                return aturan("desa tidak ditemukan");
            }
        }
        let mut tx = self.pool.begin().await?;
        let sebelum = profil_snapshot(&mut tx, network_id).await?;
        sqlx::query(
            "INSERT INTO profil_kpspam (network_id, jenis_pengelola, nama_pengelola, \
                 kondisi_kinerja, alamat, kabupaten, desa_id, nama_penanggung_jawab, email, \
                 no_handphone, pemilik_aset, tarif_laporan_rp_per_m3, \
                 kebutuhan_biaya_op_tahunan_rp, dibuat_oleh, diperbarui_oleh) \
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14) \
             ON CONFLICT (network_id) DO UPDATE SET \
                 jenis_pengelola = EXCLUDED.jenis_pengelola, \
                 nama_pengelola = EXCLUDED.nama_pengelola, \
                 kondisi_kinerja = EXCLUDED.kondisi_kinerja, \
                 alamat = EXCLUDED.alamat, kabupaten = EXCLUDED.kabupaten, \
                 desa_id = EXCLUDED.desa_id, \
                 nama_penanggung_jawab = EXCLUDED.nama_penanggung_jawab, \
                 email = EXCLUDED.email, no_handphone = EXCLUDED.no_handphone, \
                 pemilik_aset = EXCLUDED.pemilik_aset, \
                 tarif_laporan_rp_per_m3 = EXCLUDED.tarif_laporan_rp_per_m3, \
                 kebutuhan_biaya_op_tahunan_rp = EXCLUDED.kebutuhan_biaya_op_tahunan_rp, \
                 diperbarui_oleh = EXCLUDED.diperbarui_oleh, diperbarui_pada = now()",
        )
        .bind(network_id)
        .bind(&isian.jenis_pengelola)
        .bind(&isian.nama_pengelola)
        .bind(&isian.kondisi_kinerja)
        .bind(&isian.alamat)
        .bind(&isian.kabupaten)
        .bind(isian.desa_id)
        .bind(&isian.nama_penanggung_jawab)
        .bind(&isian.email)
        .bind(&isian.no_handphone)
        .bind(&isian.pemilik_aset)
        .bind(isian.tarif_laporan_rp_per_m3)
        .bind(isian.kebutuhan_biaya_op_tahunan_rp)
        .bind(oleh)
        .execute(&mut *tx)
        .await?;
        let sesudah = profil_snapshot(&mut tx, network_id).await?;
        catat_riwayat(&mut tx, network_id, "profil", sebelum, sesudah, oleh).await?;
        tx.commit().await?;
        self.profil_row(network_id)
            .await?
            .ok_or_else(|| StoreError::Data("profil hilang sesaat setelah disimpan".into()))
    }

    /// Simpan bagian RPAM dan audit (upsert per unit) beserta riwayatnya.
    /// Kolom Edit Profil tidak disentuh.
    pub async fn profil_rpam_simpan(
        &self,
        network_id: i64,
        isian: &RpamIsian,
        oleh: &str,
    ) -> Result<ProfilRow, StoreError> {
        let mut tx = self.pool.begin().await?;
        let sebelum = profil_snapshot(&mut tx, network_id).await?;
        sqlx::query(
            "INSERT INTO profil_kpspam (network_id, pendamping_penyusunan_rpam, \
                 tahun_pengesahan_rpam, tahun_audit_internal, tahun_audit_eksternal, \
                 dibuat_oleh, diperbarui_oleh) \
             VALUES ($1,$2,$3,$4,$5,$6,$6) \
             ON CONFLICT (network_id) DO UPDATE SET \
                 pendamping_penyusunan_rpam = EXCLUDED.pendamping_penyusunan_rpam, \
                 tahun_pengesahan_rpam = EXCLUDED.tahun_pengesahan_rpam, \
                 tahun_audit_internal = EXCLUDED.tahun_audit_internal, \
                 tahun_audit_eksternal = EXCLUDED.tahun_audit_eksternal, \
                 diperbarui_oleh = EXCLUDED.diperbarui_oleh, diperbarui_pada = now()",
        )
        .bind(network_id)
        .bind(&isian.pendamping_penyusunan_rpam)
        .bind(isian.tahun_pengesahan_rpam.map(|t| t as i32))
        .bind(isian.tahun_audit_internal.map(|t| t as i32))
        .bind(isian.tahun_audit_eksternal.map(|t| t as i32))
        .bind(oleh)
        .execute(&mut *tx)
        .await?;
        let sesudah = profil_snapshot(&mut tx, network_id).await?;
        catat_riwayat(&mut tx, network_id, "rpam", sebelum, sesudah, oleh).await?;
        tx.commit().await?;
        self.profil_row(network_id)
            .await?
            .ok_or_else(|| StoreError::Data("profil hilang sesaat setelah disimpan".into()))
    }

    /// Berkas aktif dokumen khusus, untuk memeriksa syarat "ada wajib berkas"
    /// dan scope unduhan.
    pub async fn dokumen_khusus_aktif(
        &self,
        network_id: i64,
        jenis: &str,
    ) -> Result<Option<DokumenKhususRow>, StoreError> {
        let row = sqlx::query(&format!(
            "SELECT {DOKUMEN_KHUSUS_COLS} FROM dokumen_khusus_kpspam \
             WHERE network_id = $1 AND jenis = $2 AND status = 'aktif'"
        ))
        .bind(network_id)
        .bind(jenis)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.as_ref().map(dokumen_khusus_row))
    }

    /// Simpan metadata dokumen khusus tanpa berkas baru. Ada=true hanya
    /// diterima bila berkas aktif sudah ada (dijaga pemanggil dan di sini);
    /// ada=false menghapus lunak berkas aktif dengan alasan tercatat.
    pub async fn dokumen_khusus_simpan_metadata(
        &self,
        network_id: i64,
        isian: &DokumenKhususIsian,
        oleh: &str,
    ) -> Result<DokumenKhususRow, StoreError> {
        let mut tx = self.pool.begin().await?;
        let aktif = dokumen_khusus_aktif_tx(&mut tx, network_id, &isian.jenis).await?;
        if isian.ada {
            let Some((id, punya_berkas)) = aktif else {
                return aturan("berkas dokumen wajib diunggah bila dokumen ada");
            };
            if !punya_berkas {
                return aturan("berkas dokumen wajib diunggah bila dokumen ada");
            }
            sqlx::query(
                "UPDATE dokumen_khusus_kpspam SET ada = true, legalitas = $2, \
                     periode_awal = $3, periode_akhir = $4, \
                     tanggal_dokumen = $5::date, diperbarui_oleh = $6, diperbarui_pada = now() \
                 WHERE id = $1",
            )
            .bind(id)
            .bind(&isian.legalitas)
            .bind(isian.periode_awal.map(|t| t as i32))
            .bind(isian.periode_akhir.map(|t| t as i32))
            .bind(&isian.tanggal_dokumen)
            .bind(oleh)
            .execute(&mut *tx)
            .await?;
        } else {
            if let Some((id, _)) = aktif {
                sqlx::query(
                    "UPDATE dokumen_khusus_kpspam SET status = 'dihapus', \
                         hapus_alasan = 'dokumen dinyatakan tidak ada', \
                         dihapus_oleh = $2, dihapus_pada = now(), \
                         diperbarui_oleh = $2, diperbarui_pada = now() WHERE id = $1",
                )
                .bind(id)
                .bind(oleh)
                .execute(&mut *tx)
                .await?;
            }
            sqlx::query(
                "INSERT INTO dokumen_khusus_kpspam (network_id, jenis, ada, dibuat_oleh, diperbarui_oleh) \
                 VALUES ($1, $2, false, $3, $3)",
            )
            .bind(network_id)
            .bind(&isian.jenis)
            .bind(oleh)
            .execute(&mut *tx)
            .await?;
        }
        tx.commit().await?;
        self.dokumen_khusus_aktif(network_id, &isian.jenis)
            .await?
            .ok_or_else(|| StoreError::Data("dokumen khusus hilang sesaat setelah disimpan".into()))
    }

    /// Unggah berkas dokumen khusus beserta metadatanya. Berkas aktif lama
    /// dihapus lunak berstatus diganti dengan alasan tercatat.
    pub async fn dokumen_khusus_unggah(
        &self,
        network_id: i64,
        isian: &DokumenKhususIsian,
        berkas: &BerkasBaru,
        oleh: &str,
    ) -> Result<DokumenKhususRow, StoreError> {
        let mut tx = self.pool.begin().await?;
        if let Some((id, _)) = dokumen_khusus_aktif_tx(&mut tx, network_id, &isian.jenis).await? {
            sqlx::query(
                "UPDATE dokumen_khusus_kpspam SET status = 'diganti', \
                     hapus_alasan = 'diganti berkas baru', dihapus_oleh = $2, \
                     dihapus_pada = now(), diperbarui_oleh = $2, diperbarui_pada = now() \
                 WHERE id = $1",
            )
            .bind(id)
            .bind(oleh)
            .execute(&mut *tx)
            .await?;
        }
        sqlx::query(
            "INSERT INTO dokumen_khusus_kpspam (network_id, jenis, ada, legalitas, \
                 periode_awal, periode_akhir, tanggal_dokumen, berkas, nama_asli, mime, \
                 ukuran_bytes, dibuat_oleh, diperbarui_oleh) \
             VALUES ($1,$2,true,$3,$4,$5,$6::date,$7,$8,$9,$10,$11,$11)",
        )
        .bind(network_id)
        .bind(&isian.jenis)
        .bind(&isian.legalitas)
        .bind(isian.periode_awal.map(|t| t as i32))
        .bind(isian.periode_akhir.map(|t| t as i32))
        .bind(&isian.tanggal_dokumen)
        .bind(&berkas.berkas)
        .bind(&berkas.nama_asli)
        .bind(&berkas.mime)
        .bind(berkas.ukuran_bytes)
        .bind(oleh)
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        self.dokumen_khusus_aktif(network_id, &isian.jenis)
            .await?
            .ok_or_else(|| StoreError::Data("dokumen khusus hilang sesaat setelah diunggah".into()))
    }

    /// Tambah dokumen kelembagaan beserta berkasnya.
    pub async fn dokumen_kelembagaan_tambah(
        &self,
        network_id: i64,
        isian: &DokumenKelembagaanIsian,
        berkas: &BerkasBaru,
        oleh: &str,
    ) -> Result<DokumenKelembagaanRow, StoreError> {
        let row = sqlx::query(&format!(
            "INSERT INTO dokumen_kelembagaan_kpspam (network_id, jenis_dokumen, keterangan, \
                 tanggal, berkas, nama_asli, mime, ukuran_bytes, dibuat_oleh) \
             VALUES ($1,$2,$3,$4::date,$5,$6,$7,$8,$9) RETURNING {DOKUMEN_KELEMBAGAAN_COLS}"
        ))
        .bind(network_id)
        .bind(&isian.jenis_dokumen)
        .bind(&isian.keterangan)
        .bind(&isian.tanggal)
        .bind(&berkas.berkas)
        .bind(&berkas.nama_asli)
        .bind(&berkas.mime)
        .bind(berkas.ukuran_bytes)
        .bind(oleh)
        .fetch_one(&self.pool)
        .await?;
        Ok(dokumen_kelembagaan_row(&row))
    }

    /// Unit pemilik objek profil per id, untuk pemeriksaan scope 404.
    /// `jenis` salah satu dokumen_khusus, dokumen_kelembagaan, alokasi_op, sdm.
    pub async fn profil_objek_network(
        &self,
        jenis: &str,
        id: i64,
    ) -> Result<Option<i64>, StoreError> {
        let tabel = match jenis {
            "dokumen_khusus" => "dokumen_khusus_kpspam",
            "dokumen_kelembagaan" => "dokumen_kelembagaan_kpspam",
            "alokasi_op" => "alokasi_biaya_op_kpspam",
            "sdm" => "sdm_kpspam",
            _ => return Ok(None),
        };
        let network_id: Option<i64> =
            sqlx::query_scalar(&format!("SELECT network_id FROM {tabel} WHERE id = $1"))
                .bind(id)
                .fetch_optional(&self.pool)
                .await?;
        Ok(network_id)
    }

    /// Berkas aktif satu dokumen untuk unduhan. None bila tidak ada, sudah
    /// dihapus lunak, atau tidak punya berkas.
    pub async fn profil_berkas_unduhan(
        &self,
        sumber: &str,
        id: i64,
    ) -> Result<Option<BerkasUnduhan>, StoreError> {
        let row =
            match sumber {
                "khusus" => {
                    sqlx::query(
                        "SELECT network_id, berkas, nama_asli, mime FROM dokumen_khusus_kpspam \
                     WHERE id = $1 AND status = 'aktif' AND berkas IS NOT NULL",
                    )
                    .bind(id)
                    .fetch_optional(&self.pool)
                    .await?
                }
                "kelembagaan" => sqlx::query(
                    "SELECT network_id, berkas, nama_asli, mime FROM dokumen_kelembagaan_kpspam \
                     WHERE id = $1 AND dihapus_pada IS NULL",
                )
                .bind(id)
                .fetch_optional(&self.pool)
                .await?,
                _ => None,
            };
        Ok(row.map(|r| BerkasUnduhan {
            network_id: r.get("network_id"),
            berkas: r.get("berkas"),
            nama_asli: r.get("nama_asli"),
            mime: r.get("mime"),
        }))
    }

    /// Hapus lunak dokumen kelembagaan beralasan. False bila tidak ada atau
    /// sudah dihapus.
    pub async fn dokumen_kelembagaan_hapus(
        &self,
        id: i64,
        alasan: &str,
        oleh: &str,
    ) -> Result<bool, StoreError> {
        let hasil = sqlx::query(
            "UPDATE dokumen_kelembagaan_kpspam SET hapus_alasan = $2, dihapus_oleh = $3, \
                 dihapus_pada = now() WHERE id = $1 AND dihapus_pada IS NULL",
        )
        .bind(id)
        .bind(alasan)
        .bind(oleh)
        .execute(&self.pool)
        .await?;
        Ok(hasil.rows_affected() > 0)
    }

    pub async fn alokasi_op_tambah(
        &self,
        network_id: i64,
        isian: &AlokasiOpIsian,
        oleh: &str,
    ) -> Result<AlokasiOpRow, StoreError> {
        let row = sqlx::query(&format!(
            "INSERT INTO alokasi_biaya_op_kpspam (network_id, tahun_anggaran, sumber_dana, \
                 pagu_rp, catatan, dibuat_oleh, diperbarui_oleh) \
             VALUES ($1,$2,$3,$4,$5,$6,$6) RETURNING {ALOKASI_OP_COLS}"
        ))
        .bind(network_id)
        .bind(isian.tahun_anggaran as i32)
        .bind(&isian.sumber_dana)
        .bind(isian.pagu_rp)
        .bind(&isian.catatan)
        .bind(oleh)
        .fetch_one(&self.pool)
        .await?;
        Ok(alokasi_op_row(&row))
    }

    /// Ubah alokasi OP aktif. None bila tidak ada atau sudah dihapus.
    pub async fn alokasi_op_ubah(
        &self,
        id: i64,
        isian: &AlokasiOpIsian,
        oleh: &str,
    ) -> Result<Option<AlokasiOpRow>, StoreError> {
        let row = sqlx::query(&format!(
            "UPDATE alokasi_biaya_op_kpspam SET tahun_anggaran = $2, sumber_dana = $3, \
                 pagu_rp = $4, catatan = $5, diperbarui_oleh = $6, diperbarui_pada = now() \
             WHERE id = $1 AND dihapus_pada IS NULL RETURNING {ALOKASI_OP_COLS}"
        ))
        .bind(id)
        .bind(isian.tahun_anggaran as i32)
        .bind(&isian.sumber_dana)
        .bind(isian.pagu_rp)
        .bind(&isian.catatan)
        .bind(oleh)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.as_ref().map(alokasi_op_row))
    }

    pub async fn alokasi_op_hapus(
        &self,
        id: i64,
        alasan: &str,
        oleh: &str,
    ) -> Result<bool, StoreError> {
        let hasil = sqlx::query(
            "UPDATE alokasi_biaya_op_kpspam SET hapus_alasan = $2, dihapus_oleh = $3, \
                 dihapus_pada = now() WHERE id = $1 AND dihapus_pada IS NULL",
        )
        .bind(id)
        .bind(alasan)
        .bind(oleh)
        .execute(&self.pool)
        .await?;
        Ok(hasil.rows_affected() > 0)
    }

    /// Tambah jabatan SDM. Atasan harus jabatan aktif unit yang sama.
    pub async fn sdm_tambah(
        &self,
        network_id: i64,
        isian: &SdmIsian,
        oleh: &str,
    ) -> Result<SdmRow, StoreError> {
        self.periksa_atasan_sdm(network_id, None, isian.atasan_id)
            .await?;
        let id: i64 = sqlx::query_scalar(
            "INSERT INTO sdm_kpspam (network_id, jabatan, nama_lengkap, atasan_id, urutan, \
                 dibuat_oleh, diperbarui_oleh) VALUES ($1,$2,$3,$4,$5,$6,$6) RETURNING id",
        )
        .bind(network_id)
        .bind(&isian.jabatan)
        .bind(&isian.nama_lengkap)
        .bind(isian.atasan_id)
        .bind(isian.urutan as i32)
        .bind(oleh)
        .fetch_one(&self.pool)
        .await?;
        self.sdm_satu(network_id, id).await
    }

    /// Ubah jabatan SDM aktif. Atasan unit sama dan tidak membentuk siklus.
    pub async fn sdm_ubah(
        &self,
        network_id: i64,
        id: i64,
        isian: &SdmIsian,
        oleh: &str,
    ) -> Result<Option<SdmRow>, StoreError> {
        self.periksa_atasan_sdm(network_id, Some(id), isian.atasan_id)
            .await?;
        let hasil = sqlx::query(
            "UPDATE sdm_kpspam SET jabatan = $3, nama_lengkap = $4, atasan_id = $5, \
                 urutan = $6, diperbarui_oleh = $7, diperbarui_pada = now() \
             WHERE id = $1 AND network_id = $2 AND dihapus_pada IS NULL",
        )
        .bind(id)
        .bind(network_id)
        .bind(&isian.jabatan)
        .bind(&isian.nama_lengkap)
        .bind(isian.atasan_id)
        .bind(isian.urutan as i32)
        .bind(oleh)
        .execute(&self.pool)
        .await?;
        if hasil.rows_affected() == 0 {
            return Ok(None);
        }
        Ok(Some(self.sdm_satu(network_id, id).await?))
    }

    /// Hapus lunak jabatan. Ditolak bila masih punya bawahan aktif: pindahkan
    /// bawahan ke atasan lain atau hapus bawahan lebih dulu.
    pub async fn sdm_hapus(&self, id: i64, alasan: &str, oleh: &str) -> Result<bool, StoreError> {
        let bawahan: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM sdm_kpspam WHERE atasan_id = $1 AND dihapus_pada IS NULL",
        )
        .bind(id)
        .fetch_one(&self.pool)
        .await?;
        if bawahan > 0 {
            return konflik(format!(
                "jabatan ini masih punya {bawahan} bawahan aktif; pindahkan bawahan ke atasan lain atau hapus bawahan lebih dulu"
            ));
        }
        let hasil = sqlx::query(
            "UPDATE sdm_kpspam SET hapus_alasan = $2, dihapus_oleh = $3, dihapus_pada = now() \
             WHERE id = $1 AND dihapus_pada IS NULL",
        )
        .bind(id)
        .bind(alasan)
        .bind(oleh)
        .execute(&self.pool)
        .await?;
        Ok(hasil.rows_affected() > 0)
    }

    async fn sdm_satu(&self, network_id: i64, id: i64) -> Result<SdmRow, StoreError> {
        self.daftar_sdm(network_id)
            .await?
            .into_iter()
            .find(|j| j.id == id)
            .ok_or_else(|| StoreError::Data("jabatan hilang sesaat setelah disimpan".into()))
    }

    /// Atasan harus ada, aktif, dan satu unit; perubahan tidak boleh siklus.
    async fn periksa_atasan_sdm(
        &self,
        network_id: i64,
        id: Option<i64>,
        atasan_id: Option<i64>,
    ) -> Result<(), StoreError> {
        let Some(atasan_id) = atasan_id else {
            return Ok(());
        };
        if Some(atasan_id) == id {
            return aturan("jabatan tidak boleh menjadi atasan dirinya sendiri");
        }
        let relasi: Vec<(i64, Option<i64>)> = sqlx::query(
            "SELECT id, atasan_id FROM sdm_kpspam \
             WHERE network_id = $1 AND dihapus_pada IS NULL",
        )
        .bind(network_id)
        .fetch_all(&self.pool)
        .await?
        .iter()
        .map(|r| (r.get("id"), r.get("atasan_id")))
        .collect();
        if !relasi.iter().any(|(j, _)| *j == atasan_id) {
            return aturan("atasan harus jabatan aktif di unit yang sama");
        }
        if let Some(id) = id {
            if membentuk_siklus_sdm(&relasi, id, Some(atasan_id)) {
                return aturan(
                    "atasan ini membentuk siklus struktur: jabatan bawahan tidak boleh menjadi atasan jabatan di atasnya",
                );
            }
        }
        Ok(())
    }
}

fn kelengkapan_masukan(
    profil: Option<&ProfilRow>,
    dokumen_khusus: &[DokumenKhususRow],
    ada_alokasi_tahun_berjalan: bool,
    ada_sdm: bool,
) -> KelengkapanMasukan {
    let dokumen_lengkap = |jenis: &str| {
        dokumen_khusus
            .iter()
            .any(|d| d.jenis == jenis && d.ada && d.punya_berkas)
    };
    KelengkapanMasukan {
        profil_inti: profil.is_some_and(|p| {
            profil_inti_lengkap(&ProfilIsian {
                jenis_pengelola: p.jenis_pengelola.clone(),
                nama_pengelola: p.nama_pengelola.clone(),
                kondisi_kinerja: p.kondisi_kinerja.clone(),
                alamat: p.alamat.clone(),
                kabupaten: p.kabupaten.clone(),
                desa_id: p.desa_id,
                nama_penanggung_jawab: p.nama_penanggung_jawab.clone(),
                email: p.email.clone(),
                no_handphone: p.no_handphone.clone(),
                pemilik_aset: p.pemilik_aset.clone(),
                tarif_laporan_rp_per_m3: p.tarif_laporan_rp_per_m3,
                kebutuhan_biaya_op_tahunan_rp: p.kebutuhan_biaya_op_tahunan_rp,
            })
        }),
        renbis: dokumen_lengkap("renbis"),
        peraturan_klasifikasi: dokumen_lengkap("peraturan_klasifikasi"),
        rpam: profil.is_some_and(|p| p.tahun_pengesahan_rpam.is_some()),
        audit_internal: dokumen_lengkap("audit_internal"),
        audit_eksternal: dokumen_lengkap("audit_eksternal"),
        alokasi_op_tahun_berjalan: ada_alokasi_tahun_berjalan,
        sdm: ada_sdm,
    }
}

async fn profil_snapshot(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    network_id: i64,
) -> Result<Option<serde_json::Value>, StoreError> {
    let snapshot: Option<serde_json::Value> =
        sqlx::query_scalar("SELECT to_jsonb(p) FROM profil_kpspam p WHERE p.network_id = $1")
            .bind(network_id)
            .fetch_optional(&mut **tx)
            .await?;
    Ok(snapshot)
}

async fn catat_riwayat(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    network_id: i64,
    bagian: &str,
    sebelum: Option<serde_json::Value>,
    sesudah: Option<serde_json::Value>,
    oleh: &str,
) -> Result<(), StoreError> {
    sqlx::query(
        "INSERT INTO profil_kpspam_riwayat (network_id, bagian, sebelum, sesudah, diubah_oleh) \
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(network_id)
    .bind(bagian)
    .bind(sebelum)
    .bind(sesudah.unwrap_or_else(|| serde_json::json!({})))
    .bind(oleh)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

/// Baris aktif dokumen khusus di dalam transaksi, dikunci FOR UPDATE supaya
/// penggantian berkas bersamaan tidak meninggalkan dua baris aktif.
async fn dokumen_khusus_aktif_tx(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    network_id: i64,
    jenis: &str,
) -> Result<Option<(i64, bool)>, StoreError> {
    let row = sqlx::query(
        "SELECT id, (berkas IS NOT NULL) AS punya_berkas FROM dokumen_khusus_kpspam \
         WHERE network_id = $1 AND jenis = $2 AND status = 'aktif' FOR UPDATE",
    )
    .bind(network_id)
    .bind(jenis)
    .fetch_optional(&mut **tx)
    .await?;
    Ok(row.map(|r| (r.get("id"), r.get("punya_berkas"))))
}

#[cfg(test)]
mod tests {
    use super::*;
    use pipa_core::profil::{ProfilMasukan, RpamMasukan};
    use sqlx::PgPool;

    async fn unit_contoh(pool: &PgPool) -> i64 {
        sqlx::query(
            "INSERT INTO ref_desa (id, nama, kecamatan) VALUES (1, 'Desa Contoh', 'Kecamatan Contoh') \
             ON CONFLICT (id) DO NOTHING",
        )
        .execute(pool)
        .await
        .unwrap();
        sqlx::query_scalar(
            "INSERT INTO networks (nama, unit_spam_id, desa_id) VALUES ('Unit Contoh', 1, 1) RETURNING id",
        )
        .fetch_one(pool)
        .await
        .unwrap()
    }

    #[ignore = "butuh database PostgreSQL"]
    #[sqlx::test(migrator = "crate::MIGRATOR")]
    async fn profil_dokumen_alokasi_sdm_dan_kelengkapan(pool: PgPool) {
        let unit = unit_contoh(&pool).await;
        let store = Store::from_pool(pool.clone());

        // Prefill dari desa unit; profil belum ada dan kelengkapan 0.
        let awal = store
            .profil_unit(unit, "2026-12", 2026)
            .await
            .unwrap()
            .unwrap();
        assert!(awal.profil.is_none());
        assert_eq!(awal.prefill.desa_nama.as_deref(), Some("Desa Contoh"));
        assert_eq!(awal.kelengkapan.persen, 0);

        let isian = ProfilMasukan {
            jenis_pengelola: Some("kelompok_masyarakat".into()),
            nama_pengelola: Some("Kelompok Contoh".into()),
            kondisi_kinerja: Some("sehat".into()),
            alamat: Some("Jalan Contoh".into()),
            kabupaten: Some("Cianjur".into()),
            desa_id: Some(1),
            nama_penanggung_jawab: Some("Nama Contoh".into()),
            email: Some("contoh@example.invalid".into()),
            no_handphone: Some("081200000000".into()),
            pemilik_aset: Some("Pemerintah Desa Contoh".into()),
            tarif_laporan_rp_per_m3: Some(0),
            kebutuhan_biaya_op_tahunan_rp: Some(12_000_000),
        }
        .validasi()
        .unwrap();
        let profil = store.profil_simpan(unit, &isian, "uji").await.unwrap();
        // Tarif laporan 0 tersimpan NULL (belum diisi), bukan Rp0.
        assert_eq!(profil.tarif_laporan_rp_per_m3, None);
        assert_eq!(profil.desa_nama.as_deref(), Some("Desa Contoh"));
        assert_eq!(profil.kecamatan.as_deref(), Some("Kecamatan Contoh"));

        // RPAM tidak menimpa Edit Profil, dan sebaliknya.
        let rpam = RpamMasukan {
            pendamping_penyusunan_rpam: Some("dinas".into()),
            tahun_pengesahan_rpam: Some(2024),
            ..Default::default()
        }
        .validasi()
        .unwrap();
        let profil = store.profil_rpam_simpan(unit, &rpam, "uji").await.unwrap();
        assert_eq!(profil.nama_pengelola.as_deref(), Some("Kelompok Contoh"));
        assert_eq!(profil.tahun_pengesahan_rpam, Some(2024));

        // Dokumen khusus: unggah, ganti berkas (lama diganti tercatat), lalu
        // dinyatakan tidak ada (hapus lunak tercatat).
        let berkas = BerkasBaru {
            berkas: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.pdf".into(),
            nama_asli: Some("renbis-contoh.pdf".into()),
            mime: "application/pdf".into(),
            ukuran_bytes: 123,
        };
        let renbis = pipa_core::profil::validasi_dokumen_khusus(
            "renbis",
            &pipa_core::profil::DokumenKhususMasukan {
                ada: true,
                legalitas: Some("SK Contoh".into()),
                periode_awal: Some(2024),
                periode_akhir: Some(2028),
                tanggal_dokumen: Some("2024-02-01".into()),
            },
            true,
        )
        .unwrap();
        store
            .dokumen_khusus_unggah(unit, &renbis, &berkas, "uji")
            .await
            .unwrap();
        let berkas_baru = BerkasBaru {
            berkas: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.pdf".into(),
            ..berkas.clone()
        };
        store
            .dokumen_khusus_unggah(unit, &renbis, &berkas_baru, "uji")
            .await
            .unwrap();
        let diganti: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM dokumen_khusus_kpspam WHERE network_id = $1 AND status = 'diganti' AND hapus_alasan IS NOT NULL",
        )
        .bind(unit)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(diganti, 1);

        // Alokasi OP + realisasi kas keluar tahun berjalan.
        for (sumber, pagu) in [("apbdes", 5_000_000), ("iuran", 3_000_000)] {
            store
                .alokasi_op_tambah(
                    unit,
                    &AlokasiOpIsian {
                        tahun_anggaran: 2026,
                        sumber_dana: sumber.into(),
                        pagu_rp: pagu,
                        catatan: None,
                    },
                    "uji",
                )
                .await
                .unwrap();
        }
        sqlx::query(
            "INSERT INTO keuangan_kas (network_id, tanggal, jenis, kategori, jumlah_rp, keterangan, dibuat_oleh) \
             VALUES ($1, '2026-03-01', 'keluar', 'listrik_pompa', 6500000, 'Listrik contoh', 'uji'), \
                    ($1, '2026-03-02', 'keluar', 'administrasi', 999, 'Void contoh', 'uji')",
        )
        .bind(unit)
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "UPDATE keuangan_kas SET void_alasan = 'salah catat', divoid_oleh = 'uji', divoid_pada = now() \
             WHERE keterangan = 'Void contoh'",
        )
        .execute(&pool)
        .await
        .unwrap();

        // SDM: ketua, bawahan, siklus ditolak, hapus ketua ber-bawahan ditolak.
        let ketua = store
            .sdm_tambah(
                unit,
                &SdmIsian {
                    jabatan: "Ketua".into(),
                    nama_lengkap: None,
                    atasan_id: None,
                    urutan: 1,
                },
                "uji",
            )
            .await
            .unwrap();
        let teknisi = store
            .sdm_tambah(
                unit,
                &SdmIsian {
                    jabatan: "Teknisi".into(),
                    nama_lengkap: None,
                    atasan_id: Some(ketua.id),
                    urutan: 1,
                },
                "uji",
            )
            .await
            .unwrap();
        assert_eq!(teknisi.tingkat, 1);
        assert!(store
            .sdm_ubah(
                unit,
                ketua.id,
                &SdmIsian {
                    jabatan: "Ketua".into(),
                    nama_lengkap: None,
                    atasan_id: Some(teknisi.id),
                    urutan: 1
                },
                "uji",
            )
            .await
            .is_err());
        assert!(store.sdm_hapus(ketua.id, "contoh", "uji").await.is_err());

        let data = store
            .profil_unit(unit, "2026-12", 2026)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(data.perbandingan_op.total_pagu_rp, 8_000_000);
        assert_eq!(data.perbandingan_op.realisasi_kas_keluar_rp, 6_500_000);
        assert_eq!(
            data.perbandingan_op.selisih_kebutuhan_pagu_rp,
            Some(4_000_000)
        );
        // Terpenuhi: profil inti, Renbis, RPAM, alokasi, SDM = 5 dari 8.
        assert_eq!(data.kelengkapan.terpenuhi, 5);
        assert_eq!(data.kelengkapan.persen, 62);
        let ringkas = store.profil_kelengkapan(unit, 2026).await.unwrap().unwrap();
        assert_eq!(ringkas.persen, 62);
        assert!(store
            .profil_unit(999_999, "2026-12", 2026)
            .await
            .unwrap()
            .is_none());
    }
}
