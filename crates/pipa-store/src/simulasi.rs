//! Simulasi EPANET tersimpan per jaringan/unit SPAM, dan penulisan aset
//! hasil impor berkas .inp menjadi aset unit SPAM.
//!
//! Penulisan aset impor memakai tabel batch yang sama dengan impor KML/KMZ
//! (`import_batches`, status langsung `committed`, hash berkas untuk cegah
//! ganda) tetapi transaksional dalam satu langkah: konfirmasi pengguna
//! terjadi sebelum endpoint dipanggil, jadi tidak ada tahap staging yang
//! menulis duluan. Aset existing tidak pernah ditimpa atau dihapus; aset
//! baru ditandai `import_batch_id` dan `extra.sumber = 'impor_epanet'`.

use std::collections::BTreeMap;

use serde_json::{json, Value};
use sqlx::Row;

use crate::{impor_kelola, Store, StoreError};

/// Satu simulasi tersimpan. `inp` hanya ikut pada detail, bukan daftar.
#[derive(Debug, Clone, serde::Serialize)]
pub struct SimulasiTersimpan {
    pub id: i64,
    pub network_id: i64,
    pub unit_spam_id: Option<i64>,
    pub nama_unit: Option<String>,
    pub nama: String,
    pub sumber: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub inp: Option<String>,
    pub asumsi: Value,
    pub ringkasan: Value,
    pub dibuat_oleh: String,
    pub created_at: String,
    pub updated_at: String,
}

pub struct SimulasiBaru {
    pub network_id: i64,
    pub nama: String,
    pub sumber: String,
    pub inp: String,
    pub asumsi: Value,
    pub ringkasan: Value,
    pub dibuat_oleh: String,
}

const KOLOM_DAFTAR: &str =
    "id, network_id, unit_spam_id, nama_unit, nama, sumber, asumsi, ringkasan, \
    dibuat_oleh, to_char(created_at, 'YYYY-MM-DD\"T\"HH24:MI:SSOF') AS created_at, \
    to_char(updated_at, 'YYYY-MM-DD\"T\"HH24:MI:SSOF') AS updated_at";

fn dari_baris(r: &sqlx::postgres::PgRow, inp: Option<String>) -> SimulasiTersimpan {
    SimulasiTersimpan {
        id: r.get("id"),
        network_id: r.get("network_id"),
        unit_spam_id: r.get("unit_spam_id"),
        nama_unit: r.get("nama_unit"),
        nama: r.get("nama"),
        sumber: r.get("sumber"),
        inp,
        asumsi: r.get("asumsi"),
        ringkasan: r.get("ringkasan"),
        dibuat_oleh: r.get("dibuat_oleh"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
    }
}

impl Store {
    /// Simpan simulasi untuk satu jaringan. Mengembalikan None bila jaringan
    /// tidak ada, supaya handler menjawab 400 dan bukan menyimpan yatim.
    pub async fn simpan_simulasi(
        &self,
        baru: &SimulasiBaru,
    ) -> Result<Option<SimulasiTersimpan>, StoreError> {
        let jaringan: Option<(String, Option<i64>)> =
            sqlx::query_as("SELECT nama, unit_spam_id FROM networks WHERE id = $1")
                .bind(baru.network_id)
                .fetch_optional(&self.pool)
                .await?;
        let Some((nama_unit, unit_spam_id)) = jaringan else {
            return Ok(None);
        };
        let row = sqlx::query(&format!(
            "INSERT INTO simulasi_tersimpan \
                 (network_id, unit_spam_id, nama_unit, nama, sumber, inp, asumsi, ringkasan, dibuat_oleh) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING {KOLOM_DAFTAR}"
        ))
        .bind(baru.network_id)
        .bind(unit_spam_id)
        .bind(&nama_unit)
        .bind(&baru.nama)
        .bind(&baru.sumber)
        .bind(&baru.inp)
        .bind(&baru.asumsi)
        .bind(&baru.ringkasan)
        .bind(&baru.dibuat_oleh)
        .fetch_one(&self.pool)
        .await?;
        Ok(Some(dari_baris(&row, None)))
    }

    pub async fn daftar_simulasi(
        &self,
        network_id: i64,
    ) -> Result<Vec<SimulasiTersimpan>, StoreError> {
        let rows = sqlx::query(&format!(
            "SELECT {KOLOM_DAFTAR} FROM simulasi_tersimpan WHERE network_id = $1 ORDER BY created_at DESC, id DESC"
        ))
        .bind(network_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.iter().map(|r| dari_baris(r, None)).collect())
    }

    pub async fn detail_simulasi(&self, id: i64) -> Result<Option<SimulasiTersimpan>, StoreError> {
        let row = sqlx::query(&format!(
            "SELECT {KOLOM_DAFTAR}, inp FROM simulasi_tersimpan WHERE id = $1"
        ))
        .bind(id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(|r| {
            let inp: String = r.get("inp");
            dari_baris(&r, Some(inp))
        }))
    }

    pub async fn hapus_simulasi(&self, id: i64) -> Result<bool, StoreError> {
        let hasil = sqlx::query("DELETE FROM simulasi_tersimpan WHERE id = $1")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(hasil.rows_affected() > 0)
    }
}

/// Satu aset hasil pemetaan model .inp di klien. Sudah divalidasi handler.
#[derive(Debug, Clone)]
pub struct AsetEpanet {
    pub feature_type: String,
    pub nama: Option<String>,
    pub diameter_mm: Option<i32>,
    pub elevasi_m: Option<f64>,
    pub kapasitas_m3: Option<f64>,
    /// GeoJSON geometry sebagai teks (Point atau LineString, bujur/lintang).
    pub geometry: String,
    pub extra: Value,
}

#[derive(Debug, PartialEq)]
pub enum ImporEpanetHasil {
    Berhasil {
        batch_id: i64,
        ditulis: u64,
        dilewati_luar_batas: u64,
        per_jenis: BTreeMap<String, u64>,
    },
    /// Jaringan tujuan tidak ada atau bukan unit SPAM berdesa.
    JaringanTidakAda,
    /// Berkas yang sama sudah pernah diimpor dan izinkan_ganda tidak diminta.
    Duplikat(pipa_core::impor::KandidatDuplikat),
}

impl Store {
    /// Tulis aset hasil impor .inp ke satu unit SPAM dalam satu transaksi.
    ///
    /// Aturan batas desa mengikuti impor KML: titik harus di dalam batas desa
    /// unit, garis diterima bila minimal separuh panjangnya di dalam batas.
    /// Bila desa unit belum punya poligon batas, semua aset diterima dan
    /// laporan batch mencatatnya. Aset di luar batas dilewati dan dilaporkan,
    /// tidak ditulis diam-diam.
    pub async fn impor_aset_epanet(
        &self,
        network_id: i64,
        nama_file: &str,
        file_sha256: &str,
        dibuat_oleh: &str,
        izinkan_ganda: bool,
        aset: &[AsetEpanet],
        scope: Option<&[i64]>,
    ) -> Result<ImporEpanetHasil, StoreError> {
        let mut tx = self.pool.begin().await?;

        // Unit tujuan harus jaringan unit SPAM yang punya desa, sama seperti impor KML.
        let unit: Option<(Option<i64>, Option<i64>)> =
            sqlx::query_as("SELECT unit_spam_id, desa_id FROM networks WHERE id = $1")
                .bind(network_id)
                .fetch_optional(&mut *tx)
                .await?;
        match unit {
            Some((Some(_), Some(_))) => {}
            _ => return Ok(ImporEpanetHasil::JaringanTidakAda),
        }

        if !izinkan_ganda {
            let kandidat = impor_kelola::kandidat_hash(&mut *tx, file_sha256, scope).await?;
            if let Some(dup) = pipa_core::impor::cari_duplikat(file_sha256, None, &kandidat) {
                return Ok(ImporEpanetHasil::Duplikat(dup.clone()));
            }
        }

        let mut per_jenis_input: BTreeMap<String, usize> = BTreeMap::new();
        for a in aset {
            *per_jenis_input.entry(a.feature_type.clone()).or_default() += 1;
        }
        let laporan = json!({
            "sumber": "epanet_inp",
            "jumlah_fitur": aset.len(),
            "per_jenis": per_jenis_input,
        });
        let batch_id: i64 = sqlx::query_scalar(
            "INSERT INTO import_batches (nama_file, status, network_id, laporan, dibuat_oleh, file_sha256) \
             VALUES ($1, 'committed', $2, $3, $4, $5) RETURNING id",
        )
        .bind(nama_file)
        .bind(network_id)
        .bind(&laporan)
        .bind(dibuat_oleh)
        .bind(file_sha256)
        .fetch_one(&mut *tx)
        .await?;

        // Poligon batas desa unit, bila ada.
        let ada_batas: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM networks n \
                 JOIN ref_desa d ON d.id = n.desa_id \
                 JOIN ref_batas_desa b ON b.kode_bps = d.kode_bps \
                 WHERE n.id = $1)",
        )
        .bind(network_id)
        .fetch_one(&mut *tx)
        .await?;

        let mut ditulis: u64 = 0;
        let mut dilewati: u64 = 0;
        let mut per_jenis: BTreeMap<String, u64> = BTreeMap::new();
        for a in aset {
            // Sisipkan hanya bila di dalam batas (atau desa belum punya poligon).
            let hasil = sqlx::query(
                "INSERT INTO features \
                     (network_id, feature_type, geom, nama, diameter_mm, elevasi_m, kapasitas_m3, extra, import_batch_id) \
                 SELECT $1, $2, g.geom, $4, $5, $6, $7, $8, $9 \
                 FROM (SELECT ST_SetSRID(ST_GeomFromGeoJSON($3), 4326) AS geom) g \
                 WHERE NOT $10 OR EXISTS ( \
                     SELECT 1 FROM networks n \
                     JOIN ref_desa d ON d.id = n.desa_id \
                     JOIN ref_batas_desa b ON b.kode_bps = d.kode_bps \
                     WHERE n.id = $1 AND CASE \
                         WHEN GeometryType(g.geom) = 'POINT' THEN ST_Covers(b.geom, g.geom) \
                         ELSE ST_Length(ST_Intersection(b.geom, g.geom)) >= 0.5 * ST_Length(g.geom) \
                     END)",
            )
            .bind(network_id)
            .bind(&a.feature_type)
            .bind(&a.geometry)
            .bind(&a.nama)
            .bind(a.diameter_mm)
            .bind(a.elevasi_m)
            .bind(a.kapasitas_m3)
            .bind(&a.extra)
            .bind(batch_id)
            .bind(ada_batas)
            .execute(&mut *tx)
            .await?;
            if hasil.rows_affected() > 0 {
                ditulis += 1;
                *per_jenis.entry(a.feature_type.clone()).or_default() += 1;
            } else {
                dilewati += 1;
            }
        }

        let laporan_akhir = json!({
            "sumber": "epanet_inp",
            "jumlah_fitur": aset.len(),
            "ditulis": ditulis,
            "dilewati_luar_batas": dilewati,
            "tanpa_batas_desa": !ada_batas,
            "per_jenis": per_jenis,
        });
        sqlx::query("UPDATE import_batches SET laporan = $2 WHERE id = $1")
            .bind(batch_id)
            .bind(&laporan_akhir)
            .execute(&mut *tx)
            .await?;

        tx.commit().await?;
        Ok(ImporEpanetHasil::Berhasil {
            batch_id,
            ditulis,
            dilewati_luar_batas: dilewati,
            per_jenis,
        })
    }
}
