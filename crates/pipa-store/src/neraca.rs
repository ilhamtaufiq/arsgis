//! Neraca air, potensi SR, dan dasbor target (penyesuaian KAK tahap 4).
//!
//! Aturan murni ada di `pipa_core::neraca`. Modul ini membaca data
//! tahap 1-2 apa adanya (sumber air, kinerja triwulan terakhir, status
//! verifikasi), memetakan desa sistem ke daftar 179 desa sasaran
//! Lampiran 1 KAK (migrasi 0037), dan menyimpan konfigurasi admin:
//! asumsi neraca dan target capaian. Neraca dan rekap tidak disimpan.
//!
//! Pemetaan wilayah sasaran jujur, tidak menebak:
//! - kode Kemendagri desa sistem (tahap 1) terisi: sasaran bila kode
//!   ada di daftar, bukan sasaran bila tidak ada;
//! - kode kosong: sasaran hanya bila nama kecamatan dan desa cocok
//!   persis (ternormalisasi) dengan satu baris daftar;
//! - selain itu belum terpetakan: tidak dihitung sasaran dan tidak
//!   dianggap luar sasaran.
//!
//! Pemanggil (pipa-api) wajib memeriksa izin dan scope unit sebelum
//! memanggil; modul ini tidak tahu peran. Seluruhnya agregat per
//! sistem/desa/kecamatan, tanpa data pelanggan perorangan.

use pipa_core::neraca::{
    hitung_neraca, AsumsiNeraca, BarisSistem, HasilNeraca, MasukanNeraca, TargetIsian,
    WilayahSasaran,
};
use pipa_core::simamad::{dasar_keberfungsian, status_keberfungsian, StatusKeberfungsian};
use pipa_core::verifikasi::masuk_agregat_resmi;
use serde::Serialize;
use sqlx::Row;

use crate::{Store, StoreError};

fn aturan<T>(pesan: impl Into<String>) -> Result<T, StoreError> {
    Err(StoreError::Aturan(pesan.into()))
}

/// Satu sistem beserta neracanya, siap tampil di dasbor internal.
#[derive(Debug, Clone, Serialize)]
pub struct SistemNeracaRow {
    pub network_id: i64,
    pub nama_sistem: String,
    pub desa_id: Option<i64>,
    pub desa: Option<String>,
    pub kecamatan: Option<String>,
    pub kode_kemendagri_desa: Option<String>,
    /// sasaran | bukan_sasaran | belum_terpetakan
    pub wilayah_sasaran: String,
    /// Cianjur Utara | Cianjur Tengah, bila terpetakan sasaran.
    pub wilayah: Option<String>,
    /// kode_kemendagri | nama_kecamatan_desa | belum_terpetakan
    pub cara_pemetaan: String,
    pub status_verifikasi: String,
    pub masuk_agregat_resmi: bool,
    /// Periode kinerja terakhir yang dipakai neraca.
    pub kinerja_tahun: Option<i64>,
    pub kinerja_triwulan: Option<i64>,
    pub sr_terpasang: Option<i64>,
    pub sr_mengalir: Option<i64>,
    pub jiwa_sr: Option<i64>,
    pub jiwa_non_sr: Option<i64>,
    pub jiwa_terlayani_tercatat: Option<i64>,
    pub status_keberfungsian: String,
    pub jumlah_sumber: i64,
    pub sumber_berdebit_kemarau: i64,
    pub neraca: HasilNeraca,
}

impl SistemNeracaRow {
    /// Bentuk baris untuk rekap pipa-core.
    pub fn baris_sistem(&self) -> BarisSistem {
        BarisSistem {
            network_id: self.network_id,
            nama_sistem: self.nama_sistem.clone(),
            desa: self.desa.clone(),
            kecamatan: self.kecamatan.clone(),
            wilayah_sasaran: match self.wilayah_sasaran.as_str() {
                "sasaran" => WilayahSasaran::Sasaran,
                "bukan_sasaran" => WilayahSasaran::BukanSasaran,
                _ => WilayahSasaran::BelumTerpetakan,
            },
            status_verifikasi: self.status_verifikasi.clone(),
            sr_terpasang: self.sr_terpasang,
            sr_mengalir: self.sr_mengalir,
            jiwa_terlayani: self.jiwa_terlayani_tercatat,
            status_keberfungsian: match self.status_keberfungsian.as_str() {
                "tidak_berfungsi" => StatusKeberfungsian::TidakBerfungsi,
                "berfungsi_sebagian" => StatusKeberfungsian::BerfungsiSebagian,
                "berfungsi_baik" => StatusKeberfungsian::BerfungsiBaik,
                _ => StatusKeberfungsian::BelumDinilai,
            },
            neraca: self.neraca.clone(),
        }
    }
}

/// Ringkasan data SPM hasil sinkron APIAMIS (ref_desa, baca saja),
/// ditampilkan berdampingan dan tidak dicampur ke agregat resmi
/// terverifikasi tahap 2.
#[derive(Debug, Clone, Serialize)]
pub struct SpmSinkronKecamatan {
    pub kecamatan: String,
    pub jumlah_desa: i64,
    pub sr: i64,
    pub jiwa: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct SpmSinkronRingkas {
    pub jumlah_desa: i64,
    pub sr: i64,
    pub jiwa: i64,
    pub per_kecamatan: Vec<SpmSinkronKecamatan>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PengaturanNeracaRow {
    pub asumsi: AsumsiNeraca,
    /// True bila admin pernah menyimpan asumsi; false berarti bawaan.
    pub tersimpan: bool,
    pub diperbarui_oleh: Option<String>,
    pub diperbarui_pada: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct TargetRow {
    pub id: i64,
    pub sumber: String,
    pub tahun: i64,
    pub cakupan_wilayah: String,
    pub kecamatan: Option<String>,
    pub kode_kemendagri_desa: Option<String>,
    /// Nama desa sasaran dari daftar KAK bila kode cocok, untuk tampilan.
    pub desa_sasaran: Option<String>,
    pub target_persen: Option<f64>,
    pub target_jiwa: Option<i64>,
    pub target_sr: Option<i64>,
    pub keterangan: Option<String>,
    pub diperbarui_oleh: String,
    pub diperbarui_pada: String,
}

impl TargetRow {
    pub fn isian(&self) -> TargetIsian {
        TargetIsian {
            sumber: self.sumber.clone(),
            tahun: self.tahun,
            cakupan_wilayah: self.cakupan_wilayah.clone(),
            kecamatan: self.kecamatan.clone(),
            kode_kemendagri_desa: self.kode_kemendagri_desa.clone(),
            target_persen: self.target_persen,
            target_jiwa: self.target_jiwa,
            target_sr: self.target_sr,
            keterangan: self.keterangan.clone(),
        }
    }
}

const TARGET_COLS: &str = "t.id, t.sumber, t.tahun::bigint AS tahun, t.cakupan_wilayah, \
    t.kecamatan, t.kode_kemendagri_desa, sd.desa AS desa_sasaran, \
    t.target_persen, t.target_jiwa, t.target_sr, t.keterangan, t.diperbarui_oleh, \
    to_char(t.diperbarui_pada, 'YYYY-MM-DD HH24:MI') AS diperbarui_pada";

fn target_row(r: &sqlx::postgres::PgRow) -> TargetRow {
    TargetRow {
        id: r.get("id"),
        sumber: r.get("sumber"),
        tahun: r.get("tahun"),
        cakupan_wilayah: r.get("cakupan_wilayah"),
        kecamatan: r.get("kecamatan"),
        kode_kemendagri_desa: r.get("kode_kemendagri_desa"),
        desa_sasaran: r.get("desa_sasaran"),
        target_persen: r.get("target_persen"),
        target_jiwa: r.get("target_jiwa"),
        target_sr: r.get("target_sr"),
        keterangan: r.get("keterangan"),
        diperbarui_oleh: r.get("diperbarui_oleh"),
        diperbarui_pada: r.get("diperbarui_pada"),
    }
}

impl Store {
    /// Seluruh sistem dalam scope beserta neracanya pada asumsi yang
    /// diberikan. `scope` None berarti semua unit; Some berarti hanya
    /// unit tugas akun kpspam (bisa kosong).
    pub async fn neraca_sistem_daftar(
        &self,
        scope: Option<&[i64]>,
        asumsi: &AsumsiNeraca,
    ) -> Result<Vec<SistemNeracaRow>, StoreError> {
        let rows = sqlx::query(
            "SELECT n.id AS network_id, n.nama AS nama_sistem, n.desa_id, \
                    d.nama AS desa, d.kecamatan, s.kode_kemendagri_desa, \
                    COALESCE(v.status, 'draf') AS status_verifikasi, \
                    k.tahun::bigint AS kinerja_tahun, \
                    k.triwulan::bigint AS kinerja_triwulan, \
                    k.sr_terpasang, k.sr_mengalir, k.hu_terpasang, k.hu_mengalir, \
                    k.ku_terpasang, k.ku_mengalir, k.jiwa_sr, k.jiwa_non_sr, \
                    COALESCE(src.jumlah, 0) AS jumlah_sumber, \
                    COALESCE(src.berdebit, 0) AS sumber_berdebit_kemarau, \
                    src.debit_total, \
                    sk.wilayah AS wilayah_dari_kode, \
                    sn.wilayah AS wilayah_dari_nama \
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
                 SELECT COUNT(*)::bigint AS jumlah, \
                        COUNT(debit_kemarau_lps)::bigint AS berdebit, \
                        SUM(debit_kemarau_lps) AS debit_total \
                 FROM simamad_sumber_air \
                 WHERE network_id = n.id AND dihapus_pada IS NULL \
             ) src ON true \
             LEFT JOIN sasaran_desa_kak sk \
                 ON sk.kode_kemendagri = s.kode_kemendagri_desa \
             LEFT JOIN LATERAL ( \
                 SELECT wilayah FROM sasaran_desa_kak \
                 WHERE s.kode_kemendagri_desa IS NULL \
                   AND d.kecamatan IS NOT NULL AND d.nama IS NOT NULL \
                   AND norm_wilayah(kecamatan) = norm_wilayah(d.kecamatan) \
                   AND norm_wilayah(desa) = norm_wilayah(d.nama) \
                 ORDER BY kode_kemendagri LIMIT 1 \
             ) sn ON true \
             WHERE ($1::bigint[] IS NULL OR n.id = ANY($1)) \
             ORDER BY d.kecamatan NULLS LAST, d.nama NULLS LAST, n.nama, n.id",
        )
        .bind(scope.map(|ids| ids.to_vec()))
        .fetch_all(&self.pool)
        .await?;

        Ok(rows
            .iter()
            .map(|r| {
                let kode: Option<String> = r.get("kode_kemendagri_desa");
                let wilayah_dari_kode: Option<String> = r.get("wilayah_dari_kode");
                let wilayah_dari_nama: Option<String> = r.get("wilayah_dari_nama");
                let (wilayah_sasaran, wilayah, cara_pemetaan) = if kode.is_some() {
                    match wilayah_dari_kode {
                        Some(w) => ("sasaran", Some(w), "kode_kemendagri"),
                        None => ("bukan_sasaran", None, "kode_kemendagri"),
                    }
                } else {
                    match wilayah_dari_nama {
                        Some(w) => ("sasaran", Some(w), "nama_kecamatan_desa"),
                        None => ("belum_terpetakan", None, "belum_terpetakan"),
                    }
                };

                let sr_terpasang: Option<i64> = r.get("sr_terpasang");
                let sr_mengalir: Option<i64> = r.get("sr_mengalir");
                let jiwa_sr: Option<i64> = r.get("jiwa_sr");
                let jiwa_non_sr: Option<i64> = r.get("jiwa_non_sr");
                let dasar = dasar_keberfungsian(
                    sr_terpasang,
                    sr_mengalir,
                    r.get("hu_terpasang"),
                    r.get("hu_mengalir"),
                    r.get("ku_terpasang"),
                    r.get("ku_mengalir"),
                );
                let keberfungsian = match dasar {
                    Some((mengalir, terpasang, _)) => status_keberfungsian(mengalir, terpasang),
                    None => StatusKeberfungsian::BelumDinilai,
                };
                let jumlah_sumber: i64 = r.get("jumlah_sumber");
                let sumber_berdebit: i64 = r.get("sumber_berdebit_kemarau");
                let neraca = hitung_neraca(
                    &MasukanNeraca {
                        jumlah_sumber,
                        sumber_berdebit_kemarau: sumber_berdebit,
                        debit_kemarau_total_lps: r.get("debit_total"),
                        sr_terpasang,
                        sr_mengalir,
                        jiwa_sr,
                        jiwa_non_sr,
                        status_keberfungsian: keberfungsian,
                    },
                    asumsi,
                );
                let status_verifikasi: String = r.get("status_verifikasi");
                SistemNeracaRow {
                    network_id: r.get("network_id"),
                    nama_sistem: r.get("nama_sistem"),
                    desa_id: r.get("desa_id"),
                    desa: r.get("desa"),
                    kecamatan: r.get("kecamatan"),
                    kode_kemendagri_desa: kode,
                    wilayah_sasaran: wilayah_sasaran.to_string(),
                    wilayah,
                    cara_pemetaan: cara_pemetaan.to_string(),
                    masuk_agregat_resmi: masuk_agregat_resmi(&status_verifikasi),
                    status_verifikasi,
                    kinerja_tahun: r.get("kinerja_tahun"),
                    kinerja_triwulan: r.get("kinerja_triwulan"),
                    sr_terpasang,
                    sr_mengalir,
                    jiwa_sr,
                    jiwa_non_sr,
                    jiwa_terlayani_tercatat: match (jiwa_sr, jiwa_non_sr) {
                        (None, None) => None,
                        (sr, non) => Some(sr.unwrap_or(0) + non.unwrap_or(0)),
                    },
                    status_keberfungsian: keberfungsian.as_str().to_string(),
                    jumlah_sumber,
                    sumber_berdebit_kemarau: sumber_berdebit,
                    neraca,
                }
            })
            .collect())
    }

    /// Ringkasan SPM sinkron per kecamatan. `desa_scope` Some membatasi
    /// ke desa unit tugas akun kpspam.
    pub async fn neraca_spm_sinkron(
        &self,
        desa_scope: Option<&[i64]>,
    ) -> Result<SpmSinkronRingkas, StoreError> {
        let rows = sqlx::query(
            "SELECT kecamatan, COUNT(*)::bigint AS jumlah_desa, \
                    COALESCE(SUM(sr), 0)::bigint AS sr, \
                    COALESCE(SUM(jiwa), 0)::bigint AS jiwa \
             FROM ref_desa \
             WHERE aktif AND ($1::bigint[] IS NULL OR id = ANY($1)) \
             GROUP BY kecamatan ORDER BY kecamatan",
        )
        .bind(desa_scope.map(|ids| ids.to_vec()))
        .fetch_all(&self.pool)
        .await?;
        let per_kecamatan: Vec<SpmSinkronKecamatan> = rows
            .iter()
            .map(|r| SpmSinkronKecamatan {
                kecamatan: r.get("kecamatan"),
                jumlah_desa: r.get("jumlah_desa"),
                sr: r.get("sr"),
                jiwa: r.get("jiwa"),
            })
            .collect();
        Ok(SpmSinkronRingkas {
            jumlah_desa: per_kecamatan.iter().map(|k| k.jumlah_desa).sum(),
            sr: per_kecamatan.iter().map(|k| k.sr).sum(),
            jiwa: per_kecamatan.iter().map(|k| k.jiwa).sum(),
            per_kecamatan,
        })
    }

    /// Jumlah desa sasaran pada daftar acuan KAK (179) dan sebarannya,
    /// untuk keterangan dasbor.
    pub async fn neraca_sasaran_jumlah(&self) -> Result<(i64, i64, i64), StoreError> {
        let row = sqlx::query(
            "SELECT COUNT(*)::bigint AS total, \
                    COUNT(*) FILTER (WHERE wilayah = 'Cianjur Utara')::bigint AS utara, \
                    COUNT(*) FILTER (WHERE wilayah = 'Cianjur Tengah')::bigint AS tengah \
             FROM sasaran_desa_kak",
        )
        .fetch_one(&self.pool)
        .await?;
        Ok((row.get("total"), row.get("utara"), row.get("tengah")))
    }

    pub async fn neraca_pengaturan(&self) -> Result<PengaturanNeracaRow, StoreError> {
        let row = sqlx::query(
            "SELECT standar_liter_per_orang_hari, kehilangan_persen, jiwa_per_sr, \
                    diperbarui_oleh, \
                    to_char(diperbarui_pada, 'YYYY-MM-DD HH24:MI') AS diperbarui_pada \
             FROM neraca_pengaturan WHERE id = 1",
        )
        .fetch_optional(&self.pool)
        .await?;
        Ok(match row {
            Some(r) => PengaturanNeracaRow {
                asumsi: AsumsiNeraca {
                    standar_liter_per_orang_hari: r.get("standar_liter_per_orang_hari"),
                    kehilangan_persen: r.get("kehilangan_persen"),
                    jiwa_per_sr: r.get("jiwa_per_sr"),
                },
                tersimpan: true,
                diperbarui_oleh: r.get("diperbarui_oleh"),
                diperbarui_pada: r.get("diperbarui_pada"),
            },
            None => PengaturanNeracaRow {
                asumsi: AsumsiNeraca::default(),
                tersimpan: false,
                diperbarui_oleh: None,
                diperbarui_pada: None,
            },
        })
    }

    pub async fn neraca_pengaturan_simpan(
        &self,
        asumsi: &AsumsiNeraca,
        oleh: &str,
    ) -> Result<PengaturanNeracaRow, StoreError> {
        sqlx::query(
            "INSERT INTO neraca_pengaturan \
                 (id, standar_liter_per_orang_hari, kehilangan_persen, jiwa_per_sr, \
                  diperbarui_oleh) \
             VALUES (1, $1, $2, $3, $4) \
             ON CONFLICT (id) DO UPDATE SET \
                 standar_liter_per_orang_hari = EXCLUDED.standar_liter_per_orang_hari, \
                 kehilangan_persen = EXCLUDED.kehilangan_persen, \
                 jiwa_per_sr = EXCLUDED.jiwa_per_sr, \
                 diperbarui_oleh = EXCLUDED.diperbarui_oleh, \
                 diperbarui_pada = now()",
        )
        .bind(asumsi.standar_liter_per_orang_hari)
        .bind(asumsi.kehilangan_persen)
        .bind(asumsi.jiwa_per_sr)
        .bind(oleh)
        .execute(&self.pool)
        .await?;
        self.neraca_pengaturan().await
    }

    pub async fn neraca_target_daftar(&self) -> Result<Vec<TargetRow>, StoreError> {
        let rows = sqlx::query(&format!(
            "SELECT {TARGET_COLS} FROM target_capaian t \
             LEFT JOIN sasaran_desa_kak sd \
                 ON sd.kode_kemendagri = t.kode_kemendagri_desa \
             WHERE t.dihapus_pada IS NULL \
             ORDER BY t.sumber, t.tahun, t.cakupan_wilayah, t.kecamatan NULLS FIRST, t.id"
        ))
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.iter().map(target_row).collect())
    }

    async fn neraca_target_ambil(&self, id: i64) -> Result<Option<TargetRow>, StoreError> {
        let row = sqlx::query(&format!(
            "SELECT {TARGET_COLS} FROM target_capaian t \
             LEFT JOIN sasaran_desa_kak sd \
                 ON sd.kode_kemendagri = t.kode_kemendagri_desa \
             WHERE t.id = $1 AND t.dihapus_pada IS NULL"
        ))
        .bind(id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.as_ref().map(target_row))
    }

    pub async fn neraca_target_tambah(
        &self,
        isian: &TargetIsian,
        oleh: &str,
    ) -> Result<TargetRow, StoreError> {
        let id: i64 = sqlx::query_scalar(
            "INSERT INTO target_capaian \
                 (sumber, tahun, cakupan_wilayah, kecamatan, kode_kemendagri_desa, \
                  target_persen, target_jiwa, target_sr, keterangan, \
                  dibuat_oleh, diperbarui_oleh) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10) RETURNING id",
        )
        .bind(&isian.sumber)
        .bind(isian.tahun as i32)
        .bind(&isian.cakupan_wilayah)
        .bind(&isian.kecamatan)
        .bind(&isian.kode_kemendagri_desa)
        .bind(isian.target_persen)
        .bind(isian.target_jiwa)
        .bind(isian.target_sr)
        .bind(&isian.keterangan)
        .bind(oleh)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| match e {
            sqlx::Error::Database(db) if db.is_unique_violation() => StoreError::Aturan(
                "target dengan sumber, tahun, dan cakupan wilayah yang sama sudah ada; \
                 ubah target itu, jangan buat ganda"
                    .into(),
            ),
            lain => StoreError::from(lain),
        })?;
        self.neraca_target_ambil(id)
            .await?
            .ok_or_else(|| StoreError::Data("target baru tidak terbaca".into()))
    }

    pub async fn neraca_target_ubah(
        &self,
        id: i64,
        isian: &TargetIsian,
        oleh: &str,
    ) -> Result<Option<TargetRow>, StoreError> {
        let hasil = sqlx::query(
            "UPDATE target_capaian SET sumber = $2, tahun = $3, cakupan_wilayah = $4, \
                 kecamatan = $5, kode_kemendagri_desa = $6, target_persen = $7, \
                 target_jiwa = $8, target_sr = $9, keterangan = $10, \
                 diperbarui_oleh = $11, diperbarui_pada = now() \
             WHERE id = $1 AND dihapus_pada IS NULL",
        )
        .bind(id)
        .bind(&isian.sumber)
        .bind(isian.tahun as i32)
        .bind(&isian.cakupan_wilayah)
        .bind(&isian.kecamatan)
        .bind(&isian.kode_kemendagri_desa)
        .bind(isian.target_persen)
        .bind(isian.target_jiwa)
        .bind(isian.target_sr)
        .bind(&isian.keterangan)
        .bind(oleh)
        .execute(&self.pool)
        .await
        .map_err(|e| match e {
            sqlx::Error::Database(db) if db.is_unique_violation() => StoreError::Aturan(
                "target dengan sumber, tahun, dan cakupan wilayah yang sama sudah ada".into(),
            ),
            lain => StoreError::from(lain),
        })?;
        if hasil.rows_affected() == 0 {
            return Ok(None);
        }
        self.neraca_target_ambil(id).await
    }

    /// Hapus lunak target beralasan; target terhapus tidak lagi dipakai
    /// rekonsiliasi tetapi riwayatnya tetap ada.
    pub async fn neraca_target_hapus(
        &self,
        id: i64,
        alasan: &str,
        oleh: &str,
    ) -> Result<bool, StoreError> {
        if alasan.trim().is_empty() {
            return aturan("alasan menghapus target wajib diisi");
        }
        let hasil = sqlx::query(
            "UPDATE target_capaian SET hapus_alasan = $2, dihapus_oleh = $3, \
                 dihapus_pada = now() \
             WHERE id = $1 AND dihapus_pada IS NULL",
        )
        .bind(id)
        .bind(alasan.trim())
        .bind(oleh)
        .execute(&self.pool)
        .await?;
        Ok(hasil.rows_affected() > 0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use pipa_core::neraca::{StatusNeraca, TargetMasukan};
    use sqlx::PgPool;

    #[ignore = "butuh database PostgreSQL"]
    #[sqlx::test(migrator = "crate::MIGRATOR")]
    async fn neraca_pemetaan_sasaran_target_dan_pengaturan(pool: PgPool) {
        let store = Store::from_pool(pool.clone());

        // Seed Lampiran 1 KAK: 179 desa, 103 Utara, 76 Tengah.
        assert_eq!(store.neraca_sasaran_jumlah().await.unwrap(), (179, 103, 76));

        // Desa sasaran menurut nama (Babakansari, Sukaluyu ada di
        // Lampiran 1), desa tanpa padanan, dan sistem berkode
        // Kemendagri di luar daftar.
        for (id, nama, kecamatan) in [
            (1, "Babakansari", "Sukaluyu"),
            (2, "Desa Contoh Selatan", "Cidaun"),
            (3, "Desa Contoh Lain", "Cidaun"),
        ] {
            sqlx::query("INSERT INTO ref_desa (id, nama, kecamatan) VALUES ($1, $2, $3)")
                .bind(id)
                .bind(nama)
                .bind(kecamatan)
                .execute(&pool)
                .await
                .unwrap();
        }
        let mut unit = Vec::new();
        for desa_id in [1i64, 2, 3] {
            let id: i64 = sqlx::query_scalar(
                "INSERT INTO networks (nama, desa_id) VALUES ($1, $2) RETURNING id",
            )
            .bind(format!("Unit {desa_id}"))
            .bind(desa_id)
            .fetch_one(&pool)
            .await
            .unwrap();
            unit.push(id);
        }
        // Unit 3 berkode Kemendagri yang tidak ada di daftar sasaran.
        sqlx::query(
            "INSERT INTO simamad_sistem (network_id, kode_kemendagri_desa, dibuat_oleh, diperbarui_oleh) \
             VALUES ($1, '32.03.32.2001', 'uji', 'uji')",
        )
        .bind(unit[2])
        .execute(&pool)
        .await
        .unwrap();
        // Unit 1: kinerja dan sumber lengkap, terverifikasi.
        sqlx::query(
            "INSERT INTO simamad_kinerja_triwulan \
                 (network_id, tahun, triwulan, sr_terpasang, sr_mengalir, jiwa_sr, \
                  dibuat_oleh, diperbarui_oleh) \
             VALUES ($1, 2026, 4, 600, 500, 2000, 'uji', 'uji')",
        )
        .bind(unit[0])
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO simamad_sumber_air \
                 (network_id, nama_sumber, debit_kemarau_lps, metode_pengukuran, \
                  tanggal_pengukuran, dibuat_oleh, diperbarui_oleh) \
             VALUES ($1, 'Mata Air Contoh', 5, 'ember ukur', '2026-09-01', 'uji', 'uji')",
        )
        .bind(unit[0])
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO verifikasi_data (network_id, status, tahap, diperbarui_oleh) \
             VALUES ($1, 'terverifikasi', 'selesai', 'uji')",
        )
        .bind(unit[0])
        .execute(&pool)
        .await
        .unwrap();

        let daftar = store
            .neraca_sistem_daftar(None, &AsumsiNeraca::default())
            .await
            .unwrap();
        assert_eq!(daftar.len(), 3);
        let cari = |id: i64| daftar.iter().find(|b| b.network_id == id).unwrap();
        let satu = cari(unit[0]);
        assert_eq!(satu.wilayah_sasaran, "sasaran");
        assert_eq!(satu.wilayah.as_deref(), Some("Cianjur Utara"));
        assert_eq!(satu.cara_pemetaan, "nama_kecamatan_desa");
        assert!(satu.masuk_agregat_resmi);
        assert_eq!(satu.neraca.status, StatusNeraca::Cukup);
        assert_eq!(satu.neraca.potensi_tambah_sr, Some(940));

        let dua = cari(unit[1]);
        assert_eq!(dua.wilayah_sasaran, "belum_terpetakan");
        assert!(!dua.masuk_agregat_resmi);
        assert_eq!(dua.neraca.status, StatusNeraca::BelumCukupData);

        let tiga = cari(unit[2]);
        assert_eq!(tiga.wilayah_sasaran, "bukan_sasaran");
        assert_eq!(tiga.cara_pemetaan, "kode_kemendagri");

        // Scope kpspam: hanya unit tugas.
        let terbatas = store
            .neraca_sistem_daftar(Some(&[unit[0]]), &AsumsiNeraca::default())
            .await
            .unwrap();
        assert_eq!(terbatas.len(), 1);

        // Pengaturan: bawaan lalu tersimpan.
        let awal = store.neraca_pengaturan().await.unwrap();
        assert!(!awal.tersimpan);
        assert_eq!(awal.asumsi, AsumsiNeraca::default());
        let asumsi = AsumsiNeraca {
            standar_liter_per_orang_hari: 90.0,
            kehilangan_persen: 10.0,
            jiwa_per_sr: 5.0,
        };
        let tersimpan = store
            .neraca_pengaturan_simpan(&asumsi, "admin-uji")
            .await
            .unwrap();
        assert!(tersimpan.tersimpan);
        assert_eq!(tersimpan.asumsi, asumsi);

        // Target: tambah, ganda ditolak, hapus lunak.
        let isian = TargetMasukan {
            sumber: Some("jakstrada".into()),
            tahun: Some(2027),
            cakupan_wilayah: Some("sasaran".into()),
            target_jiwa: Some(2500),
            ..Default::default()
        }
        .validasi()
        .unwrap();
        let target = store
            .neraca_target_tambah(&isian, "admin-uji")
            .await
            .unwrap();
        assert!(store
            .neraca_target_tambah(&isian, "admin-uji")
            .await
            .is_err());
        assert_eq!(store.neraca_target_daftar().await.unwrap().len(), 1);
        assert!(store
            .neraca_target_hapus(target.id, "target diganti dokumen baru", "admin-uji")
            .await
            .unwrap());
        assert_eq!(store.neraca_target_daftar().await.unwrap().len(), 0);
    }
}
