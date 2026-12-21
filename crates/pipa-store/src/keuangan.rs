//! Keuangan KPSPAM per unit: tarif berversi, bacaan meter, tagihan,
//! pembayaran + kwitansi, alokasi, buku kas, dan laporan.
//!
//! Aturan hitung murni ada di `pipa_core::keuangan`. Pemanggil (pipa-api)
//! wajib memeriksa izin dan scope unit sebelum memanggil fungsi di sini;
//! modul ini tidak tahu peran. Semua uang integer rupiah, volume integer m3.
//! Tidak ada hapus permanen: pembatalan dan void selalu beralasan tercatat.

use std::collections::{HashMap, HashSet};

use pipa_core::keuangan::{
    alasan_anomali, alokasi_pembayaran, geser_periode, hitung_tagihan, kolektibilitas_persen_x10,
    nomor_kwitansi, parse_csv_bacaan, status_tagihan, tanggal_jatuh_tempo,
    validasi_kategori_kas_manual, validasi_metode, validasi_periode, validasi_stand,
    validasi_tanggal, validasi_tarif, Tarif,
};
use pipa_core::GolonganTarif;
use serde::Serialize;
use sqlx::{Postgres, Row, Transaction};

use crate::{Store, StoreError};

fn aturan<T>(pesan: impl Into<String>) -> Result<T, StoreError> {
    Err(StoreError::Aturan(pesan.into()))
}
fn konflik<T>(pesan: impl Into<String>) -> Result<T, StoreError> {
    Err(StoreError::Konflik(pesan.into()))
}

#[derive(Debug, Clone, Serialize)]
pub struct TarifRow {
    pub id: i64,
    pub network_id: i64,
    #[serde(flatten)]
    pub tarif: Tarif,
    pub dibuat_oleh: String,
    pub dibuat_pada: String,
}

const TARIF_COLS: &str =
    "id, network_id, golongan_tarif, berlaku_mulai, abonemen_rp, batas_blok1_m3, \
    tarif_blok1_rp_per_m3, tarif_blok2_rp_per_m3, pemakaian_minimum_m3, denda_jenis, denda_nilai, \
    tanggal_jatuh_tempo::bigint AS tanggal_jatuh_tempo, dibuat_oleh, \
    to_char(dibuat_pada, 'YYYY-MM-DD HH24:MI') AS dibuat_pada";

fn tarif_row(r: &sqlx::postgres::PgRow) -> TarifRow {
    TarifRow {
        id: r.get("id"),
        network_id: r.get("network_id"),
        tarif: Tarif {
            golongan_tarif: r.get("golongan_tarif"),
            berlaku_mulai: r.get("berlaku_mulai"),
            abonemen_rp: r.get("abonemen_rp"),
            batas_blok1_m3: r.get("batas_blok1_m3"),
            tarif_blok1_rp_per_m3: r.get("tarif_blok1_rp_per_m3"),
            tarif_blok2_rp_per_m3: r.get("tarif_blok2_rp_per_m3"),
            pemakaian_minimum_m3: r.get("pemakaian_minimum_m3"),
            denda_jenis: r.get("denda_jenis"),
            denda_nilai: r.get("denda_nilai"),
            tanggal_jatuh_tempo: r.get("tanggal_jatuh_tempo"),
        },
        dibuat_oleh: r.get("dibuat_oleh"),
        dibuat_pada: r.get("dibuat_pada"),
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct BacaanRow {
    pub pelanggan_id: i64,
    pub nama: String,
    pub dusun: Option<String>,
    pub golongan_tarif: String,
    pub nomor_meter: Option<String>,
    pub bacaan_id: Option<i64>,
    /// Stand awal yang dipakai: bacaan periode ini, atau stand akhir bacaan
    /// sebelumnya, atau 0 untuk bacaan pertama (boleh diganti manual).
    pub stand_awal: i64,
    pub ada_bacaan_sebelumnya: bool,
    pub stand_akhir: Option<i64>,
    pub pemakaian_m3: Option<i64>,
    pub pemakaian_sebelumnya_m3: Option<i64>,
    /// belum_dibaca / tercatat / anomali; tanpa_meter untuk pelanggan tanpa meter.
    pub status: String,
    pub anomali_alasan: Option<String>,
    pub catatan: Option<String>,
    pub petugas: Option<String>,
    pub dicatat_pada: Option<String>,
    pub koreksi_alasan: Option<String>,
    pub dikoreksi_oleh: Option<String>,
    pub dikoreksi_pada: Option<String>,
    pub tagihan_sudah_terbit: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct TagihanRow {
    pub id: i64,
    pub network_id: i64,
    pub pelanggan_id: i64,
    pub nama: String,
    pub dusun: Option<String>,
    pub nomor_meter: Option<String>,
    pub periode: String,
    pub tarif_id: i64,
    pub bacaan_id: Option<i64>,
    pub golongan_tarif: String,
    pub pemakaian_m3: i64,
    pub pemakaian_ditagih_m3: i64,
    pub abonemen_rp: i64,
    pub blok1_m3: i64,
    pub tarif_blok1_rp_per_m3: i64,
    pub blok1_rp: i64,
    pub blok2_m3: i64,
    pub tarif_blok2_rp_per_m3: i64,
    pub blok2_rp: i64,
    pub denda_jenis: String,
    pub denda_nilai: i64,
    pub denda_rp: i64,
    pub denda_dikenai_pada: Option<String>,
    pub tanggal_jatuh_tempo: String,
    pub total_rp: i64,
    pub terbayar_rp: i64,
    pub sisa_rp: i64,
    pub status: String,
    pub diterbitkan_oleh: String,
    pub diterbitkan_pada: String,
    pub batal_alasan: Option<String>,
    pub dibatalkan_oleh: Option<String>,
    pub dibatalkan_pada: Option<String>,
}

const TAGIHAN_SELECT: &str = "SELECT t.id, t.network_id, t.pelanggan_id, p.nama, \
    COALESCE(p.dusun, du.nama) AS dusun, p.nomor_meter, t.periode, t.tarif_id, t.bacaan_id, \
    t.golongan_tarif, t.pemakaian_m3, t.pemakaian_ditagih_m3, t.abonemen_rp, t.blok1_m3, \
    t.tarif_blok1_rp_per_m3, t.blok1_rp, t.blok2_m3, t.tarif_blok2_rp_per_m3, t.blok2_rp, \
    t.denda_jenis, t.denda_nilai, t.denda_rp, \
    to_char(t.denda_dikenai_pada, 'YYYY-MM-DD HH24:MI') AS denda_dikenai_pada, \
    to_char(t.tanggal_jatuh_tempo, 'YYYY-MM-DD') AS tanggal_jatuh_tempo, \
    t.total_rp, t.terbayar_rp, (t.total_rp - t.terbayar_rp) AS sisa_rp, t.status, \
    t.diterbitkan_oleh, to_char(t.diterbitkan_pada, 'YYYY-MM-DD HH24:MI') AS diterbitkan_pada, \
    t.batal_alasan, t.dibatalkan_oleh, \
    to_char(t.dibatalkan_pada, 'YYYY-MM-DD HH24:MI') AS dibatalkan_pada \
    FROM keuangan_tagihan t \
    JOIN pelanggan p ON p.id = t.pelanggan_id \
    JOIN features f ON f.id = p.sr_feature_id \
    LEFT JOIN dusun du ON du.id = f.dusun_id";

fn tagihan_row(r: &sqlx::postgres::PgRow) -> TagihanRow {
    TagihanRow {
        id: r.get("id"),
        network_id: r.get("network_id"),
        pelanggan_id: r.get("pelanggan_id"),
        nama: r.get("nama"),
        dusun: r.get("dusun"),
        nomor_meter: r.get("nomor_meter"),
        periode: r.get("periode"),
        tarif_id: r.get("tarif_id"),
        bacaan_id: r.get("bacaan_id"),
        golongan_tarif: r.get("golongan_tarif"),
        pemakaian_m3: r.get("pemakaian_m3"),
        pemakaian_ditagih_m3: r.get("pemakaian_ditagih_m3"),
        abonemen_rp: r.get("abonemen_rp"),
        blok1_m3: r.get("blok1_m3"),
        tarif_blok1_rp_per_m3: r.get("tarif_blok1_rp_per_m3"),
        blok1_rp: r.get("blok1_rp"),
        blok2_m3: r.get("blok2_m3"),
        tarif_blok2_rp_per_m3: r.get("tarif_blok2_rp_per_m3"),
        blok2_rp: r.get("blok2_rp"),
        denda_jenis: r.get("denda_jenis"),
        denda_nilai: r.get("denda_nilai"),
        denda_rp: r.get("denda_rp"),
        denda_dikenai_pada: r.get("denda_dikenai_pada"),
        tanggal_jatuh_tempo: r.get("tanggal_jatuh_tempo"),
        total_rp: r.get("total_rp"),
        terbayar_rp: r.get("terbayar_rp"),
        sisa_rp: r.get("sisa_rp"),
        status: r.get("status"),
        diterbitkan_oleh: r.get("diterbitkan_oleh"),
        diterbitkan_pada: r.get("diterbitkan_pada"),
        batal_alasan: r.get("batal_alasan"),
        dibatalkan_oleh: r.get("dibatalkan_oleh"),
        dibatalkan_pada: r.get("dibatalkan_pada"),
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct AlokasiRow {
    pub id: i64,
    pub pembayaran_id: i64,
    pub tagihan_id: i64,
    pub nomor_kwitansi: String,
    pub tanggal_pembayaran: String,
    pub periode_tagihan: String,
    pub jumlah_rp: i64,
    pub status: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct TagihanDetail {
    #[serde(flatten)]
    pub tagihan: TagihanRow,
    pub alokasi: Vec<AlokasiRow>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PembayaranRow {
    pub id: i64,
    pub network_id: i64,
    pub network_nama: String,
    pub pelanggan_id: i64,
    pub nama: String,
    pub dusun: Option<String>,
    pub nomor_meter: Option<String>,
    pub tanggal: String,
    pub jumlah_rp: i64,
    pub metode: String,
    pub penerima: Option<String>,
    pub dicatat_oleh: String,
    pub dicatat_pada: String,
    pub nomor_kwitansi: String,
    pub sisa_kredit_rp: i64,
    pub void_alasan: Option<String>,
    pub divoid_oleh: Option<String>,
    pub divoid_pada: Option<String>,
}

const PEMBAYARAN_SELECT: &str =
    "SELECT b.id, b.network_id, n.nama AS network_nama, b.pelanggan_id, \
    p.nama, COALESCE(p.dusun, du.nama) AS dusun, p.nomor_meter, \
    to_char(b.tanggal, 'YYYY-MM-DD') AS tanggal, b.jumlah_rp, b.metode, b.penerima, \
    b.dicatat_oleh, to_char(b.dicatat_pada, 'YYYY-MM-DD HH24:MI') AS dicatat_pada, \
    b.nomor_kwitansi, b.sisa_kredit_rp, b.void_alasan, b.divoid_oleh, \
    to_char(b.divoid_pada, 'YYYY-MM-DD HH24:MI') AS divoid_pada \
    FROM keuangan_pembayaran b \
    JOIN networks n ON n.id = b.network_id \
    JOIN pelanggan p ON p.id = b.pelanggan_id \
    JOIN features f ON f.id = p.sr_feature_id \
    LEFT JOIN dusun du ON du.id = f.dusun_id";

fn pembayaran_row(r: &sqlx::postgres::PgRow) -> PembayaranRow {
    PembayaranRow {
        id: r.get("id"),
        network_id: r.get("network_id"),
        network_nama: r.get("network_nama"),
        pelanggan_id: r.get("pelanggan_id"),
        nama: r.get("nama"),
        dusun: r.get("dusun"),
        nomor_meter: r.get("nomor_meter"),
        tanggal: r.get("tanggal"),
        jumlah_rp: r.get("jumlah_rp"),
        metode: r.get("metode"),
        penerima: r.get("penerima"),
        dicatat_oleh: r.get("dicatat_oleh"),
        dicatat_pada: r.get("dicatat_pada"),
        nomor_kwitansi: r.get("nomor_kwitansi"),
        sisa_kredit_rp: r.get("sisa_kredit_rp"),
        void_alasan: r.get("void_alasan"),
        divoid_oleh: r.get("divoid_oleh"),
        divoid_pada: r.get("divoid_pada"),
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct PembayaranDetail {
    #[serde(flatten)]
    pub pembayaran: PembayaranRow,
    pub alokasi: Vec<AlokasiRow>,
}

#[derive(Debug, Clone, Serialize)]
pub struct KasRow {
    pub id: i64,
    pub network_id: i64,
    pub tanggal: String,
    pub jenis: String,
    pub kategori: String,
    pub jumlah_rp: i64,
    pub keterangan: String,
    pub pembayaran_id: Option<i64>,
    pub nomor_kwitansi: Option<String>,
    pub dibuat_oleh: String,
    pub dibuat_pada: String,
    pub void_alasan: Option<String>,
    pub divoid_oleh: Option<String>,
    pub divoid_pada: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PelangganKeuangan {
    pub id: i64,
    pub nama: String,
    pub dusun: Option<String>,
    pub golongan_tarif: String,
    pub status: String,
    pub nomor_meter: Option<String>,
    /// Sisa semua tagihan aktif belum lunas pelanggan ini di unit ini.
    pub sisa_tagihan_rp: i64,
    pub saldo_kredit_rp: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct PratinjauTagihanRow {
    pub pelanggan_id: i64,
    pub nama: String,
    pub dusun: Option<String>,
    pub golongan_tarif: String,
    pub nomor_meter: Option<String>,
    /// siap / dilewati
    pub status: String,
    pub alasan: Option<String>,
    pub tarif_id: Option<i64>,
    pub bacaan_id: Option<i64>,
    pub pemakaian_m3: Option<i64>,
    pub pemakaian_ditagih_m3: Option<i64>,
    pub abonemen_rp: Option<i64>,
    pub blok1_m3: Option<i64>,
    pub blok1_rp: Option<i64>,
    pub blok2_m3: Option<i64>,
    pub blok2_rp: Option<i64>,
    pub total_rp: Option<i64>,
    pub saldo_kredit_rp: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct HasilTerbitTagihan {
    pub diterbitkan: Vec<TagihanRow>,
    pub dilewati: Vec<PratinjauTagihanRow>,
    pub total_diterbitkan_rp: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct HasilBarisBacaanCsv {
    pub nomor_baris: usize,
    pub nomor_meter: Option<String>,
    pub nama: Option<String>,
    pub stand_akhir: Option<i64>,
    pub pelanggan_id: Option<i64>,
    pub valid: bool,
    pub alasan: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct TunggakanRow {
    pub pelanggan_id: i64,
    pub nama: String,
    pub dusun: Option<String>,
    pub periode_tertertua: String,
    pub jumlah_rp: i64,
    pub bulan_menunggak: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct TunggakanDusun {
    pub dusun: String,
    pub pelanggan: i64,
    pub jumlah_rp: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct KasBulan {
    pub periode: String,
    pub masuk_rp: i64,
    pub keluar_rp: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct LaporanBulan {
    pub periode: String,
    pub diterbitkan_rp: i64,
    /// Alokasi aktif ke tagihan periode ini, kapan pun dibayar.
    pub terbayar_rp: i64,
    /// Pembayaran yang diterima pada bulan ini (tanggal pembayaran).
    pub pembayaran_diterima_rp: i64,
    pub kolektibilitas_persen_x10: Option<i64>,
    /// Sisa tagihan aktif periode sampai bulan ini.
    pub tunggakan_akhir_rp: i64,
    pub kas_masuk_rp: i64,
    pub kas_keluar_rp: i64,
    pub saldo_kas_akhir_rp: i64,
    pub total_pemakaian_m3: i64,
    pub pelanggan_tertagih: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct RingkasanKeuangan {
    pub periode: String,
    pub laporan: LaporanBulan,
    /// Sisa tagihan aktif periode sebelum periode terpilih.
    pub tunggakan_total_rp: i64,
    /// Sisa semua tagihan aktif belum lunas termasuk periode terpilih.
    pub total_belum_lunas_rp: i64,
    pub saldo_kas_rp: i64,
    pub grafik_kas_6_bulan: Vec<KasBulan>,
    pub tunggakan: Vec<TunggakanRow>,
    pub tunggakan_per_dusun: Vec<TunggakanDusun>,
}

/// Hitung ulang terbayar dan status satu tagihan dari alokasi aktifnya.
/// Tagihan batal tidak disentuh selain terbayar-nya dinolkan pemanggil.
async fn hitung_ulang_tagihan(
    tx: &mut Transaction<'_, Postgres>,
    tagihan_id: i64,
) -> Result<(), StoreError> {
    let row = sqlx::query(
        "SELECT t.total_rp, t.status, COALESCE(SUM(a.jumlah_rp) FILTER (WHERE a.status = 'aktif'), 0)::bigint AS terbayar \
         FROM keuangan_tagihan t LEFT JOIN keuangan_alokasi a ON a.tagihan_id = t.id \
         WHERE t.id = $1 GROUP BY t.id",
    )
    .bind(tagihan_id)
    .fetch_one(&mut **tx)
    .await?;
    let total: i64 = row.get("total_rp");
    let status_lama: String = row.get("status");
    let terbayar: i64 = row.get("terbayar");
    if status_lama == "batal" {
        return Ok(());
    }
    sqlx::query("UPDATE keuangan_tagihan SET terbayar_rp = $2, status = $3 WHERE id = $1")
        .bind(tagihan_id)
        .bind(terbayar.min(total))
        .bind(status_tagihan(total, terbayar))
        .execute(&mut **tx)
        .await?;
    Ok(())
}

/// Pakai saldo kredit pelanggan ke tagihan belum lunas tertua. Dipanggil
/// sesudah tagihan baru terbit atau tagihan pengganti diterbitkan.
async fn pakai_saldo_kredit(
    tx: &mut Transaction<'_, Postgres>,
    network_id: i64,
    pelanggan_id: i64,
) -> Result<(), StoreError> {
    let kredit: Vec<(i64, i64)> = sqlx::query(
        "SELECT id, sisa_kredit_rp FROM keuangan_pembayaran \
         WHERE network_id = $1 AND pelanggan_id = $2 AND divoid_pada IS NULL AND sisa_kredit_rp > 0 \
         ORDER BY tanggal, id FOR UPDATE",
    )
    .bind(network_id)
    .bind(pelanggan_id)
    .fetch_all(&mut **tx)
    .await?
    .iter()
    .map(|r| (r.get("id"), r.get("sisa_kredit_rp")))
    .collect();
    if kredit.is_empty() {
        return Ok(());
    }
    let tagihan: Vec<(i64, i64)> = sqlx::query(
        "SELECT id, (total_rp - terbayar_rp) AS sisa FROM keuangan_tagihan \
         WHERE network_id = $1 AND pelanggan_id = $2 AND status IN ('belum_bayar', 'sebagian') \
           AND total_rp > terbayar_rp \
         ORDER BY periode, id FOR UPDATE",
    )
    .bind(network_id)
    .bind(pelanggan_id)
    .fetch_all(&mut **tx)
    .await?
    .iter()
    .map(|r| (r.get("id"), r.get("sisa")))
    .collect();
    let mut sisa_tagihan: Vec<(i64, i64)> = tagihan;
    let mut tersentuh: Vec<i64> = Vec::new();
    for (pembayaran_id, jumlah) in kredit {
        let (alokasi, sisa_kredit) = alokasi_pembayaran(jumlah, &sisa_tagihan);
        for a in &alokasi {
            sqlx::query(
                "INSERT INTO keuangan_alokasi (pembayaran_id, tagihan_id, jumlah_rp) VALUES ($1, $2, $3) \
                 ON CONFLICT (pembayaran_id, tagihan_id) WHERE status = 'aktif' \
                 DO UPDATE SET jumlah_rp = keuangan_alokasi.jumlah_rp + EXCLUDED.jumlah_rp",
            )
            .bind(pembayaran_id)
            .bind(a.tagihan_id)
            .bind(a.jumlah_rp)
            .execute(&mut **tx)
            .await?;
            if let Some(s) = sisa_tagihan.iter_mut().find(|(id, _)| *id == a.tagihan_id) {
                s.1 -= a.jumlah_rp;
            }
            tersentuh.push(a.tagihan_id);
        }
        sqlx::query("UPDATE keuangan_pembayaran SET sisa_kredit_rp = $2 WHERE id = $1")
            .bind(pembayaran_id)
            .bind(sisa_kredit)
            .execute(&mut **tx)
            .await?;
    }
    tersentuh.sort_unstable();
    tersentuh.dedup();
    for id in tersentuh {
        hitung_ulang_tagihan(tx, id).await?;
    }
    Ok(())
}

impl Store {
    /// network_id pemilik satu objek keuangan, untuk pemeriksaan scope 404.
    pub async fn keuangan_objek_network(
        &self,
        jenis: &str,
        id: i64,
    ) -> Result<Option<i64>, StoreError> {
        let tabel = match jenis {
            "tagihan" => "keuangan_tagihan",
            "pembayaran" => "keuangan_pembayaran",
            "kas" => "keuangan_kas",
            _ => return Ok(None),
        };
        let network_id: Option<i64> =
            sqlx::query_scalar(&format!("SELECT network_id FROM {tabel} WHERE id = $1"))
                .bind(id)
                .fetch_optional(&self.pool)
                .await?;
        Ok(network_id)
    }

    /// Kenai denda sekali pada tagihan unit yang sudah lewat jatuh tempo dan
    /// belum lunas. Idempoten; dipanggil malas saat data keuangan diakses.
    /// Mengembalikan jumlah tagihan yang baru dikenai denda.
    pub async fn keuangan_kenai_denda(&self, network_id: i64) -> Result<i64, StoreError> {
        let hasil = sqlx::query(
            "UPDATE keuangan_tagihan SET \
                 denda_rp = CASE denda_jenis \
                     WHEN 'tetap' THEN denda_nilai \
                     WHEN 'persen' THEN (abonemen_rp + blok1_rp + blok2_rp) * denda_nilai / 100 \
                     ELSE 0 END, \
                 total_rp = abonemen_rp + blok1_rp + blok2_rp + CASE denda_jenis \
                     WHEN 'tetap' THEN denda_nilai \
                     WHEN 'persen' THEN (abonemen_rp + blok1_rp + blok2_rp) * denda_nilai / 100 \
                     ELSE 0 END, \
                 denda_dikenai_pada = now() \
             WHERE network_id = $1 AND status IN ('belum_bayar', 'sebagian') \
               AND denda_dikenai_pada IS NULL AND tanggal_jatuh_tempo < CURRENT_DATE",
        )
        .bind(network_id)
        .execute(&self.pool)
        .await?;
        Ok(hasil.rows_affected() as i64)
    }

    // --- Tarif ---

    /// Riwayat semua versi tarif unit dan tarif yang berlaku pada periode.
    pub async fn keuangan_tarif(
        &self,
        network_id: i64,
        periode: &str,
    ) -> Result<(Vec<TarifRow>, Vec<TarifRow>), StoreError> {
        let periode = validasi_periode(periode).map_err(StoreError::Aturan)?;
        let riwayat: Vec<TarifRow> = sqlx::query(&format!(
            "SELECT {TARIF_COLS} FROM keuangan_tarif WHERE network_id = $1 \
             ORDER BY golongan_tarif, berlaku_mulai DESC, id DESC"
        ))
        .bind(network_id)
        .fetch_all(&self.pool)
        .await?
        .iter()
        .map(tarif_row)
        .collect();
        let berlaku: Vec<TarifRow> = sqlx::query(&format!(
            "SELECT {TARIF_COLS} FROM ( \
                 SELECT DISTINCT ON (golongan_tarif) * FROM keuangan_tarif \
                 WHERE network_id = $1 AND berlaku_mulai <= $2 \
                 ORDER BY golongan_tarif, berlaku_mulai DESC, id DESC \
             ) t ORDER BY golongan_tarif"
        ))
        .bind(network_id)
        .bind(&periode)
        .fetch_all(&self.pool)
        .await?
        .iter()
        .map(tarif_row)
        .collect();
        Ok((riwayat, berlaku))
    }

    /// Tambah versi tarif baru. Baris lama tidak diubah; nilai awal kosong
    /// karena tidak ada tarif yang di-seed.
    pub async fn keuangan_tarif_tambah(
        &self,
        network_id: i64,
        tarif: &Tarif,
        oleh: &str,
    ) -> Result<TarifRow, StoreError> {
        let t = validasi_tarif(tarif).map_err(StoreError::Aturan)?;
        let row = sqlx::query(&format!(
            "INSERT INTO keuangan_tarif (network_id, golongan_tarif, berlaku_mulai, abonemen_rp, \
                 batas_blok1_m3, tarif_blok1_rp_per_m3, tarif_blok2_rp_per_m3, pemakaian_minimum_m3, \
                 denda_jenis, denda_nilai, tanggal_jatuh_tempo, dibuat_oleh) \
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING {TARIF_COLS}"
        ))
        .bind(network_id)
        .bind(&t.golongan_tarif)
        .bind(&t.berlaku_mulai)
        .bind(t.abonemen_rp)
        .bind(t.batas_blok1_m3)
        .bind(t.tarif_blok1_rp_per_m3)
        .bind(t.tarif_blok2_rp_per_m3)
        .bind(t.pemakaian_minimum_m3)
        .bind(&t.denda_jenis)
        .bind(t.denda_nilai)
        .bind(t.tanggal_jatuh_tempo as i32)
        .bind(oleh)
        .fetch_one(&self.pool)
        .await?;
        Ok(tarif_row(&row))
    }

    // --- Bacaan meter ---

    /// Semua pelanggan aktif unit untuk satu periode, termasuk yang belum
    /// dibaca dan yang tanpa nomor meter.
    pub async fn keuangan_bacaan_daftar(
        &self,
        network_id: i64,
        periode: &str,
    ) -> Result<Vec<BacaanRow>, StoreError> {
        let periode = validasi_periode(periode).map_err(StoreError::Aturan)?;
        let rows = sqlx::query(
            "SELECT p.id AS pelanggan_id, p.nama, COALESCE(p.dusun, du.nama) AS dusun, \
                 p.golongan_tarif, p.nomor_meter, b.id AS bacaan_id, \
                 COALESCE(b.stand_awal, prev.stand_akhir, 0) AS stand_awal, \
                 (prev.id IS NOT NULL) AS ada_sebelumnya, \
                 b.stand_akhir, b.pemakaian_m3, prev.pemakaian_m3 AS pemakaian_sebelumnya, \
                 b.status, b.anomali_alasan, b.catatan, b.petugas, \
                 to_char(b.dicatat_pada, 'YYYY-MM-DD HH24:MI') AS dicatat_pada, \
                 b.koreksi_alasan, b.dikoreksi_oleh, \
                 to_char(b.dikoreksi_pada, 'YYYY-MM-DD HH24:MI') AS dikoreksi_pada, \
                 EXISTS (SELECT 1 FROM keuangan_tagihan t WHERE t.network_id = $1 \
                     AND t.pelanggan_id = p.id AND t.periode = $2 AND t.status <> 'batal') AS tagihan_terbit \
             FROM pelanggan p \
             JOIN features f ON f.id = p.sr_feature_id \
             LEFT JOIN dusun du ON du.id = f.dusun_id \
             LEFT JOIN keuangan_bacaan b \
                 ON b.network_id = $1 AND b.pelanggan_id = p.id AND b.periode = $2 \
             LEFT JOIN LATERAL ( \
                 SELECT id, stand_akhir, pemakaian_m3 FROM keuangan_bacaan \
                 WHERE network_id = $1 AND pelanggan_id = p.id AND periode < $2 \
                   AND stand_akhir IS NOT NULL \
                 ORDER BY periode DESC LIMIT 1 \
             ) prev ON true \
             WHERE f.network_id = $1 AND p.status = 'aktif' \
             ORDER BY p.nama, p.id",
        )
        .bind(network_id)
        .bind(&periode)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows
            .iter()
            .map(|r| {
                let nomor_meter: Option<String> = r.get("nomor_meter");
                let status_bacaan: Option<String> = r.get("status");
                BacaanRow {
                    pelanggan_id: r.get("pelanggan_id"),
                    nama: r.get("nama"),
                    dusun: r.get("dusun"),
                    golongan_tarif: r.get("golongan_tarif"),
                    status: if nomor_meter.is_none() {
                        "tanpa_meter".to_string()
                    } else {
                        status_bacaan.unwrap_or_else(|| "belum_dibaca".to_string())
                    },
                    nomor_meter,
                    bacaan_id: r.get("bacaan_id"),
                    stand_awal: r.get("stand_awal"),
                    ada_bacaan_sebelumnya: r.get("ada_sebelumnya"),
                    stand_akhir: r.get("stand_akhir"),
                    pemakaian_m3: r.get("pemakaian_m3"),
                    pemakaian_sebelumnya_m3: r.get("pemakaian_sebelumnya"),
                    anomali_alasan: r.get("anomali_alasan"),
                    catatan: r.get("catatan"),
                    petugas: r.get("petugas"),
                    dicatat_pada: r.get("dicatat_pada"),
                    koreksi_alasan: r.get("koreksi_alasan"),
                    dikoreksi_oleh: r.get("dikoreksi_oleh"),
                    dikoreksi_pada: r.get("dikoreksi_pada"),
                    tagihan_sudah_terbit: r.get("tagihan_terbit"),
                }
            })
            .collect())
    }

    /// Simpan atau koreksi satu bacaan. Stand akhir di bawah stand awal
    /// ditolak; mengubah bacaan tercatat wajib beralasan koreksi; bacaan yang
    /// tagihannya sudah terbit terkunci sampai tagihan dibatalkan.
    #[allow(clippy::too_many_arguments)]
    pub async fn keuangan_bacaan_simpan(
        &self,
        network_id: i64,
        pelanggan_id: i64,
        periode: &str,
        stand_awal_input: Option<i64>,
        stand_akhir: i64,
        catatan: Option<&str>,
        petugas: Option<&str>,
        koreksi_alasan: Option<&str>,
        oleh: &str,
    ) -> Result<BacaanRow, StoreError> {
        let periode = validasi_periode(periode).map_err(StoreError::Aturan)?;
        validasi_stand("stand_akhir", stand_akhir).map_err(StoreError::Aturan)?;
        if let Some(awal) = stand_awal_input {
            validasi_stand("stand_awal", awal).map_err(StoreError::Aturan)?;
        }
        let mut tx = self.pool.begin().await?;
        let pelanggan = sqlx::query(
            "SELECT p.nama, p.nomor_meter, p.status FROM pelanggan p \
             JOIN features f ON f.id = p.sr_feature_id \
             WHERE p.id = $1 AND f.network_id = $2",
        )
        .bind(pelanggan_id)
        .bind(network_id)
        .fetch_optional(&mut *tx)
        .await?;
        let Some(pelanggan) = pelanggan else {
            return aturan("pelanggan tidak ditemukan di unit ini");
        };
        if pelanggan.get::<String, _>("status") != "aktif" {
            return aturan("pelanggan tidak aktif, bacaan tidak dicatat");
        }
        if pelanggan.get::<Option<String>, _>("nomor_meter").is_none() {
            return aturan(
                "pelanggan tanpa nomor meter tidak punya bacaan; tagihannya iuran tetap",
            );
        }
        let tagihan_terbit: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM keuangan_tagihan WHERE network_id = $1 \
             AND pelanggan_id = $2 AND periode = $3 AND status <> 'batal')",
        )
        .bind(network_id)
        .bind(pelanggan_id)
        .bind(&periode)
        .fetch_one(&mut *tx)
        .await?;
        if tagihan_terbit {
            return konflik(
                "tagihan periode ini sudah terbit; batalkan tagihan dulu untuk mengoreksi bacaan",
            );
        }
        let prev = sqlx::query(
            "SELECT stand_akhir, pemakaian_m3 FROM keuangan_bacaan \
             WHERE network_id = $1 AND pelanggan_id = $2 AND periode < $3 AND stand_akhir IS NOT NULL \
             ORDER BY periode DESC LIMIT 1",
        )
        .bind(network_id)
        .bind(pelanggan_id)
        .bind(&periode)
        .fetch_optional(&mut *tx)
        .await?;
        let existing = sqlx::query(
            "SELECT id, stand_awal, stand_akhir FROM keuangan_bacaan \
             WHERE network_id = $1 AND pelanggan_id = $2 AND periode = $3 FOR UPDATE",
        )
        .bind(network_id)
        .bind(pelanggan_id)
        .bind(&periode)
        .fetch_optional(&mut *tx)
        .await?;
        let stand_awal = if let Some(prev) = &prev {
            let awal: i64 = prev.get("stand_akhir");
            if let Some(input) = stand_awal_input {
                if input != awal {
                    return aturan(format!(
                        "stand_awal mengikuti stand akhir bacaan sebelumnya ({awal}), tidak bisa diganti"
                    ));
                }
            }
            awal
        } else if let Some(existing) = &existing {
            existing.get("stand_awal")
        } else {
            match stand_awal_input {
                Some(awal) => awal,
                None => {
                    return aturan(
                        "bacaan pertama: stand_awal wajib diisi manual (stand meter saat mulai dicatat)",
                    )
                }
            }
        };
        if stand_akhir < stand_awal {
            return aturan(format!(
                "stand_akhir ({stand_akhir}) lebih kecil dari stand_awal ({stand_awal}); periksa meter, lalu catat koreksi beralasan bila stand sebelumnya salah"
            ));
        }
        let pemakaian = stand_akhir - stand_awal;
        let pemakaian_sebelumnya: Option<i64> = prev.as_ref().and_then(|p| p.get("pemakaian_m3"));
        let anomali = alasan_anomali(pemakaian, pemakaian_sebelumnya);
        let status = if anomali.is_empty() {
            "tercatat"
        } else {
            "anomali"
        };
        let anomali_alasan = if anomali.is_empty() {
            None
        } else {
            Some(anomali.join("; "))
        };
        let petugas_nama = petugas
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(oleh);
        let catatan_bersih = catatan.map(str::trim).filter(|s| !s.is_empty());
        match existing {
            None => {
                sqlx::query(
                    "INSERT INTO keuangan_bacaan (network_id, pelanggan_id, periode, stand_awal, stand_akhir, \
                         pemakaian_m3, status, anomali_alasan, catatan, petugas, dicatat_pada, dibuat_oleh) \
                     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now(),$11)",
                )
                .bind(network_id)
                .bind(pelanggan_id)
                .bind(&periode)
                .bind(stand_awal)
                .bind(stand_akhir)
                .bind(pemakaian)
                .bind(status)
                .bind(&anomali_alasan)
                .bind(catatan_bersih)
                .bind(petugas_nama)
                .bind(oleh)
                .execute(&mut *tx)
                .await?;
            }
            Some(existing) => {
                let id: i64 = existing.get("id");
                let akhir_lama: Option<i64> = existing.get("stand_akhir");
                let berubah = akhir_lama.is_some_and(|lama| lama != stand_akhir);
                let alasan = koreksi_alasan.map(str::trim).filter(|s| !s.is_empty());
                if berubah && alasan.is_none() {
                    return aturan(
                        "mengubah bacaan yang sudah tercatat wajib menyertakan alasan koreksi",
                    );
                }
                sqlx::query(
                    "UPDATE keuangan_bacaan SET stand_awal = $2, stand_akhir = $3, pemakaian_m3 = $4, \
                         status = $5, anomali_alasan = $6, catatan = $7, petugas = $8, dicatat_pada = now(), \
                         koreksi_alasan = CASE WHEN $9 THEN $10 ELSE koreksi_alasan END, \
                         stand_akhir_sebelum = CASE WHEN $9 THEN $11 ELSE stand_akhir_sebelum END, \
                         dikoreksi_oleh = CASE WHEN $9 THEN $12 ELSE dikoreksi_oleh END, \
                         dikoreksi_pada = CASE WHEN $9 THEN now() ELSE dikoreksi_pada END \
                     WHERE id = $1",
                )
                .bind(id)
                .bind(stand_awal)
                .bind(stand_akhir)
                .bind(pemakaian)
                .bind(status)
                .bind(&anomali_alasan)
                .bind(catatan_bersih)
                .bind(petugas_nama)
                .bind(berubah)
                .bind(alasan)
                .bind(akhir_lama)
                .bind(oleh)
                .execute(&mut *tx)
                .await?;
            }
        }
        tx.commit().await?;
        let daftar = self.keuangan_bacaan_daftar(network_id, &periode).await?;
        daftar
            .into_iter()
            .find(|b| b.pelanggan_id == pelanggan_id)
            .ok_or_else(|| StoreError::Data("bacaan hilang sesaat setelah disimpan".into()))
    }

    /// Pratinjau impor CSV bacaan: cocokkan nomor meter (utama) atau nama
    /// persis yang unik di unit, periksa stand terhadap stand awal.
    pub async fn keuangan_bacaan_impor_pratinjau(
        &self,
        network_id: i64,
        periode: &str,
        csv: &str,
    ) -> Result<Vec<HasilBarisBacaanCsv>, StoreError> {
        let periode = validasi_periode(periode).map_err(StoreError::Aturan)?;
        let baris_csv = parse_csv_bacaan(csv).map_err(StoreError::Aturan)?;
        let daftar = self.keuangan_bacaan_daftar(network_id, &periode).await?;
        let mut meter_terlihat: HashSet<String> = HashSet::new();
        let mut hasil = Vec::new();
        for baris in baris_csv {
            let mut alasan = baris.alasan.clone();
            let mut pelanggan_id = None;
            if let Some(meter) = &baris.nomor_meter {
                if !meter_terlihat.insert(meter.clone()) {
                    alasan.push(format!(
                        "nomor meter {meter} muncul lebih dari sekali di berkas"
                    ));
                }
            }
            let cocok: Vec<&BacaanRow> = if let Some(meter) = &baris.nomor_meter {
                daftar
                    .iter()
                    .filter(|b| b.nomor_meter.as_deref() == Some(meter.as_str()))
                    .collect()
            } else if let Some(nama) = &baris.nama {
                daftar
                    .iter()
                    .filter(|b| b.nama.eq_ignore_ascii_case(nama))
                    .collect()
            } else {
                Vec::new()
            };
            match cocok.len() {
                0 => {
                    if alasan.is_empty() || baris.nomor_meter.is_some() || baris.nama.is_some() {
                        alasan.push(
                            "pelanggan tidak ditemukan di unit ini (periksa nomor meter/nama)"
                                .into(),
                        );
                    }
                }
                1 => {
                    let b = cocok[0];
                    pelanggan_id = Some(b.pelanggan_id);
                    if b.nomor_meter.is_none() {
                        alasan.push("pelanggan tanpa nomor meter tidak punya bacaan".into());
                    }
                    if b.tagihan_sudah_terbit {
                        alasan.push("tagihan periode ini sudah terbit".into());
                    }
                    if let Some(akhir) = baris.stand_akhir {
                        if akhir < b.stand_awal {
                            alasan.push(format!(
                                "stand_akhir ({akhir}) lebih kecil dari stand_awal ({})",
                                b.stand_awal
                            ));
                        }
                        if let Some(lama) = b.stand_akhir {
                            if lama != akhir {
                                alasan.push(
                                    "bacaan sudah tercatat dengan nilai lain; koreksi lewat daftar bacaan beralasan"
                                        .into(),
                                );
                            }
                        }
                    }
                }
                _ => alasan.push(
                    "nama cocok dengan lebih dari satu pelanggan; gunakan nomor_meter".into(),
                ),
            }
            hasil.push(HasilBarisBacaanCsv {
                nomor_baris: baris.nomor_baris,
                nomor_meter: baris.nomor_meter,
                nama: baris.nama,
                stand_akhir: baris.stand_akhir,
                pelanggan_id,
                valid: alasan.is_empty(),
                alasan,
            });
        }
        Ok(hasil)
    }

    /// Impor CSV bacaan: hanya baris valid pratinjau yang disimpan.
    pub async fn keuangan_bacaan_impor(
        &self,
        network_id: i64,
        periode: &str,
        csv: &str,
        oleh: &str,
    ) -> Result<(Vec<HasilBarisBacaanCsv>, i64), StoreError> {
        let pratinjau = self
            .keuangan_bacaan_impor_pratinjau(network_id, periode, csv)
            .await?;
        let baris_csv = parse_csv_bacaan(csv).map_err(StoreError::Aturan)?;
        let catatan_per_baris: HashMap<usize, Option<String>> = baris_csv
            .into_iter()
            .map(|b| (b.nomor_baris, b.catatan))
            .collect();
        let daftar = self.keuangan_bacaan_daftar(network_id, periode).await?;
        let awal_per_pelanggan: HashMap<i64, i64> = daftar
            .iter()
            .map(|b| (b.pelanggan_id, b.stand_awal))
            .collect();
        let mut tersimpan = 0i64;
        let mut hasil = Vec::new();
        for mut baris in pratinjau {
            if baris.valid {
                if let (Some(pelanggan_id), Some(stand_akhir)) =
                    (baris.pelanggan_id, baris.stand_akhir)
                {
                    let catatan = catatan_per_baris.get(&baris.nomor_baris).cloned().flatten();
                    match self
                        .keuangan_bacaan_simpan(
                            network_id,
                            pelanggan_id,
                            periode,
                            awal_per_pelanggan.get(&pelanggan_id).copied(),
                            stand_akhir,
                            catatan.as_deref(),
                            None,
                            None,
                            oleh,
                        )
                        .await
                    {
                        Ok(_) => tersimpan += 1,
                        Err(e) => {
                            baris.valid = false;
                            baris.alasan.push(e.to_string());
                        }
                    }
                }
            }
            hasil.push(baris);
        }
        Ok((hasil, tersimpan))
    }

    // --- Tagihan ---

    /// Pratinjau generate tagihan satu periode: siapa siap ditagih berapa,
    /// siapa dilewati dan alasannya. Tidak menulis apa pun.
    pub async fn keuangan_tagihan_pratinjau(
        &self,
        network_id: i64,
        periode: &str,
    ) -> Result<Vec<PratinjauTagihanRow>, StoreError> {
        let periode = validasi_periode(periode).map_err(StoreError::Aturan)?;
        let (_, berlaku) = self.keuangan_tarif(network_id, &periode).await?;
        let tarif_per_golongan: HashMap<&str, &TarifRow> = berlaku
            .iter()
            .map(|t| (t.tarif.golongan_tarif.as_str(), t))
            .collect();
        let bacaan = self.keuangan_bacaan_daftar(network_id, &periode).await?;
        let kredit: HashMap<i64, i64> = sqlx::query(
            "SELECT pelanggan_id, SUM(sisa_kredit_rp)::bigint AS kredit FROM keuangan_pembayaran \
             WHERE network_id = $1 AND divoid_pada IS NULL AND sisa_kredit_rp > 0 GROUP BY pelanggan_id",
        )
        .bind(network_id)
        .fetch_all(&self.pool)
        .await?
        .iter()
        .map(|r| (r.get("pelanggan_id"), r.get("kredit")))
        .collect();
        let mut hasil = Vec::new();
        for b in bacaan {
            let saldo_kredit_rp = kredit.get(&b.pelanggan_id).copied().unwrap_or(0);
            let dasar = PratinjauTagihanRow {
                pelanggan_id: b.pelanggan_id,
                nama: b.nama.clone(),
                dusun: b.dusun.clone(),
                golongan_tarif: b.golongan_tarif.clone(),
                nomor_meter: b.nomor_meter.clone(),
                status: "dilewati".into(),
                alasan: None,
                tarif_id: None,
                bacaan_id: b.bacaan_id,
                pemakaian_m3: None,
                pemakaian_ditagih_m3: None,
                abonemen_rp: None,
                blok1_m3: None,
                blok1_rp: None,
                blok2_m3: None,
                blok2_rp: None,
                total_rp: None,
                saldo_kredit_rp,
            };
            if b.tagihan_sudah_terbit {
                hasil.push(PratinjauTagihanRow {
                    alasan: Some("tagihan periode ini sudah terbit".into()),
                    ..dasar
                });
                continue;
            }
            let Some(tarif) = tarif_per_golongan.get(b.golongan_tarif.as_str()) else {
                hasil.push(PratinjauTagihanRow {
                    alasan: Some(format!(
                        "tarif golongan {} belum diatur untuk periode ini",
                        b.golongan_tarif
                    )),
                    ..dasar
                });
                continue;
            };
            let pemakaian = if b.nomor_meter.is_none() {
                None
            } else if let Some(p) = b.pemakaian_m3 {
                Some(p)
            } else {
                hasil.push(PratinjauTagihanRow {
                    alasan: Some("bacaan meter periode ini belum dicatat".into()),
                    tarif_id: Some(tarif.id),
                    ..dasar
                });
                continue;
            };
            let rincian = hitung_tagihan(&tarif.tarif, pemakaian);
            hasil.push(PratinjauTagihanRow {
                status: "siap".into(),
                tarif_id: Some(tarif.id),
                pemakaian_m3: Some(rincian.pemakaian_m3),
                pemakaian_ditagih_m3: Some(rincian.pemakaian_ditagih_m3),
                abonemen_rp: Some(rincian.abonemen_rp),
                blok1_m3: Some(rincian.blok1_m3),
                blok1_rp: Some(rincian.blok1_rp),
                blok2_m3: Some(rincian.blok2_m3),
                blok2_rp: Some(rincian.blok2_rp),
                total_rp: Some(rincian.total_pokok_rp),
                ..dasar
            });
        }
        Ok(hasil)
    }

    /// Terbitkan tagihan periode dari pratinjau. Yang sudah terbit atau belum
    /// siap dilewati dengan alasan; indeks unik parsial menjaga generate
    /// dobel. Saldo kredit pelanggan langsung dipakai sesudah terbit.
    pub async fn keuangan_tagihan_terbit(
        &self,
        network_id: i64,
        periode: &str,
        oleh: &str,
    ) -> Result<HasilTerbitTagihan, StoreError> {
        let periode = validasi_periode(periode).map_err(StoreError::Aturan)?;
        self.keuangan_kenai_denda(network_id).await?;
        let pratinjau = self
            .keuangan_tagihan_pratinjau(network_id, &periode)
            .await?;
        let (_, berlaku) = self.keuangan_tarif(network_id, &periode).await?;
        let tarif_per_id: HashMap<i64, &TarifRow> = berlaku.iter().map(|t| (t.id, t)).collect();
        let mut tx = self.pool.begin().await?;
        let mut diterbitkan_ids: Vec<i64> = Vec::new();
        let mut dilewati: Vec<PratinjauTagihanRow> = Vec::new();
        let mut pelanggan_tersentuh: Vec<i64> = Vec::new();
        for baris in pratinjau {
            if baris.status != "siap" {
                dilewati.push(baris);
                continue;
            }
            let tarif = tarif_per_id[&baris.tarif_id.unwrap()];
            let jatuh_tempo = tanggal_jatuh_tempo(&periode, tarif.tarif.tanggal_jatuh_tempo);
            let id: Option<i64> = sqlx::query_scalar(
                "INSERT INTO keuangan_tagihan (network_id, pelanggan_id, periode, tarif_id, bacaan_id, \
                     golongan_tarif, pemakaian_m3, pemakaian_ditagih_m3, abonemen_rp, blok1_m3, \
                     tarif_blok1_rp_per_m3, blok1_rp, blok2_m3, tarif_blok2_rp_per_m3, blok2_rp, \
                     denda_jenis, denda_nilai, tanggal_jatuh_tempo, total_rp, diterbitkan_oleh) \
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::date,$19,$20) \
                 ON CONFLICT (network_id, pelanggan_id, periode) WHERE status <> 'batal' DO NOTHING \
                 RETURNING id",
            )
            .bind(network_id)
            .bind(baris.pelanggan_id)
            .bind(&periode)
            .bind(tarif.id)
            .bind(baris.bacaan_id)
            .bind(&baris.golongan_tarif)
            .bind(baris.pemakaian_m3.unwrap_or(0))
            .bind(baris.pemakaian_ditagih_m3.unwrap_or(0))
            .bind(baris.abonemen_rp.unwrap_or(0))
            .bind(baris.blok1_m3.unwrap_or(0))
            .bind(tarif.tarif.tarif_blok1_rp_per_m3)
            .bind(baris.blok1_rp.unwrap_or(0))
            .bind(baris.blok2_m3.unwrap_or(0))
            .bind(tarif.tarif.tarif_blok2_rp_per_m3)
            .bind(baris.blok2_rp.unwrap_or(0))
            .bind(&tarif.tarif.denda_jenis)
            .bind(tarif.tarif.denda_nilai)
            .bind(&jatuh_tempo)
            .bind(baris.total_rp.unwrap_or(0))
            .bind(oleh)
            .fetch_optional(&mut *tx)
            .await?;
            match id {
                Some(id) => {
                    diterbitkan_ids.push(id);
                    pelanggan_tersentuh.push(baris.pelanggan_id);
                }
                None => dilewati.push(PratinjauTagihanRow {
                    status: "dilewati".into(),
                    alasan: Some("tagihan periode ini sudah terbit".into()),
                    ..baris
                }),
            }
        }
        for pelanggan_id in pelanggan_tersentuh {
            pakai_saldo_kredit(&mut tx, network_id, pelanggan_id).await?;
        }
        tx.commit().await?;
        // Tagihan periode lampau yang langsung lewat jatuh tempo dikenai
        // denda tercatat pada akses ini juga, bukan diam-diam nanti.
        self.keuangan_kenai_denda(network_id).await?;
        let mut diterbitkan = Vec::new();
        for id in diterbitkan_ids {
            if let Some(detail) = self.keuangan_tagihan_detail(id).await? {
                diterbitkan.push(detail.tagihan);
            }
        }
        let total_diterbitkan_rp = diterbitkan.iter().map(|t| t.total_rp).sum();
        Ok(HasilTerbitTagihan {
            diterbitkan,
            dilewati,
            total_diterbitkan_rp,
        })
    }

    pub async fn keuangan_tagihan_daftar(
        &self,
        network_id: i64,
        periode: Option<&str>,
    ) -> Result<Vec<TagihanRow>, StoreError> {
        let periode = periode
            .map(validasi_periode)
            .transpose()
            .map_err(StoreError::Aturan)?;
        let rows = sqlx::query(&format!(
            "{TAGIHAN_SELECT} WHERE t.network_id = $1 AND ($2::text IS NULL OR t.periode = $2) \
             ORDER BY t.periode DESC, p.nama, t.id"
        ))
        .bind(network_id)
        .bind(periode.as_deref())
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.iter().map(tagihan_row).collect())
    }

    async fn alokasi_untuk(&self, kolom: &str, id: i64) -> Result<Vec<AlokasiRow>, StoreError> {
        let rows = sqlx::query(&format!(
            "SELECT a.id, a.pembayaran_id, a.tagihan_id, b.nomor_kwitansi, \
                 to_char(b.tanggal, 'YYYY-MM-DD') AS tanggal_pembayaran, \
                 t.periode AS periode_tagihan, a.jumlah_rp, a.status \
             FROM keuangan_alokasi a \
             JOIN keuangan_pembayaran b ON b.id = a.pembayaran_id \
             JOIN keuangan_tagihan t ON t.id = a.tagihan_id \
             WHERE a.{kolom} = $1 ORDER BY t.periode, a.id"
        ))
        .bind(id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows
            .iter()
            .map(|r| AlokasiRow {
                id: r.get("id"),
                pembayaran_id: r.get("pembayaran_id"),
                tagihan_id: r.get("tagihan_id"),
                nomor_kwitansi: r.get("nomor_kwitansi"),
                tanggal_pembayaran: r.get("tanggal_pembayaran"),
                periode_tagihan: r.get("periode_tagihan"),
                jumlah_rp: r.get("jumlah_rp"),
                status: r.get("status"),
            })
            .collect())
    }

    pub async fn keuangan_tagihan_detail(
        &self,
        id: i64,
    ) -> Result<Option<TagihanDetail>, StoreError> {
        let row = sqlx::query(&format!("{TAGIHAN_SELECT} WHERE t.id = $1"))
            .bind(id)
            .fetch_optional(&self.pool)
            .await?;
        match row {
            None => Ok(None),
            Some(r) => Ok(Some(TagihanDetail {
                tagihan: tagihan_row(&r),
                alokasi: self.alokasi_untuk("tagihan_id", id).await?,
            })),
        }
    }

    /// Batalkan tagihan beralasan. Alokasi aktif dibalik menjadi saldo kredit
    /// pembayaran asalnya; tagihan batal tidak dihitung tunggakan dan
    /// generate pengganti dimungkinkan.
    pub async fn keuangan_tagihan_batal(
        &self,
        id: i64,
        alasan: &str,
        oleh: &str,
    ) -> Result<TagihanRow, StoreError> {
        let alasan = alasan.trim();
        if alasan.len() < 3 {
            return aturan("alasan pembatalan tagihan wajib diisi");
        }
        let mut tx = self.pool.begin().await?;
        let row = sqlx::query("SELECT status FROM keuangan_tagihan WHERE id = $1 FOR UPDATE")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?;
        let Some(row) = row else {
            return aturan("tagihan tidak ditemukan");
        };
        if row.get::<String, _>("status") == "batal" {
            return konflik("tagihan ini sudah batal");
        }
        let alokasi: Vec<(i64, i64, i64)> = sqlx::query(
            "SELECT id, pembayaran_id, jumlah_rp FROM keuangan_alokasi \
             WHERE tagihan_id = $1 AND status = 'aktif' FOR UPDATE",
        )
        .bind(id)
        .fetch_all(&mut *tx)
        .await?
        .iter()
        .map(|r| (r.get("id"), r.get("pembayaran_id"), r.get("jumlah_rp")))
        .collect();
        for (alokasi_id, pembayaran_id, jumlah) in alokasi {
            sqlx::query(
                "UPDATE keuangan_alokasi SET status = 'dibalik', dibalik_alasan = $2, \
                     dibalik_oleh = $3, dibalik_pada = now() WHERE id = $1",
            )
            .bind(alokasi_id)
            .bind(format!("tagihan dibatalkan: {alasan}"))
            .bind(oleh)
            .execute(&mut *tx)
            .await?;
            sqlx::query(
                "UPDATE keuangan_pembayaran SET sisa_kredit_rp = sisa_kredit_rp + $2 \
                 WHERE id = $1 AND divoid_pada IS NULL",
            )
            .bind(pembayaran_id)
            .bind(jumlah)
            .execute(&mut *tx)
            .await?;
        }
        sqlx::query(
            "UPDATE keuangan_tagihan SET status = 'batal', terbayar_rp = 0, batal_alasan = $2, \
                 dibatalkan_oleh = $3, dibatalkan_pada = now() WHERE id = $1",
        )
        .bind(id)
        .bind(alasan)
        .bind(oleh)
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(self
            .keuangan_tagihan_detail(id)
            .await?
            .ok_or_else(|| StoreError::Data("tagihan hilang sesaat setelah dibatalkan".into()))?
            .tagihan)
    }

    // --- Pembayaran ---

    pub async fn keuangan_pelanggan(
        &self,
        network_id: i64,
    ) -> Result<Vec<PelangganKeuangan>, StoreError> {
        let rows = sqlx::query(
            "SELECT p.id, p.nama, COALESCE(p.dusun, du.nama) AS dusun, p.golongan_tarif, p.status, \
                 p.nomor_meter, \
                 COALESCE((SELECT SUM(total_rp - terbayar_rp) FROM keuangan_tagihan \
                     WHERE network_id = $1 AND pelanggan_id = p.id \
                       AND status IN ('belum_bayar', 'sebagian')), 0)::bigint AS sisa_tagihan, \
                 COALESCE((SELECT SUM(sisa_kredit_rp) FROM keuangan_pembayaran \
                     WHERE network_id = $1 AND pelanggan_id = p.id AND divoid_pada IS NULL), 0)::bigint AS kredit \
             FROM pelanggan p \
             JOIN features f ON f.id = p.sr_feature_id \
             LEFT JOIN dusun du ON du.id = f.dusun_id \
             WHERE f.network_id = $1 \
             ORDER BY p.nama, p.id",
        )
        .bind(network_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows
            .iter()
            .map(|r| PelangganKeuangan {
                id: r.get("id"),
                nama: r.get("nama"),
                dusun: r.get("dusun"),
                golongan_tarif: r.get("golongan_tarif"),
                status: r.get("status"),
                nomor_meter: r.get("nomor_meter"),
                sisa_tagihan_rp: r.get("sisa_tagihan"),
                saldo_kredit_rp: r.get("kredit"),
            })
            .collect())
    }

    /// Catat pembayaran: alokasi tertua lebih dulu, kelebihan jadi saldo
    /// kredit, baris kas iuran otomatis, nomor kwitansi berurutan per unit.
    #[allow(clippy::too_many_arguments)]
    pub async fn keuangan_pembayaran_tambah(
        &self,
        network_id: i64,
        pelanggan_id: i64,
        tanggal: &str,
        jumlah_rp: i64,
        metode: &str,
        penerima: Option<&str>,
        oleh: &str,
    ) -> Result<PembayaranDetail, StoreError> {
        let tanggal = validasi_tanggal(tanggal).map_err(StoreError::Aturan)?;
        let metode = validasi_metode(metode).map_err(StoreError::Aturan)?;
        if jumlah_rp <= 0 {
            return aturan("jumlah pembayaran harus lebih dari 0 rupiah");
        }
        self.keuangan_kenai_denda(network_id).await?;
        let mut tx = self.pool.begin().await?;
        // Serialkan penomoran kwitansi per unit.
        sqlx::query("SELECT pg_advisory_xact_lock($1)")
            .bind(network_id)
            .execute(&mut *tx)
            .await?;
        let pelanggan = sqlx::query(
            "SELECT p.nama FROM pelanggan p JOIN features f ON f.id = p.sr_feature_id \
             WHERE p.id = $1 AND f.network_id = $2",
        )
        .bind(pelanggan_id)
        .bind(network_id)
        .fetch_optional(&mut *tx)
        .await?;
        let Some(pelanggan) = pelanggan else {
            return aturan("pelanggan tidak ditemukan di unit ini");
        };
        let nama: String = pelanggan.get("nama");
        let tahun: i64 = tanggal[0..4].parse().unwrap_or(0);
        let urut: i64 = sqlx::query_scalar(
            "SELECT COALESCE(MAX(urut_kwitansi), 0) + 1 FROM keuangan_pembayaran \
             WHERE network_id = $1 AND tahun_kwitansi = $2",
        )
        .bind(network_id)
        .bind(tahun as i32)
        .fetch_one(&mut *tx)
        .await?;
        let nomor = nomor_kwitansi(network_id, tahun, urut);
        let pembayaran_id: i64 = sqlx::query_scalar(
            "INSERT INTO keuangan_pembayaran (network_id, pelanggan_id, tanggal, jumlah_rp, metode, \
                 penerima, dicatat_oleh, nomor_kwitansi, tahun_kwitansi, urut_kwitansi, sisa_kredit_rp) \
             VALUES ($1,$2,$3::date,$4,$5,$6,$7,$8,$9,$10,$4) RETURNING id",
        )
        .bind(network_id)
        .bind(pelanggan_id)
        .bind(&tanggal)
        .bind(jumlah_rp)
        .bind(&metode)
        .bind(penerima.map(str::trim).filter(|s| !s.is_empty()))
        .bind(oleh)
        .bind(&nomor)
        .bind(tahun as i32)
        .bind(urut)
        .fetch_one(&mut *tx)
        .await?;
        let tagihan: Vec<(i64, i64)> = sqlx::query(
            "SELECT id, (total_rp - terbayar_rp) AS sisa FROM keuangan_tagihan \
             WHERE network_id = $1 AND pelanggan_id = $2 AND status IN ('belum_bayar', 'sebagian') \
               AND total_rp > terbayar_rp \
             ORDER BY periode, id FOR UPDATE",
        )
        .bind(network_id)
        .bind(pelanggan_id)
        .fetch_all(&mut *tx)
        .await?
        .iter()
        .map(|r| (r.get("id"), r.get("sisa")))
        .collect();
        let (alokasi, sisa_kredit) = alokasi_pembayaran(jumlah_rp, &tagihan);
        for a in &alokasi {
            sqlx::query(
                "INSERT INTO keuangan_alokasi (pembayaran_id, tagihan_id, jumlah_rp) VALUES ($1,$2,$3)",
            )
            .bind(pembayaran_id)
            .bind(a.tagihan_id)
            .bind(a.jumlah_rp)
            .execute(&mut *tx)
            .await?;
            hitung_ulang_tagihan(&mut tx, a.tagihan_id).await?;
        }
        sqlx::query("UPDATE keuangan_pembayaran SET sisa_kredit_rp = $2 WHERE id = $1")
            .bind(pembayaran_id)
            .bind(sisa_kredit)
            .execute(&mut *tx)
            .await?;
        sqlx::query(
            "INSERT INTO keuangan_kas (network_id, tanggal, jenis, kategori, jumlah_rp, keterangan, \
                 pembayaran_id, dibuat_oleh) \
             VALUES ($1,$2::date,'masuk','iuran',$3,$4,$5,$6)",
        )
        .bind(network_id)
        .bind(&tanggal)
        .bind(jumlah_rp)
        .bind(format!("Iuran {nama} ({nomor})"))
        .bind(pembayaran_id)
        .bind(oleh)
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        self.keuangan_pembayaran_detail(pembayaran_id)
            .await?
            .ok_or_else(|| StoreError::Data("pembayaran hilang sesaat setelah dicatat".into()))
    }

    pub async fn keuangan_pembayaran_daftar(
        &self,
        network_id: i64,
        periode: Option<&str>,
        pelanggan_id: Option<i64>,
    ) -> Result<Vec<PembayaranRow>, StoreError> {
        let periode = periode
            .map(validasi_periode)
            .transpose()
            .map_err(StoreError::Aturan)?;
        let rows = sqlx::query(&format!(
            "{PEMBAYARAN_SELECT} WHERE b.network_id = $1 \
               AND ($2::text IS NULL OR to_char(b.tanggal, 'YYYY-MM') = $2) \
               AND ($3::bigint IS NULL OR b.pelanggan_id = $3) \
             ORDER BY b.tanggal DESC, b.id DESC LIMIT 500"
        ))
        .bind(network_id)
        .bind(periode.as_deref())
        .bind(pelanggan_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.iter().map(pembayaran_row).collect())
    }

    pub async fn keuangan_pembayaran_detail(
        &self,
        id: i64,
    ) -> Result<Option<PembayaranDetail>, StoreError> {
        let row = sqlx::query(&format!("{PEMBAYARAN_SELECT} WHERE b.id = $1"))
            .bind(id)
            .fetch_optional(&self.pool)
            .await?;
        match row {
            None => Ok(None),
            Some(r) => Ok(Some(PembayaranDetail {
                pembayaran: pembayaran_row(&r),
                alokasi: self.alokasi_untuk("pembayaran_id", id).await?,
            })),
        }
    }

    /// Void pembayaran beralasan: alokasi dibalik, status tagihan dan kas
    /// kembali, kwitansi ditandai batal dan nomornya tidak dipakai ulang.
    pub async fn keuangan_pembayaran_void(
        &self,
        id: i64,
        alasan: &str,
        oleh: &str,
    ) -> Result<PembayaranDetail, StoreError> {
        let alasan = alasan.trim();
        if alasan.len() < 3 {
            return aturan("alasan void pembayaran wajib diisi");
        }
        let mut tx = self.pool.begin().await?;
        let row = sqlx::query("SELECT (divoid_pada IS NOT NULL) AS sudah_void FROM keuangan_pembayaran WHERE id = $1 FOR UPDATE")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?;
        let Some(row) = row else {
            return aturan("pembayaran tidak ditemukan");
        };
        if row.get::<bool, _>("sudah_void") {
            return konflik("pembayaran ini sudah di-void");
        }
        let tagihan_ids: Vec<i64> = sqlx::query(
            "UPDATE keuangan_alokasi SET status = 'dibalik', dibalik_alasan = $2, \
                 dibalik_oleh = $3, dibalik_pada = now() \
             WHERE pembayaran_id = $1 AND status = 'aktif' RETURNING tagihan_id",
        )
        .bind(id)
        .bind(format!("pembayaran di-void: {alasan}"))
        .bind(oleh)
        .fetch_all(&mut *tx)
        .await?
        .iter()
        .map(|r| r.get("tagihan_id"))
        .collect();
        for tagihan_id in tagihan_ids {
            hitung_ulang_tagihan(&mut tx, tagihan_id).await?;
        }
        sqlx::query(
            "UPDATE keuangan_kas SET void_alasan = $2, divoid_oleh = $3, divoid_pada = now() \
             WHERE pembayaran_id = $1 AND divoid_pada IS NULL",
        )
        .bind(id)
        .bind(format!("pembayaran di-void: {alasan}"))
        .bind(oleh)
        .execute(&mut *tx)
        .await?;
        sqlx::query(
            "UPDATE keuangan_pembayaran SET sisa_kredit_rp = 0, void_alasan = $2, \
                 divoid_oleh = $3, divoid_pada = now() WHERE id = $1",
        )
        .bind(id)
        .bind(alasan)
        .bind(oleh)
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        self.keuangan_pembayaran_detail(id)
            .await?
            .ok_or_else(|| StoreError::Data("pembayaran hilang sesaat setelah di-void".into()))
    }

    // --- Kas ---

    pub async fn keuangan_kas_daftar(
        &self,
        network_id: i64,
        periode: Option<&str>,
        kategori: Option<&str>,
    ) -> Result<(Vec<KasRow>, i64), StoreError> {
        let periode = periode
            .map(validasi_periode)
            .transpose()
            .map_err(StoreError::Aturan)?;
        let rows = sqlx::query(
            "SELECT k.id, k.network_id, to_char(k.tanggal, 'YYYY-MM-DD') AS tanggal, k.jenis, \
                 k.kategori, k.jumlah_rp, k.keterangan, k.pembayaran_id, b.nomor_kwitansi, \
                 k.dibuat_oleh, to_char(k.dibuat_pada, 'YYYY-MM-DD HH24:MI') AS dibuat_pada, \
                 k.void_alasan, k.divoid_oleh, \
                 to_char(k.divoid_pada, 'YYYY-MM-DD HH24:MI') AS divoid_pada \
             FROM keuangan_kas k \
             LEFT JOIN keuangan_pembayaran b ON b.id = k.pembayaran_id \
             WHERE k.network_id = $1 \
               AND ($2::text IS NULL OR to_char(k.tanggal, 'YYYY-MM') = $2) \
               AND ($3::text IS NULL OR k.kategori = $3) \
             ORDER BY k.tanggal DESC, k.id DESC LIMIT 1000",
        )
        .bind(network_id)
        .bind(periode.as_deref())
        .bind(kategori)
        .fetch_all(&self.pool)
        .await?;
        let saldo: i64 = sqlx::query_scalar(
            "SELECT COALESCE(SUM(CASE jenis WHEN 'masuk' THEN jumlah_rp ELSE -jumlah_rp END), 0)::bigint \
             FROM keuangan_kas WHERE network_id = $1 AND divoid_pada IS NULL",
        )
        .bind(network_id)
        .fetch_one(&self.pool)
        .await?;
        Ok((
            rows.iter()
                .map(|r| KasRow {
                    id: r.get("id"),
                    network_id: r.get("network_id"),
                    tanggal: r.get("tanggal"),
                    jenis: r.get("jenis"),
                    kategori: r.get("kategori"),
                    jumlah_rp: r.get("jumlah_rp"),
                    keterangan: r.get("keterangan"),
                    pembayaran_id: r.get("pembayaran_id"),
                    nomor_kwitansi: r.get("nomor_kwitansi"),
                    dibuat_oleh: r.get("dibuat_oleh"),
                    dibuat_pada: r.get("dibuat_pada"),
                    void_alasan: r.get("void_alasan"),
                    divoid_oleh: r.get("divoid_oleh"),
                    divoid_pada: r.get("divoid_pada"),
                })
                .collect(),
            saldo,
        ))
    }

    /// Pemasukan lain atau pengeluaran manual. Kategori iuran ditolak di
    /// sini karena hanya dibuat otomatis dari pembayaran.
    #[allow(clippy::too_many_arguments)]
    pub async fn keuangan_kas_tambah(
        &self,
        network_id: i64,
        tanggal: &str,
        jenis: &str,
        kategori: &str,
        jumlah_rp: i64,
        keterangan: &str,
        oleh: &str,
    ) -> Result<KasRow, StoreError> {
        let tanggal = validasi_tanggal(tanggal).map_err(StoreError::Aturan)?;
        let kategori = validasi_kategori_kas_manual(kategori).map_err(StoreError::Aturan)?;
        if !["masuk", "keluar"].contains(&jenis.trim()) {
            return aturan("jenis kas harus masuk atau keluar");
        }
        if jumlah_rp <= 0 {
            return aturan("jumlah kas harus lebih dari 0 rupiah");
        }
        if keterangan.trim().len() < 3 {
            return aturan("keterangan kas wajib diisi");
        }
        let id: i64 = sqlx::query_scalar(
            "INSERT INTO keuangan_kas (network_id, tanggal, jenis, kategori, jumlah_rp, keterangan, dibuat_oleh) \
             VALUES ($1,$2::date,$3,$4,$5,$6,$7) RETURNING id",
        )
        .bind(network_id)
        .bind(&tanggal)
        .bind(jenis.trim())
        .bind(&kategori)
        .bind(jumlah_rp)
        .bind(keterangan.trim())
        .bind(oleh)
        .fetch_one(&self.pool)
        .await?;
        let (daftar, _) = self.keuangan_kas_daftar(network_id, None, None).await?;
        daftar
            .into_iter()
            .find(|k| k.id == id)
            .ok_or_else(|| StoreError::Data("baris kas hilang sesaat setelah dicatat".into()))
    }

    /// Void baris kas manual beralasan. Baris iuran hanya bisa di-void lewat
    /// void pembayarannya supaya tagihan ikut kembali.
    pub async fn keuangan_kas_void(
        &self,
        id: i64,
        alasan: &str,
        oleh: &str,
    ) -> Result<KasRow, StoreError> {
        let alasan = alasan.trim();
        if alasan.len() < 3 {
            return aturan("alasan void kas wajib diisi");
        }
        let row = sqlx::query(
            "SELECT network_id, pembayaran_id, (divoid_pada IS NOT NULL) AS sudah_void FROM keuangan_kas WHERE id = $1",
        )
        .bind(id)
        .fetch_optional(&self.pool)
        .await?;
        let Some(row) = row else {
            return aturan("baris kas tidak ditemukan");
        };
        if row.get::<Option<i64>, _>("pembayaran_id").is_some() {
            return aturan("baris kas iuran hanya bisa di-void lewat void pembayarannya");
        }
        if row.get::<bool, _>("sudah_void") {
            return konflik("baris kas ini sudah di-void");
        }
        let network_id: i64 = row.get("network_id");
        sqlx::query(
            "UPDATE keuangan_kas SET void_alasan = $2, divoid_oleh = $3, divoid_pada = now() \
             WHERE id = $1 AND divoid_pada IS NULL",
        )
        .bind(id)
        .bind(alasan)
        .bind(oleh)
        .execute(&self.pool)
        .await?;
        let (daftar, _) = self.keuangan_kas_daftar(network_id, None, None).await?;
        daftar
            .into_iter()
            .find(|k| k.id == id)
            .ok_or_else(|| StoreError::Data("baris kas hilang sesaat setelah di-void".into()))
    }

    // --- Laporan ---

    async fn laporan_bulan(
        &self,
        network_id: i64,
        periode: &str,
    ) -> Result<LaporanBulan, StoreError> {
        let row = sqlx::query(
            "SELECT \
                 COALESCE((SELECT SUM(total_rp) FROM keuangan_tagihan \
                     WHERE network_id = $1 AND periode = $2 AND status <> 'batal'), 0)::bigint AS diterbitkan, \
                 COALESCE((SELECT SUM(a.jumlah_rp) FROM keuangan_alokasi a \
                     JOIN keuangan_tagihan t ON t.id = a.tagihan_id \
                     WHERE t.network_id = $1 AND t.periode = $2 AND a.status = 'aktif'), 0)::bigint AS terbayar, \
                 COALESCE((SELECT SUM(jumlah_rp) FROM keuangan_pembayaran \
                     WHERE network_id = $1 AND divoid_pada IS NULL \
                       AND to_char(tanggal, 'YYYY-MM') = $2), 0)::bigint AS diterima, \
                 COALESCE((SELECT SUM(total_rp - terbayar_rp) FROM keuangan_tagihan \
                     WHERE network_id = $1 AND periode <= $2 \
                       AND status IN ('belum_bayar', 'sebagian')), 0)::bigint AS tunggakan_akhir, \
                 COALESCE((SELECT SUM(jumlah_rp) FROM keuangan_kas \
                     WHERE network_id = $1 AND divoid_pada IS NULL AND jenis = 'masuk' \
                       AND to_char(tanggal, 'YYYY-MM') = $2), 0)::bigint AS kas_masuk, \
                 COALESCE((SELECT SUM(jumlah_rp) FROM keuangan_kas \
                     WHERE network_id = $1 AND divoid_pada IS NULL AND jenis = 'keluar' \
                       AND to_char(tanggal, 'YYYY-MM') = $2), 0)::bigint AS kas_keluar, \
                 COALESCE((SELECT SUM(CASE jenis WHEN 'masuk' THEN jumlah_rp ELSE -jumlah_rp END) \
                     FROM keuangan_kas WHERE network_id = $1 AND divoid_pada IS NULL \
                       AND to_char(tanggal, 'YYYY-MM') <= $2), 0)::bigint AS saldo_akhir, \
                 COALESCE((SELECT SUM(pemakaian_m3) FROM keuangan_tagihan \
                     WHERE network_id = $1 AND periode = $2 AND status <> 'batal'), 0)::bigint AS pemakaian, \
                 (SELECT COUNT(DISTINCT pelanggan_id) FROM keuangan_tagihan \
                     WHERE network_id = $1 AND periode = $2 AND status <> 'batal')::bigint AS tertagih",
        )
        .bind(network_id)
        .bind(periode)
        .fetch_one(&self.pool)
        .await?;
        let diterbitkan: i64 = row.get("diterbitkan");
        let terbayar: i64 = row.get("terbayar");
        Ok(LaporanBulan {
            periode: periode.to_string(),
            diterbitkan_rp: diterbitkan,
            terbayar_rp: terbayar,
            pembayaran_diterima_rp: row.get("diterima"),
            kolektibilitas_persen_x10: kolektibilitas_persen_x10(terbayar, diterbitkan),
            tunggakan_akhir_rp: row.get("tunggakan_akhir"),
            kas_masuk_rp: row.get("kas_masuk"),
            kas_keluar_rp: row.get("kas_keluar"),
            saldo_kas_akhir_rp: row.get("saldo_akhir"),
            total_pemakaian_m3: row.get("pemakaian"),
            pelanggan_tertagih: row.get("tertagih"),
        })
    }

    /// Laporan bulanan `jumlah` bulan terakhir sampai periode terpilih.
    pub async fn keuangan_laporan_daftar(
        &self,
        network_id: i64,
        periode_akhir: &str,
        jumlah: i64,
    ) -> Result<Vec<LaporanBulan>, StoreError> {
        let periode_akhir = validasi_periode(periode_akhir).map_err(StoreError::Aturan)?;
        self.keuangan_kenai_denda(network_id).await?;
        let mut hasil = Vec::new();
        for i in (0..jumlah.clamp(1, 24)).rev() {
            hasil.push(
                self.laporan_bulan(network_id, &geser_periode(&periode_akhir, -i))
                    .await?,
            );
        }
        Ok(hasil)
    }

    /// Tunggakan per pelanggan: sisa tagihan aktif periode sebelum periode
    /// terpilih, terurut terbesar, plus ringkas per dusun.
    pub async fn keuangan_tunggakan(
        &self,
        network_id: i64,
        periode: &str,
    ) -> Result<(Vec<TunggakanRow>, Vec<TunggakanDusun>), StoreError> {
        let periode = validasi_periode(periode).map_err(StoreError::Aturan)?;
        self.keuangan_kenai_denda(network_id).await?;
        let rows = sqlx::query(
            "SELECT p.id AS pelanggan_id, p.nama, COALESCE(p.dusun, du.nama) AS dusun, \
                 MIN(t.periode) AS tertertua, SUM(t.total_rp - t.terbayar_rp)::bigint AS jumlah, \
                 COUNT(*)::bigint AS bulan \
             FROM keuangan_tagihan t \
             JOIN pelanggan p ON p.id = t.pelanggan_id \
             JOIN features f ON f.id = p.sr_feature_id \
             LEFT JOIN dusun du ON du.id = f.dusun_id \
             WHERE t.network_id = $1 AND t.periode < $2 \
               AND t.status IN ('belum_bayar', 'sebagian') AND t.total_rp > t.terbayar_rp \
             GROUP BY p.id, p.nama, COALESCE(p.dusun, du.nama) \
             ORDER BY jumlah DESC, p.nama",
        )
        .bind(network_id)
        .bind(&periode)
        .fetch_all(&self.pool)
        .await?;
        let tunggakan: Vec<TunggakanRow> = rows
            .iter()
            .map(|r| TunggakanRow {
                pelanggan_id: r.get("pelanggan_id"),
                nama: r.get("nama"),
                dusun: r.get("dusun"),
                periode_tertertua: r.get("tertertua"),
                jumlah_rp: r.get("jumlah"),
                bulan_menunggak: r.get("bulan"),
            })
            .collect();
        let mut per_dusun: HashMap<String, (i64, i64)> = HashMap::new();
        for t in &tunggakan {
            let kunci = t
                .dusun
                .clone()
                .unwrap_or_else(|| "Belum tercatat".to_string());
            let e = per_dusun.entry(kunci).or_default();
            e.0 += 1;
            e.1 += t.jumlah_rp;
        }
        let mut ringkas: Vec<TunggakanDusun> = per_dusun
            .into_iter()
            .map(|(dusun, (pelanggan, jumlah_rp))| TunggakanDusun {
                dusun,
                pelanggan,
                jumlah_rp,
            })
            .collect();
        ringkas.sort_by(|a, b| b.jumlah_rp.cmp(&a.jumlah_rp).then(a.dusun.cmp(&b.dusun)));
        Ok((tunggakan, ringkas))
    }

    /// KPI dan laporan tab Keuangan untuk satu periode.
    pub async fn keuangan_ringkasan(
        &self,
        network_id: i64,
        periode: &str,
    ) -> Result<RingkasanKeuangan, StoreError> {
        let periode = validasi_periode(periode).map_err(StoreError::Aturan)?;
        self.keuangan_kenai_denda(network_id).await?;
        let laporan = self.laporan_bulan(network_id, &periode).await?;
        let (tunggakan, tunggakan_per_dusun) =
            self.keuangan_tunggakan(network_id, &periode).await?;
        let tunggakan_total_rp: i64 = tunggakan.iter().map(|t| t.jumlah_rp).sum();
        let total_belum_lunas_rp: i64 = sqlx::query_scalar(
            "SELECT COALESCE(SUM(total_rp - terbayar_rp), 0)::bigint FROM keuangan_tagihan \
             WHERE network_id = $1 AND status IN ('belum_bayar', 'sebagian')",
        )
        .bind(network_id)
        .fetch_one(&self.pool)
        .await?;
        let (_, saldo_kas_rp) = self.keuangan_kas_daftar(network_id, None, None).await?;
        let mut grafik = Vec::new();
        for i in (0..6).rev() {
            let p = geser_periode(&periode, -i);
            let bulan = self.laporan_bulan(network_id, &p).await?;
            grafik.push(KasBulan {
                periode: p,
                masuk_rp: bulan.kas_masuk_rp,
                keluar_rp: bulan.kas_keluar_rp,
            });
        }
        Ok(RingkasanKeuangan {
            periode,
            laporan,
            tunggakan_total_rp,
            total_belum_lunas_rp,
            saldo_kas_rp,
            grafik_kas_6_bulan: grafik,
            tunggakan,
            tunggakan_per_dusun,
        })
    }
}

/// Golongan yang selalu ditampilkan pada pengaturan tarif, termasuk yang
/// belum punya versi tarif sama sekali.
pub fn golongan_semua() -> Vec<&'static str> {
    GolonganTarif::ALL.iter().map(|g| g.as_str()).collect()
}

#[cfg(test)]
mod tests {
    // Jalur database keuangan diuji manual dengan PostGIS (checklist di PR);
    // di sini hanya memastikan bentuk yang tidak butuh database tetap utuh.
    #[test]
    fn golongan_semua_lima() {
        assert_eq!(super::golongan_semua().len(), 5);
    }
}
