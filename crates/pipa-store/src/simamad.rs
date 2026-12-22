//! Model data SIMAMAD dan kinerja periodik per sistem/unit SPAM
//! (penyesuaian KAK tahap 1).
//!
//! Aturan murni ada di `pipa_core::simamad`. Pemanggil (pipa-api) wajib
//! memeriksa izin dan scope unit sebelum memanggil fungsi di sini; modul
//! ini tidak tahu peran. Setiap perubahan menulis snapshot sebelum/sesudah
//! ke `simamad_riwayat` dalam transaksi yang sama. Kualitas air dan sumber
//! air dihapus lunak beralasan, tidak pernah dihapus permanen.
//!
//! Turunan triwulan dari keuangan transaksional existing dihitung saat
//! dibaca dari `keuangan_kas` dan `keuangan_pembayaran` (baris void tidak
//! dihitung) dan tidak pernah ditulis ke tabel kinerja, supaya agregat
//! manual historis dan data transaksional tidak dobel catat.

use pipa_core::simamad::{
    dasar_keberfungsian, persen_keberfungsian, status_keberfungsian, KinerjaIsian,
    KualitasAirIsian, SistemIsian, StatusKeberfungsian, SumberAirIsian,
};
use serde::Serialize;
use sqlx::Row;

use crate::{Store, StoreError};

fn aturan<T>(pesan: impl Into<String>) -> Result<T, StoreError> {
    Err(StoreError::Aturan(pesan.into()))
}
fn konflik<T>(pesan: impl Into<String>) -> Result<T, StoreError> {
    Err(StoreError::Konflik(pesan.into()))
}

/// Keterangan unit dari data existing, untuk prefill tampilan. Hanya dibaca.
#[derive(Debug, Clone, Serialize)]
pub struct UnitSimamad {
    pub network_id: i64,
    pub nama_unit: String,
    pub unit_spam_id: Option<i64>,
    pub desa_id: Option<i64>,
    pub desa_nama: Option<String>,
    pub kecamatan: Option<String>,
    /// Kode BPS desa existing, ditampilkan berdampingan kode Kemendagri.
    pub kode_bps: Option<String>,
    /// Penanda SIMSPAM hasil sinkron APIAMIS, bila unit terhubung.
    pub is_simspam: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
pub struct SistemRow {
    pub network_id: i64,
    pub kode_simspam: Option<String>,
    pub kode_kemendagri_desa: Option<String>,
    pub bentuk_pengelola: Option<String>,
    pub dasar_pembentukan: Option<String>,
    pub tahun_pembentukan: Option<i64>,
    pub status_keaktifan: Option<String>,
    pub catatan: Option<String>,
    pub diperbarui_oleh: String,
    pub diperbarui_pada: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct KinerjaRow {
    pub id: i64,
    pub network_id: i64,
    pub tahun: i64,
    pub triwulan: i64,
    pub sr_terpasang: Option<i64>,
    pub sr_mengalir: Option<i64>,
    pub hu_terpasang: Option<i64>,
    pub hu_mengalir: Option<i64>,
    pub ku_terpasang: Option<i64>,
    pub ku_mengalir: Option<i64>,
    pub kk_sr: Option<i64>,
    pub jiwa_sr: Option<i64>,
    pub kk_non_sr: Option<i64>,
    pub jiwa_non_sr: Option<i64>,
    pub kontinuitas_jam_per_hari: Option<f64>,
    /// Agregat manual triwulan (data historis).
    pub iuran_terkumpul_rp: Option<i64>,
    pub biaya_om_rp: Option<i64>,
    pub jumlah_pembayar: Option<i64>,
    pub catatan: Option<String>,
    /// Terhitung ambang KAK, tidak disimpan.
    pub status_keberfungsian: String,
    pub persen_keberfungsian: Option<f64>,
    /// "sr" atau "hu_ku": dasar persen di atas.
    pub dasar_keberfungsian: Option<String>,
    pub diperbarui_oleh: String,
    pub diperbarui_pada: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct KualitasAirRow {
    pub id: i64,
    pub network_id: i64,
    pub tanggal_pemeriksaan: String,
    pub hasil: String,
    pub parameter_tidak_memenuhi: Option<String>,
    pub catatan: Option<String>,
    pub diperbarui_oleh: String,
    pub diperbarui_pada: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct SumberAirRow {
    pub id: i64,
    pub network_id: i64,
    pub nama_sumber: String,
    pub jenis_sumber: Option<String>,
    pub debit_hujan_lps: Option<f64>,
    pub debit_kemarau_lps: Option<f64>,
    pub metode_pengukuran: Option<String>,
    pub tanggal_pengukuran: Option<String>,
    pub status_izin: Option<String>,
    pub ada_konflik: bool,
    pub keterangan_konflik: Option<String>,
    pub catatan: Option<String>,
    pub diperbarui_oleh: String,
    pub diperbarui_pada: String,
}

/// Turunan triwulan dari keuangan transaksional existing. Hanya periode
/// yang punya transaksi kas atau pembayaran yang muncul; periode tanpa
/// baris berarti belum ada data transaksional, bukan nol.
#[derive(Debug, Clone, Serialize)]
pub struct TurunanKeuanganRow {
    pub tahun: i64,
    pub triwulan: i64,
    /// Kas masuk kategori iuran (dari pembayaran pelanggan).
    pub iuran_rp: i64,
    /// Seluruh kas keluar (biaya operasi dan pemeliharaan).
    pub biaya_om_rp: i64,
    pub jumlah_pembayaran: i64,
    pub jumlah_pembayar: i64,
    pub jumlah_transaksi_kas: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct RiwayatSimamadRow {
    pub id: i64,
    pub bagian: String,
    pub objek_id: Option<i64>,
    pub sebelum: Option<serde_json::Value>,
    pub sesudah: serde_json::Value,
    pub diubah_oleh: String,
    pub diubah_pada: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct SimamadUnit {
    pub unit: UnitSimamad,
    pub sistem: Option<SistemRow>,
    pub kinerja: Vec<KinerjaRow>,
    pub kualitas_air: Vec<KualitasAirRow>,
    pub sumber_air: Vec<SumberAirRow>,
    pub turunan_keuangan: Vec<TurunanKeuanganRow>,
    pub riwayat: Vec<RiwayatSimamadRow>,
}

const SISTEM_COLS: &str = "network_id, kode_simspam, kode_kemendagri_desa, bentuk_pengelola, \
    dasar_pembentukan, tahun_pembentukan::bigint AS tahun_pembentukan, status_keaktifan, \
    catatan, diperbarui_oleh, to_char(diperbarui_pada, 'YYYY-MM-DD HH24:MI') AS diperbarui_pada";

fn sistem_row(r: &sqlx::postgres::PgRow) -> SistemRow {
    SistemRow {
        network_id: r.get("network_id"),
        kode_simspam: r.get("kode_simspam"),
        kode_kemendagri_desa: r.get("kode_kemendagri_desa"),
        bentuk_pengelola: r.get("bentuk_pengelola"),
        dasar_pembentukan: r.get("dasar_pembentukan"),
        tahun_pembentukan: r.get("tahun_pembentukan"),
        status_keaktifan: r.get("status_keaktifan"),
        catatan: r.get("catatan"),
        diperbarui_oleh: r.get("diperbarui_oleh"),
        diperbarui_pada: r.get("diperbarui_pada"),
    }
}

const KINERJA_COLS: &str = "id, network_id, tahun::bigint AS tahun, triwulan::bigint AS triwulan, \
    sr_terpasang, sr_mengalir, hu_terpasang, hu_mengalir, ku_terpasang, ku_mengalir, \
    kk_sr, jiwa_sr, kk_non_sr, jiwa_non_sr, kontinuitas_jam_per_hari, \
    iuran_terkumpul_rp, biaya_om_rp, jumlah_pembayar, catatan, diperbarui_oleh, \
    to_char(diperbarui_pada, 'YYYY-MM-DD HH24:MI') AS diperbarui_pada";

fn kinerja_row(r: &sqlx::postgres::PgRow) -> KinerjaRow {
    let sr_terpasang: Option<i64> = r.get("sr_terpasang");
    let sr_mengalir: Option<i64> = r.get("sr_mengalir");
    let hu_terpasang: Option<i64> = r.get("hu_terpasang");
    let hu_mengalir: Option<i64> = r.get("hu_mengalir");
    let ku_terpasang: Option<i64> = r.get("ku_terpasang");
    let ku_mengalir: Option<i64> = r.get("ku_mengalir");
    let dasar = dasar_keberfungsian(
        sr_terpasang,
        sr_mengalir,
        hu_terpasang,
        hu_mengalir,
        ku_terpasang,
        ku_mengalir,
    );
    let (status, persen, label_dasar) = match dasar {
        Some((mengalir, terpasang, label)) => (
            status_keberfungsian(mengalir, terpasang),
            persen_keberfungsian(mengalir, terpasang),
            Some(label.to_string()),
        ),
        None => (StatusKeberfungsian::BelumDinilai, None, None),
    };
    KinerjaRow {
        id: r.get("id"),
        network_id: r.get("network_id"),
        tahun: r.get("tahun"),
        triwulan: r.get("triwulan"),
        sr_terpasang,
        sr_mengalir,
        hu_terpasang,
        hu_mengalir,
        ku_terpasang,
        ku_mengalir,
        kk_sr: r.get("kk_sr"),
        jiwa_sr: r.get("jiwa_sr"),
        kk_non_sr: r.get("kk_non_sr"),
        jiwa_non_sr: r.get("jiwa_non_sr"),
        kontinuitas_jam_per_hari: r.get("kontinuitas_jam_per_hari"),
        iuran_terkumpul_rp: r.get("iuran_terkumpul_rp"),
        biaya_om_rp: r.get("biaya_om_rp"),
        jumlah_pembayar: r.get("jumlah_pembayar"),
        catatan: r.get("catatan"),
        status_keberfungsian: status.as_str().to_string(),
        persen_keberfungsian: persen,
        dasar_keberfungsian: label_dasar,
        diperbarui_oleh: r.get("diperbarui_oleh"),
        diperbarui_pada: r.get("diperbarui_pada"),
    }
}

const KUALITAS_COLS: &str = "id, network_id, \
    to_char(tanggal_pemeriksaan, 'YYYY-MM-DD') AS tanggal_pemeriksaan, hasil, \
    parameter_tidak_memenuhi, catatan, diperbarui_oleh, \
    to_char(diperbarui_pada, 'YYYY-MM-DD HH24:MI') AS diperbarui_pada";

fn kualitas_row(r: &sqlx::postgres::PgRow) -> KualitasAirRow {
    KualitasAirRow {
        id: r.get("id"),
        network_id: r.get("network_id"),
        tanggal_pemeriksaan: r.get("tanggal_pemeriksaan"),
        hasil: r.get("hasil"),
        parameter_tidak_memenuhi: r.get("parameter_tidak_memenuhi"),
        catatan: r.get("catatan"),
        diperbarui_oleh: r.get("diperbarui_oleh"),
        diperbarui_pada: r.get("diperbarui_pada"),
    }
}

const SUMBER_COLS: &str = "id, network_id, nama_sumber, jenis_sumber, debit_hujan_lps, \
    debit_kemarau_lps, metode_pengukuran, \
    to_char(tanggal_pengukuran, 'YYYY-MM-DD') AS tanggal_pengukuran, status_izin, \
    ada_konflik, keterangan_konflik, catatan, diperbarui_oleh, \
    to_char(diperbarui_pada, 'YYYY-MM-DD HH24:MI') AS diperbarui_pada";

fn sumber_row(r: &sqlx::postgres::PgRow) -> SumberAirRow {
    SumberAirRow {
        id: r.get("id"),
        network_id: r.get("network_id"),
        nama_sumber: r.get("nama_sumber"),
        jenis_sumber: r.get("jenis_sumber"),
        debit_hujan_lps: r.get("debit_hujan_lps"),
        debit_kemarau_lps: r.get("debit_kemarau_lps"),
        metode_pengukuran: r.get("metode_pengukuran"),
        tanggal_pengukuran: r.get("tanggal_pengukuran"),
        status_izin: r.get("status_izin"),
        ada_konflik: r.get("ada_konflik"),
        keterangan_konflik: r.get("keterangan_konflik"),
        catatan: r.get("catatan"),
        diperbarui_oleh: r.get("diperbarui_oleh"),
        diperbarui_pada: r.get("diperbarui_pada"),
    }
}

type Tx<'a> = sqlx::Transaction<'a, sqlx::Postgres>;

/// Snapshot satu baris sebagai JSON untuk riwayat. `tabel` dan `kunci`
/// selalu literal internal modul ini, bukan masukan pengguna.
async fn snapshot(
    tx: &mut Tx<'_>,
    tabel: &str,
    kunci: &str,
    nilai: i64,
) -> Result<Option<serde_json::Value>, StoreError> {
    let sql = format!("SELECT to_jsonb(t) FROM {tabel} t WHERE t.{kunci} = $1");
    let snapshot: Option<serde_json::Value> = sqlx::query_scalar(&sql)
        .bind(nilai)
        .fetch_optional(&mut **tx)
        .await?;
    Ok(snapshot)
}

async fn catat_riwayat(
    tx: &mut Tx<'_>,
    network_id: i64,
    bagian: &str,
    objek_id: Option<i64>,
    sebelum: Option<serde_json::Value>,
    sesudah: Option<serde_json::Value>,
    oleh: &str,
) -> Result<(), StoreError> {
    sqlx::query(
        "INSERT INTO simamad_riwayat (network_id, bagian, objek_id, sebelum, sesudah, diubah_oleh) \
         VALUES ($1, $2, $3, $4, $5, $6)",
    )
    .bind(network_id)
    .bind(bagian)
    .bind(objek_id)
    .bind(sebelum)
    .bind(sesudah.unwrap_or_else(|| serde_json::json!({})))
    .bind(oleh)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

impl Store {
    /// Seluruh data SIMAMAD satu unit. None bila jaringan tidak ada.
    pub async fn simamad_unit(&self, network_id: i64) -> Result<Option<SimamadUnit>, StoreError> {
        let unit = sqlx::query(
            "SELECT n.id AS network_id, n.nama AS nama_unit, n.unit_spam_id, n.desa_id, \
                    d.nama AS desa_nama, d.kecamatan, d.kode_bps, u.is_simspam \
             FROM networks n \
             LEFT JOIN ref_desa d ON d.id = n.desa_id \
             LEFT JOIN ref_unit_spam u ON u.id = n.unit_spam_id \
             WHERE n.id = $1",
        )
        .bind(network_id)
        .fetch_optional(&self.pool)
        .await?;
        let Some(unit) = unit else {
            return Ok(None);
        };
        let unit = UnitSimamad {
            network_id: unit.get("network_id"),
            nama_unit: unit.get("nama_unit"),
            unit_spam_id: unit.get("unit_spam_id"),
            desa_id: unit.get("desa_id"),
            desa_nama: unit.get("desa_nama"),
            kecamatan: unit.get("kecamatan"),
            kode_bps: unit.get("kode_bps"),
            is_simspam: unit.get("is_simspam"),
        };

        let sistem = sqlx::query(&format!(
            "SELECT {SISTEM_COLS} FROM simamad_sistem WHERE network_id = $1"
        ))
        .bind(network_id)
        .fetch_optional(&self.pool)
        .await?
        .map(|r| sistem_row(&r));

        let kinerja = sqlx::query(&format!(
            "SELECT {KINERJA_COLS} FROM simamad_kinerja_triwulan \
             WHERE network_id = $1 ORDER BY tahun DESC, triwulan DESC"
        ))
        .bind(network_id)
        .fetch_all(&self.pool)
        .await?
        .iter()
        .map(kinerja_row)
        .collect();

        let kualitas_air = sqlx::query(&format!(
            "SELECT {KUALITAS_COLS} FROM simamad_kualitas_air \
             WHERE network_id = $1 AND dihapus_pada IS NULL \
             ORDER BY tanggal_pemeriksaan DESC, id DESC"
        ))
        .bind(network_id)
        .fetch_all(&self.pool)
        .await?
        .iter()
        .map(kualitas_row)
        .collect();

        let sumber_air = sqlx::query(&format!(
            "SELECT {SUMBER_COLS} FROM simamad_sumber_air \
             WHERE network_id = $1 AND dihapus_pada IS NULL ORDER BY id"
        ))
        .bind(network_id)
        .fetch_all(&self.pool)
        .await?
        .iter()
        .map(sumber_row)
        .collect();

        let turunan_keuangan = self.simamad_turunan_keuangan(network_id).await?;

        let riwayat = sqlx::query(
            "SELECT id, bagian, objek_id, sebelum, sesudah, diubah_oleh, \
                    to_char(diubah_pada, 'YYYY-MM-DD HH24:MI') AS diubah_pada \
             FROM simamad_riwayat WHERE network_id = $1 \
             ORDER BY diubah_pada DESC, id DESC LIMIT 50",
        )
        .bind(network_id)
        .fetch_all(&self.pool)
        .await?
        .iter()
        .map(|r| RiwayatSimamadRow {
            id: r.get("id"),
            bagian: r.get("bagian"),
            objek_id: r.get("objek_id"),
            sebelum: r.get("sebelum"),
            sesudah: r.get("sesudah"),
            diubah_oleh: r.get("diubah_oleh"),
            diubah_pada: r.get("diubah_pada"),
        })
        .collect();

        Ok(Some(SimamadUnit {
            unit,
            sistem,
            kinerja,
            kualitas_air,
            sumber_air,
            turunan_keuangan,
            riwayat,
        }))
    }

    /// Turunan triwulan dari keuangan transaksional: iuran dari kas masuk
    /// kategori iuran, biaya O/M dari seluruh kas keluar, pembayar dari
    /// pembayaran. Baris void tidak dihitung. Dihitung saat dibaca, tidak
    /// ditulis ke tabel kinerja.
    async fn simamad_turunan_keuangan(
        &self,
        network_id: i64,
    ) -> Result<Vec<TurunanKeuanganRow>, StoreError> {
        let rows = sqlx::query(
            "WITH kas AS ( \
                 SELECT EXTRACT(YEAR FROM tanggal)::int AS tahun, \
                        EXTRACT(QUARTER FROM tanggal)::int AS triwulan, \
                        COALESCE(SUM(jumlah_rp) FILTER (WHERE jenis = 'masuk' AND kategori = 'iuran'), 0)::bigint AS iuran_rp, \
                        COALESCE(SUM(jumlah_rp) FILTER (WHERE jenis = 'keluar'), 0)::bigint AS biaya_om_rp, \
                        COUNT(*)::bigint AS jumlah_transaksi_kas \
                 FROM keuangan_kas \
                 WHERE network_id = $1 AND divoid_pada IS NULL \
                 GROUP BY 1, 2 \
             ), bayar AS ( \
                 SELECT EXTRACT(YEAR FROM tanggal)::int AS tahun, \
                        EXTRACT(QUARTER FROM tanggal)::int AS triwulan, \
                        COUNT(*)::bigint AS jumlah_pembayaran, \
                        COUNT(DISTINCT pelanggan_id)::bigint AS jumlah_pembayar \
                 FROM keuangan_pembayaran \
                 WHERE network_id = $1 AND divoid_pada IS NULL \
                 GROUP BY 1, 2 \
             ) \
             SELECT COALESCE(k.tahun, b.tahun)::bigint AS tahun, \
                    COALESCE(k.triwulan, b.triwulan)::bigint AS triwulan, \
                    COALESCE(k.iuran_rp, 0) AS iuran_rp, \
                    COALESCE(k.biaya_om_rp, 0) AS biaya_om_rp, \
                    COALESCE(b.jumlah_pembayaran, 0) AS jumlah_pembayaran, \
                    COALESCE(b.jumlah_pembayar, 0) AS jumlah_pembayar, \
                    COALESCE(k.jumlah_transaksi_kas, 0) AS jumlah_transaksi_kas \
             FROM kas k FULL JOIN bayar b USING (tahun, triwulan) \
             ORDER BY tahun DESC, triwulan DESC",
        )
        .bind(network_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows
            .iter()
            .map(|r| TurunanKeuanganRow {
                tahun: r.get("tahun"),
                triwulan: r.get("triwulan"),
                iuran_rp: r.get("iuran_rp"),
                biaya_om_rp: r.get("biaya_om_rp"),
                jumlah_pembayaran: r.get("jumlah_pembayaran"),
                jumlah_pembayar: r.get("jumlah_pembayar"),
                jumlah_transaksi_kas: r.get("jumlah_transaksi_kas"),
            })
            .collect())
    }

    /// network_id pemilik objek SIMAMAD per id, untuk pemeriksaan scope
    /// 404 lintas unit di pipa-api. None bila objek tidak ada.
    pub async fn simamad_objek_network(
        &self,
        jenis: &str,
        id: i64,
    ) -> Result<Option<i64>, StoreError> {
        let tabel = match jenis {
            "kualitas_air" => "simamad_kualitas_air",
            "sumber_air" => "simamad_sumber_air",
            _ => return Ok(None),
        };
        let network_id: Option<i64> =
            sqlx::query_scalar(&format!("SELECT network_id FROM {tabel} WHERE id = $1"))
                .bind(id)
                .fetch_optional(&self.pool)
                .await?;
        Ok(network_id)
    }

    /// Simpan identitas sistem (upsert per unit) beserta riwayatnya. Kode
    /// SIMSPAM yang sudah dipakai unit lain ditolak konflik.
    pub async fn simamad_sistem_simpan(
        &self,
        network_id: i64,
        isian: &SistemIsian,
        oleh: &str,
    ) -> Result<SistemRow, StoreError> {
        let mut tx = self.pool.begin().await?;
        if let Some(kode) = &isian.kode_simspam {
            let dipakai_lain: bool = sqlx::query_scalar(
                "SELECT EXISTS (SELECT 1 FROM simamad_sistem \
                 WHERE kode_simspam = $1 AND network_id <> $2)",
            )
            .bind(kode)
            .bind(network_id)
            .fetch_one(&mut *tx)
            .await?;
            if dipakai_lain {
                return konflik(format!("kode SIMSPAM {kode} sudah dipakai unit lain"));
            }
        }
        let sebelum = snapshot(&mut tx, "simamad_sistem", "network_id", network_id).await?;
        sqlx::query(
            "INSERT INTO simamad_sistem (network_id, kode_simspam, kode_kemendagri_desa, \
                 bentuk_pengelola, dasar_pembentukan, tahun_pembentukan, status_keaktifan, \
                 catatan, dibuat_oleh, diperbarui_oleh) \
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9) \
             ON CONFLICT (network_id) DO UPDATE SET \
                 kode_simspam = EXCLUDED.kode_simspam, \
                 kode_kemendagri_desa = EXCLUDED.kode_kemendagri_desa, \
                 bentuk_pengelola = EXCLUDED.bentuk_pengelola, \
                 dasar_pembentukan = EXCLUDED.dasar_pembentukan, \
                 tahun_pembentukan = EXCLUDED.tahun_pembentukan, \
                 status_keaktifan = EXCLUDED.status_keaktifan, \
                 catatan = EXCLUDED.catatan, \
                 diperbarui_oleh = EXCLUDED.diperbarui_oleh, diperbarui_pada = now()",
        )
        .bind(network_id)
        .bind(&isian.kode_simspam)
        .bind(&isian.kode_kemendagri_desa)
        .bind(&isian.bentuk_pengelola)
        .bind(&isian.dasar_pembentukan)
        .bind(isian.tahun_pembentukan)
        .bind(&isian.status_keaktifan)
        .bind(&isian.catatan)
        .bind(oleh)
        .execute(&mut *tx)
        .await?;
        let sesudah = snapshot(&mut tx, "simamad_sistem", "network_id", network_id).await?;
        catat_riwayat(&mut tx, network_id, "sistem", None, sebelum, sesudah, oleh).await?;
        tx.commit().await?;
        let row = sqlx::query(&format!(
            "SELECT {SISTEM_COLS} FROM simamad_sistem WHERE network_id = $1"
        ))
        .bind(network_id)
        .fetch_one(&self.pool)
        .await?;
        Ok(sistem_row(&row))
    }

    /// Simpan kinerja satu triwulan (upsert per unit+tahun+triwulan)
    /// beserta riwayatnya.
    pub async fn simamad_kinerja_simpan(
        &self,
        network_id: i64,
        isian: &KinerjaIsian,
        oleh: &str,
    ) -> Result<KinerjaRow, StoreError> {
        let mut tx = self.pool.begin().await?;
        let sebelum_id: Option<i64> = sqlx::query_scalar(
            "SELECT id FROM simamad_kinerja_triwulan \
             WHERE network_id = $1 AND tahun = $2 AND triwulan = $3",
        )
        .bind(network_id)
        .bind(isian.tahun)
        .bind(isian.triwulan)
        .fetch_optional(&mut *tx)
        .await?;
        let sebelum = match sebelum_id {
            Some(id) => snapshot(&mut tx, "simamad_kinerja_triwulan", "id", id).await?,
            None => None,
        };
        let id: i64 = sqlx::query_scalar(
            "INSERT INTO simamad_kinerja_triwulan (network_id, tahun, triwulan, \
                 sr_terpasang, sr_mengalir, hu_terpasang, hu_mengalir, ku_terpasang, \
                 ku_mengalir, kk_sr, jiwa_sr, kk_non_sr, jiwa_non_sr, \
                 kontinuitas_jam_per_hari, iuran_terkumpul_rp, biaya_om_rp, \
                 jumlah_pembayar, catatan, dibuat_oleh, diperbarui_oleh) \
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$19) \
             ON CONFLICT (network_id, tahun, triwulan) DO UPDATE SET \
                 sr_terpasang = EXCLUDED.sr_terpasang, sr_mengalir = EXCLUDED.sr_mengalir, \
                 hu_terpasang = EXCLUDED.hu_terpasang, hu_mengalir = EXCLUDED.hu_mengalir, \
                 ku_terpasang = EXCLUDED.ku_terpasang, ku_mengalir = EXCLUDED.ku_mengalir, \
                 kk_sr = EXCLUDED.kk_sr, jiwa_sr = EXCLUDED.jiwa_sr, \
                 kk_non_sr = EXCLUDED.kk_non_sr, jiwa_non_sr = EXCLUDED.jiwa_non_sr, \
                 kontinuitas_jam_per_hari = EXCLUDED.kontinuitas_jam_per_hari, \
                 iuran_terkumpul_rp = EXCLUDED.iuran_terkumpul_rp, \
                 biaya_om_rp = EXCLUDED.biaya_om_rp, \
                 jumlah_pembayar = EXCLUDED.jumlah_pembayar, catatan = EXCLUDED.catatan, \
                 diperbarui_oleh = EXCLUDED.diperbarui_oleh, diperbarui_pada = now() \
             RETURNING id",
        )
        .bind(network_id)
        .bind(isian.tahun)
        .bind(isian.triwulan)
        .bind(isian.sr_terpasang)
        .bind(isian.sr_mengalir)
        .bind(isian.hu_terpasang)
        .bind(isian.hu_mengalir)
        .bind(isian.ku_terpasang)
        .bind(isian.ku_mengalir)
        .bind(isian.kk_sr)
        .bind(isian.jiwa_sr)
        .bind(isian.kk_non_sr)
        .bind(isian.jiwa_non_sr)
        .bind(isian.kontinuitas_jam_per_hari)
        .bind(isian.iuran_terkumpul_rp)
        .bind(isian.biaya_om_rp)
        .bind(isian.jumlah_pembayar)
        .bind(&isian.catatan)
        .bind(oleh)
        .fetch_one(&mut *tx)
        .await?;
        let sesudah = snapshot(&mut tx, "simamad_kinerja_triwulan", "id", id).await?;
        catat_riwayat(
            &mut tx,
            network_id,
            "kinerja",
            Some(id),
            sebelum,
            sesudah,
            oleh,
        )
        .await?;
        tx.commit().await?;
        let row = sqlx::query(&format!(
            "SELECT {KINERJA_COLS} FROM simamad_kinerja_triwulan WHERE id = $1"
        ))
        .bind(id)
        .fetch_one(&self.pool)
        .await?;
        Ok(kinerja_row(&row))
    }

    pub async fn simamad_kualitas_tambah(
        &self,
        network_id: i64,
        isian: &KualitasAirIsian,
        oleh: &str,
    ) -> Result<KualitasAirRow, StoreError> {
        let mut tx = self.pool.begin().await?;
        let id: i64 = sqlx::query_scalar(
            "INSERT INTO simamad_kualitas_air (network_id, tanggal_pemeriksaan, hasil, \
                 parameter_tidak_memenuhi, catatan, dibuat_oleh, diperbarui_oleh) \
             VALUES ($1, $2::date, $3, $4, $5, $6, $6) RETURNING id",
        )
        .bind(network_id)
        .bind(&isian.tanggal_pemeriksaan)
        .bind(&isian.hasil)
        .bind(&isian.parameter_tidak_memenuhi)
        .bind(&isian.catatan)
        .bind(oleh)
        .fetch_one(&mut *tx)
        .await?;
        let sesudah = snapshot(&mut tx, "simamad_kualitas_air", "id", id).await?;
        catat_riwayat(
            &mut tx,
            network_id,
            "kualitas_air",
            Some(id),
            None,
            sesudah,
            oleh,
        )
        .await?;
        tx.commit().await?;
        self.kualitas_row_id(id).await
    }

    pub async fn simamad_kualitas_ubah(
        &self,
        id: i64,
        isian: &KualitasAirIsian,
        oleh: &str,
    ) -> Result<KualitasAirRow, StoreError> {
        let mut tx = self.pool.begin().await?;
        let sebelum = snapshot(&mut tx, "simamad_kualitas_air", "id", id).await?;
        let Some(sebelum) = sebelum else {
            return aturan("pemeriksaan kualitas air tidak ditemukan");
        };
        if sebelum.get("dihapus_pada").is_some_and(|v| !v.is_null()) {
            return konflik("pemeriksaan kualitas air ini sudah dihapus");
        }
        let network_id = sebelum["network_id"].as_i64().unwrap_or_default();
        sqlx::query(
            "UPDATE simamad_kualitas_air SET tanggal_pemeriksaan = $2::date, hasil = $3, \
                 parameter_tidak_memenuhi = $4, catatan = $5, \
                 diperbarui_oleh = $6, diperbarui_pada = now() \
             WHERE id = $1 AND dihapus_pada IS NULL",
        )
        .bind(id)
        .bind(&isian.tanggal_pemeriksaan)
        .bind(&isian.hasil)
        .bind(&isian.parameter_tidak_memenuhi)
        .bind(&isian.catatan)
        .bind(oleh)
        .execute(&mut *tx)
        .await?;
        let sesudah = snapshot(&mut tx, "simamad_kualitas_air", "id", id).await?;
        catat_riwayat(
            &mut tx,
            network_id,
            "kualitas_air",
            Some(id),
            Some(sebelum),
            sesudah,
            oleh,
        )
        .await?;
        tx.commit().await?;
        self.kualitas_row_id(id).await
    }

    pub async fn simamad_kualitas_hapus(
        &self,
        id: i64,
        alasan: &str,
        oleh: &str,
    ) -> Result<(), StoreError> {
        self.hapus_lunak("simamad_kualitas_air", "kualitas_air", id, alasan, oleh)
            .await
    }

    async fn kualitas_row_id(&self, id: i64) -> Result<KualitasAirRow, StoreError> {
        let row = sqlx::query(&format!(
            "SELECT {KUALITAS_COLS} FROM simamad_kualitas_air WHERE id = $1"
        ))
        .bind(id)
        .fetch_one(&self.pool)
        .await?;
        Ok(kualitas_row(&row))
    }

    pub async fn simamad_sumber_tambah(
        &self,
        network_id: i64,
        isian: &SumberAirIsian,
        oleh: &str,
    ) -> Result<SumberAirRow, StoreError> {
        let mut tx = self.pool.begin().await?;
        let id: i64 = sqlx::query_scalar(
            "INSERT INTO simamad_sumber_air (network_id, nama_sumber, jenis_sumber, \
                 debit_hujan_lps, debit_kemarau_lps, metode_pengukuran, tanggal_pengukuran, \
                 status_izin, ada_konflik, keterangan_konflik, catatan, dibuat_oleh, \
                 diperbarui_oleh) \
             VALUES ($1,$2,$3,$4,$5,$6,$7::date,$8,$9,$10,$11,$12,$12) RETURNING id",
        )
        .bind(network_id)
        .bind(&isian.nama_sumber)
        .bind(&isian.jenis_sumber)
        .bind(isian.debit_hujan_lps)
        .bind(isian.debit_kemarau_lps)
        .bind(&isian.metode_pengukuran)
        .bind(&isian.tanggal_pengukuran)
        .bind(&isian.status_izin)
        .bind(isian.ada_konflik)
        .bind(&isian.keterangan_konflik)
        .bind(&isian.catatan)
        .bind(oleh)
        .fetch_one(&mut *tx)
        .await?;
        let sesudah = snapshot(&mut tx, "simamad_sumber_air", "id", id).await?;
        catat_riwayat(
            &mut tx,
            network_id,
            "sumber_air",
            Some(id),
            None,
            sesudah,
            oleh,
        )
        .await?;
        tx.commit().await?;
        self.sumber_row_id(id).await
    }

    pub async fn simamad_sumber_ubah(
        &self,
        id: i64,
        isian: &SumberAirIsian,
        oleh: &str,
    ) -> Result<SumberAirRow, StoreError> {
        let mut tx = self.pool.begin().await?;
        let sebelum = snapshot(&mut tx, "simamad_sumber_air", "id", id).await?;
        let Some(sebelum) = sebelum else {
            return aturan("sumber air tidak ditemukan");
        };
        if sebelum.get("dihapus_pada").is_some_and(|v| !v.is_null()) {
            return konflik("sumber air ini sudah dihapus");
        }
        let network_id = sebelum["network_id"].as_i64().unwrap_or_default();
        sqlx::query(
            "UPDATE simamad_sumber_air SET nama_sumber = $2, jenis_sumber = $3, \
                 debit_hujan_lps = $4, debit_kemarau_lps = $5, metode_pengukuran = $6, \
                 tanggal_pengukuran = $7::date, status_izin = $8, ada_konflik = $9, \
                 keterangan_konflik = $10, catatan = $11, \
                 diperbarui_oleh = $12, diperbarui_pada = now() \
             WHERE id = $1 AND dihapus_pada IS NULL",
        )
        .bind(id)
        .bind(&isian.nama_sumber)
        .bind(&isian.jenis_sumber)
        .bind(isian.debit_hujan_lps)
        .bind(isian.debit_kemarau_lps)
        .bind(&isian.metode_pengukuran)
        .bind(&isian.tanggal_pengukuran)
        .bind(&isian.status_izin)
        .bind(isian.ada_konflik)
        .bind(&isian.keterangan_konflik)
        .bind(&isian.catatan)
        .bind(oleh)
        .execute(&mut *tx)
        .await?;
        let sesudah = snapshot(&mut tx, "simamad_sumber_air", "id", id).await?;
        catat_riwayat(
            &mut tx,
            network_id,
            "sumber_air",
            Some(id),
            Some(sebelum),
            sesudah,
            oleh,
        )
        .await?;
        tx.commit().await?;
        self.sumber_row_id(id).await
    }

    pub async fn simamad_sumber_hapus(
        &self,
        id: i64,
        alasan: &str,
        oleh: &str,
    ) -> Result<(), StoreError> {
        self.hapus_lunak("simamad_sumber_air", "sumber_air", id, alasan, oleh)
            .await
    }

    async fn sumber_row_id(&self, id: i64) -> Result<SumberAirRow, StoreError> {
        let row = sqlx::query(&format!(
            "SELECT {SUMBER_COLS} FROM simamad_sumber_air WHERE id = $1"
        ))
        .bind(id)
        .fetch_one(&self.pool)
        .await?;
        Ok(sumber_row(&row))
    }

    /// Hapus lunak beralasan untuk kualitas air dan sumber air, beserta
    /// riwayatnya. `tabel`/`bagian` literal internal.
    async fn hapus_lunak(
        &self,
        tabel: &str,
        bagian: &str,
        id: i64,
        alasan: &str,
        oleh: &str,
    ) -> Result<(), StoreError> {
        let alasan = alasan.trim();
        if alasan.is_empty() {
            return aturan("alasan hapus wajib diisi");
        }
        let mut tx = self.pool.begin().await?;
        let sebelum = snapshot(&mut tx, tabel, "id", id).await?;
        let Some(sebelum) = sebelum else {
            return aturan("data tidak ditemukan");
        };
        if sebelum.get("dihapus_pada").is_some_and(|v| !v.is_null()) {
            return konflik("data ini sudah dihapus");
        }
        let network_id = sebelum["network_id"].as_i64().unwrap_or_default();
        sqlx::query(&format!(
            "UPDATE {tabel} SET hapus_alasan = $2, dihapus_oleh = $3, dihapus_pada = now(), \
                 diperbarui_oleh = $3, diperbarui_pada = now() \
             WHERE id = $1 AND dihapus_pada IS NULL"
        ))
        .bind(id)
        .bind(alasan)
        .bind(oleh)
        .execute(&mut *tx)
        .await?;
        let sesudah = snapshot(&mut tx, tabel, "id", id).await?;
        catat_riwayat(
            &mut tx,
            network_id,
            bagian,
            Some(id),
            Some(sebelum),
            sesudah,
            oleh,
        )
        .await?;
        tx.commit().await?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use pipa_core::simamad::{KinerjaMasukan, KualitasAirMasukan, SistemMasukan, SumberAirMasukan};
    use sqlx::PgPool;

    #[ignore = "butuh database PostgreSQL"]
    #[sqlx::test(migrator = "crate::MIGRATOR")]
    async fn simamad_sistem_kinerja_kualitas_sumber_dan_turunan(pool: PgPool) {
        let store = Store::from_pool(pool.clone());
        sqlx::query(
            "INSERT INTO ref_desa (id, nama, kecamatan, kode_bps) \
             VALUES (1, 'Desa Contoh', 'Kecamatan Contoh', '3203012001')",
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

        // Awal kosong: belum ada sistem, kinerja, dan turunan.
        let awal = store.simamad_unit(unit).await.unwrap().unwrap();
        assert!(awal.sistem.is_none());
        assert!(awal.kinerja.is_empty());
        assert!(awal.turunan_keuangan.is_empty());
        assert_eq!(awal.unit.kode_bps.as_deref(), Some("3203012001"));

        let sistem = SistemMasukan {
            kode_simspam: Some("SPAM-001".into()),
            kode_kemendagri_desa: Some("32.03.01.2001".into()),
            bentuk_pengelola: Some("kpspam".into()),
            status_keaktifan: Some("aktif".into()),
            ..Default::default()
        }
        .validasi()
        .unwrap();
        store
            .simamad_sistem_simpan(unit, &sistem, "uji")
            .await
            .unwrap();

        // Kode SIMSPAM yang sama di unit lain ditolak konflik.
        let unit_lain: i64 =
            sqlx::query_scalar("INSERT INTO networks (nama) VALUES ('Unit Lain') RETURNING id")
                .fetch_one(&pool)
                .await
                .unwrap();
        let hasil = store.simamad_sistem_simpan(unit_lain, &sistem, "uji").await;
        assert!(matches!(hasil, Err(StoreError::Konflik(_))));

        // Kinerja tepat 40%: berfungsi sebagian.
        let kinerja = KinerjaMasukan {
            tahun: Some(2026),
            triwulan: Some(3),
            sr_terpasang: Some(100),
            sr_mengalir: Some(40),
            iuran_terkumpul_rp: Some(1_000_000),
            ..Default::default()
        }
        .validasi()
        .unwrap();
        let baris = store
            .simamad_kinerja_simpan(unit, &kinerja, "uji")
            .await
            .unwrap();
        assert_eq!(baris.status_keberfungsian, "berfungsi_sebagian");
        assert_eq!(baris.persen_keberfungsian, Some(40.0));

        let kualitas = KualitasAirMasukan {
            tanggal_pemeriksaan: Some("2026-08-10".into()),
            hasil: Some("tidak_memenuhi".into()),
            parameter_tidak_memenuhi: Some("E. coli".into()),
            ..Default::default()
        }
        .validasi()
        .unwrap();
        let kualitas = store
            .simamad_kualitas_tambah(unit, &kualitas, "uji")
            .await
            .unwrap();
        store
            .simamad_kualitas_hapus(kualitas.id, "salah catat", "uji")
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

        // Turunan dari kas existing: satu kas keluar dan satu iuran lewat
        // pembayaran pelanggan contoh, keduanya triwulan 3 2026.
        let sr: i64 = sqlx::query_scalar(
            "INSERT INTO features (network_id, feature_type, geom) \
             VALUES ($1, 'sr', ST_SetSRID(ST_MakePoint(107.1, -6.8), 4326)) RETURNING id",
        )
        .bind(unit)
        .fetch_one(&pool)
        .await
        .unwrap();
        let pelanggan: i64 = sqlx::query_scalar(
            "INSERT INTO pelanggan (nama, golongan_tarif, sr_feature_id) \
             VALUES ('Pelanggan Contoh', 'rumah_tangga', $1) RETURNING id",
        )
        .bind(sr)
        .fetch_one(&pool)
        .await
        .unwrap();
        let pembayaran: i64 = sqlx::query_scalar(
            "INSERT INTO keuangan_pembayaran (network_id, pelanggan_id, tanggal, jumlah_rp, \
                 metode, dicatat_oleh, nomor_kwitansi, tahun_kwitansi, urut_kwitansi) \
             VALUES ($1, $2, '2026-08-05', 50000, 'tunai', 'uji', 'KW-2026-000001', 2026, 1) \
             RETURNING id",
        )
        .bind(unit)
        .bind(pelanggan)
        .fetch_one(&pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO keuangan_kas (network_id, tanggal, jenis, kategori, jumlah_rp, \
                 keterangan, pembayaran_id, dibuat_oleh) \
             VALUES ($1, '2026-08-05', 'masuk', 'iuran', 50000, 'Iuran contoh', $2, 'uji')",
        )
        .bind(unit)
        .bind(pembayaran)
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO keuangan_kas (network_id, tanggal, jenis, kategori, jumlah_rp, \
                 keterangan, dibuat_oleh) \
             VALUES ($1, '2026-08-20', 'keluar', 'listrik_pompa', 30000, 'Listrik contoh', 'uji')",
        )
        .bind(unit)
        .execute(&pool)
        .await
        .unwrap();

        let akhir = store.simamad_unit(unit).await.unwrap().unwrap();
        assert_eq!(
            akhir.sistem.unwrap().kode_simspam.as_deref(),
            Some("SPAM-001")
        );
        assert_eq!(akhir.kinerja.len(), 1);
        // Kualitas yang dihapus lunak tidak tampil, sumber tampil.
        assert!(akhir.kualitas_air.is_empty());
        assert_eq!(akhir.sumber_air.len(), 1);
        assert_eq!(akhir.turunan_keuangan.len(), 1);
        let turunan = &akhir.turunan_keuangan[0];
        assert_eq!((turunan.tahun, turunan.triwulan), (2026, 3));
        assert_eq!(turunan.iuran_rp, 50_000);
        assert_eq!(turunan.biaya_om_rp, 30_000);
        assert_eq!(turunan.jumlah_pembayar, 1);
        // Riwayat: sistem, kinerja, kualitas tambah, kualitas hapus, sumber.
        assert_eq!(akhir.riwayat.len(), 5);
        assert_eq!(
            store
                .simamad_objek_network("sumber_air", akhir.sumber_air[0].id)
                .await
                .unwrap(),
            Some(unit)
        );
    }
}
