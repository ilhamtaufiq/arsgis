//! Agregat dasbor KPSPAM satu unit SPAM dan daftar aset unit tersebut.
//!
//! Semua angka dihitung di SQL dari data unit yang diminta, bukan di frontend
//! dari GeoJSON bbox. Pemanggil (pipa-api) wajib memeriksa scope unit akun
//! kpspam sebelum memanggil fungsi di sini; modul ini tidak tahu peran.

use serde::Serialize;
use sqlx::Row;

use crate::{Store, StoreError};

#[derive(Debug, Clone, Serialize)]
pub struct PipaPerDiameter {
    /// Null berarti diameter ruas belum tercatat.
    pub diameter_mm: Option<i32>,
    pub jumlah: i64,
    pub panjang_m: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct AsetPerJenis {
    pub feature_type: String,
    pub jumlah: i64,
}

/// Hitungan data yang belum lengkap di satu unit, untuk panel "Perlu dilengkapi".
#[derive(Debug, Clone, Serialize)]
pub struct PerluDilengkapi {
    /// Titik SR aktif yang belum punya baris pelanggan sama sekali.
    pub sr_tanpa_pelanggan: i64,
    /// Pelanggan aktif yang nomor meternya kosong.
    pub pelanggan_tanpa_meter: i64,
    /// Aset aktif berkondisi rusak ringan, rusak berat, atau tidak berfungsi.
    pub aset_rusak: i64,
    /// Laporan gangguan yang belum selesai (dilaporkan atau ditangani).
    pub gangguan_terbuka: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct GangguanTerbaru {
    pub id: i64,
    pub jenis: String,
    pub status: String,
    pub deskripsi: String,
    pub pelapor: String,
    pub dilaporkan_pada: String,
    pub feature_id: Option<i64>,
    pub aset_nama: Option<String>,
    pub aset_jenis: Option<String>,
}

/// Ringkasan satu unit untuk halaman /kpspam.
#[derive(Debug, Clone, Serialize)]
pub struct DashboardKpspam {
    pub network_id: i64,
    pub nama: String,
    pub unit_spam_id: Option<i64>,
    pub desa_id: Option<i64>,
    pub pipa_per_diameter: Vec<PipaPerDiameter>,
    pub pipa_jumlah: i64,
    pub pipa_panjang_m: f64,
    pub sr_jumlah: i64,
    pub pelanggan_aktif: i64,
    pub pelanggan_putus: i64,
    pub aset_per_jenis: Vec<AsetPerJenis>,
    pub perlu_dilengkapi: PerluDilengkapi,
    pub gangguan_terbaru: Vec<GangguanTerbaru>,
}

/// Filter daftar aset satu unit. `kondisi` bernilai salah satu nilai kondisi,
/// `rusak` untuk gabungan rusak ringan/berat/tidak berfungsi, atau
/// `belum_tercatat` untuk aset yang kondisinya kosong.
#[derive(Debug, Clone, Default)]
pub struct FilterAsetUnit {
    pub cari: Option<String>,
    pub jenis: Option<String>,
    pub kondisi: Option<String>,
    pub limit: i64,
    pub offset: i64,
}

/// Satu baris daftar aset unit. `lon`/`lat` adalah titik aset, atau titik
/// tengah geometri untuk pipa, supaya daftar bisa menautkan ke peta.
#[derive(Debug, Clone, Serialize)]
pub struct AsetUnitRow {
    pub id: i64,
    pub kode_aset: String,
    pub nama: Option<String>,
    pub feature_type: String,
    pub kondisi: Option<String>,
    pub status: String,
    pub diameter_mm: Option<i32>,
    pub material: Option<String>,
    pub tahun_pasang: Option<i16>,
    pub tahun_bangun: Option<i16>,
    pub kapasitas_m3: Option<f64>,
    pub debit_lps: Option<f64>,
    pub head_m: Option<f64>,
    pub daya_kw: Option<f64>,
    pub kedalaman_m: Option<f64>,
    pub jenis_pompa: Option<String>,
    pub elevasi_m: Option<f64>,
    pub sumber_dana: Option<String>,
    pub lon: Option<f64>,
    pub lat: Option<f64>,
}

impl Store {
    /// Agregat dasbor satu unit. None bila jaringan tidak ada.
    pub async fn dashboard_kpspam(&self, network_id: i64) -> Result<Option<DashboardKpspam>, StoreError> {
        let unit = sqlx::query("SELECT id, nama, unit_spam_id, desa_id FROM networks WHERE id = $1")
            .bind(network_id)
            .fetch_optional(&self.pool)
            .await?;
        let Some(unit) = unit else {
            return Ok(None);
        };

        let pipa_rows = sqlx::query(
            "SELECT diameter_mm, COUNT(*) AS jumlah, COALESCE(SUM(panjang_m), 0)::float8 AS panjang_m \
             FROM features \
             WHERE network_id = $1 AND feature_type = 'pipa' AND deleted_at IS NULL \
             GROUP BY diameter_mm ORDER BY diameter_mm NULLS LAST",
        )
        .bind(network_id)
        .fetch_all(&self.pool)
        .await?;
        let pipa_per_diameter: Vec<PipaPerDiameter> = pipa_rows
            .iter()
            .map(|r| PipaPerDiameter {
                diameter_mm: r.get("diameter_mm"),
                jumlah: r.get("jumlah"),
                panjang_m: r.get("panjang_m"),
            })
            .collect();

        let aset_rows = sqlx::query(
            "SELECT feature_type, COUNT(*) AS jumlah FROM features \
             WHERE network_id = $1 AND deleted_at IS NULL \
             GROUP BY feature_type ORDER BY feature_type",
        )
        .bind(network_id)
        .fetch_all(&self.pool)
        .await?;
        let aset_per_jenis: Vec<AsetPerJenis> = aset_rows
            .iter()
            .map(|r| AsetPerJenis { feature_type: r.get("feature_type"), jumlah: r.get("jumlah") })
            .collect();
        let sr_jumlah = aset_per_jenis
            .iter()
            .find(|a| a.feature_type == "sr")
            .map(|a| a.jumlah)
            .unwrap_or(0);

        // Satu query untuk pelanggan dan kelengkapan, supaya definisinya
        // terbaca berdampingan. Pelanggan dihitung lewat titik SR unit ini
        // yang masih aktif (tidak dihapus lunak).
        let ringkas = sqlx::query(
            "SELECT \
               (SELECT COUNT(*) FROM pelanggan p JOIN features f ON f.id = p.sr_feature_id \
                 WHERE f.network_id = $1 AND f.deleted_at IS NULL AND p.status = 'aktif') AS pelanggan_aktif, \
               (SELECT COUNT(*) FROM pelanggan p JOIN features f ON f.id = p.sr_feature_id \
                 WHERE f.network_id = $1 AND f.deleted_at IS NULL AND p.status = 'putus') AS pelanggan_putus, \
               (SELECT COUNT(*) FROM features f \
                 WHERE f.network_id = $1 AND f.feature_type = 'sr' AND f.deleted_at IS NULL \
                   AND NOT EXISTS (SELECT 1 FROM pelanggan p WHERE p.sr_feature_id = f.id)) \
                 AS sr_tanpa_pelanggan, \
               (SELECT COUNT(*) FROM pelanggan p JOIN features f ON f.id = p.sr_feature_id \
                 WHERE f.network_id = $1 AND f.deleted_at IS NULL AND p.status = 'aktif' \
                   AND (p.nomor_meter IS NULL OR btrim(p.nomor_meter) = '')) \
                 AS pelanggan_tanpa_meter, \
               (SELECT COUNT(*) FROM features \
                 WHERE network_id = $1 AND deleted_at IS NULL \
                   AND kondisi IN ('rusak_ringan', 'rusak_berat', 'tidak_berfungsi')) AS aset_rusak, \
               (SELECT COUNT(*) FROM gangguan \
                 WHERE network_id = $1 AND status IN ('dilaporkan', 'ditangani')) AS gangguan_terbuka",
        )
        .bind(network_id)
        .fetch_one(&self.pool)
        .await?;

        let gangguan_rows = sqlx::query(
            "SELECT g.id, g.jenis, g.status, g.deskripsi, g.pelapor, g.feature_id, \
                    to_char(g.dilaporkan_pada, 'YYYY-MM-DD\"T\"HH24:MI:SSOF') AS dilaporkan_pada, \
                    f.nama AS aset_nama, f.feature_type AS aset_jenis \
             FROM gangguan g LEFT JOIN features f ON f.id = g.feature_id \
             WHERE g.network_id = $1 \
             ORDER BY g.dilaporkan_pada DESC, g.id DESC LIMIT 5",
        )
        .bind(network_id)
        .fetch_all(&self.pool)
        .await?;

        Ok(Some(DashboardKpspam {
            network_id: unit.get("id"),
            nama: unit.get("nama"),
            unit_spam_id: unit.get("unit_spam_id"),
            desa_id: unit.get("desa_id"),
            pipa_jumlah: pipa_per_diameter.iter().map(|p| p.jumlah).sum(),
            pipa_panjang_m: pipa_per_diameter.iter().map(|p| p.panjang_m).sum(),
            pipa_per_diameter,
            sr_jumlah,
            pelanggan_aktif: ringkas.get("pelanggan_aktif"),
            pelanggan_putus: ringkas.get("pelanggan_putus"),
            aset_per_jenis,
            perlu_dilengkapi: PerluDilengkapi {
                sr_tanpa_pelanggan: ringkas.get("sr_tanpa_pelanggan"),
                pelanggan_tanpa_meter: ringkas.get("pelanggan_tanpa_meter"),
                aset_rusak: ringkas.get("aset_rusak"),
                gangguan_terbuka: ringkas.get("gangguan_terbuka"),
            },
            gangguan_terbaru: gangguan_rows
                .iter()
                .map(|r| GangguanTerbaru {
                    id: r.get("id"),
                    jenis: r.get("jenis"),
                    status: r.get("status"),
                    deskripsi: r.get("deskripsi"),
                    pelapor: r.get("pelapor"),
                    dilaporkan_pada: r.get("dilaporkan_pada"),
                    feature_id: r.get("feature_id"),
                    aset_nama: r.get("aset_nama"),
                    aset_jenis: r.get("aset_jenis"),
                })
                .collect(),
        }))
    }

    /// Daftar aset aktif satu unit beserta total hasil saringan (untuk paginasi).
    /// Pencarian mencocokkan nama dan kode aset, tidak peka huruf besar-kecil.
    pub async fn daftar_aset_unit(
        &self,
        network_id: i64,
        filter: &FilterAsetUnit,
    ) -> Result<(Vec<AsetUnitRow>, i64), StoreError> {
        // Pola LIKE dari isian pengguna: % dan _ harus dianggap huruf biasa.
        let pola = filter.cari.as_deref().map(|c| {
            let bersih = c.trim().replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_");
            format!("%{bersih}%")
        });
        let kondisi = filter.kondisi.as_deref();
        let belum_tercatat = kondisi == Some("belum_tercatat");
        let rusak = kondisi == Some("rusak");

        let total: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM features \
             WHERE network_id = $1 AND deleted_at IS NULL \
               AND ($2::text IS NULL OR feature_type = $2) \
               AND ($3::text IS NULL OR nama ILIKE $3 OR kode_aset ILIKE $3) \
               AND ($4::bool OR $6::bool OR $5::text IS NULL OR kondisi = $5) \
               AND (NOT $4::bool OR kondisi IS NULL OR btrim(kondisi) = '') \
               AND (NOT $6::bool OR kondisi IN ('rusak_ringan', 'rusak_berat', 'tidak_berfungsi'))",
        )
        .bind(network_id)
        .bind(&filter.jenis)
        .bind(&pola)
        .bind(belum_tercatat)
        .bind(if belum_tercatat || rusak { None } else { kondisi })
        .bind(rusak)
        .fetch_one(&self.pool)
        .await?;

        let rows = sqlx::query(
            "SELECT id, kode_aset, nama, feature_type, kondisi, status, diameter_mm, material, \
                    tahun_pasang, tahun_bangun, \
                    kapasitas_m3::float8 AS kapasitas_m3, debit_lps::float8 AS debit_lps, \
                    head_m::float8 AS head_m, daya_kw::float8 AS daya_kw, \
                    kedalaman_m::float8 AS kedalaman_m, jenis_pompa, \
                    elevasi_m::float8 AS elevasi_m, sumber_dana, \
                    ST_X(ST_Centroid(geom))::float8 AS lon, ST_Y(ST_Centroid(geom))::float8 AS lat \
             FROM features \
             WHERE network_id = $1 AND deleted_at IS NULL \
               AND ($2::text IS NULL OR feature_type = $2) \
               AND ($3::text IS NULL OR nama ILIKE $3 OR kode_aset ILIKE $3) \
               AND ($4::bool OR $6::bool OR $5::text IS NULL OR kondisi = $5) \
               AND (NOT $4::bool OR kondisi IS NULL OR btrim(kondisi) = '') \
               AND (NOT $6::bool OR kondisi IN ('rusak_ringan', 'rusak_berat', 'tidak_berfungsi')) \
             ORDER BY feature_type, nama NULLS LAST, id \
             LIMIT $7 OFFSET $8",
        )
        .bind(network_id)
        .bind(&filter.jenis)
        .bind(&pola)
        .bind(belum_tercatat)
        .bind(if belum_tercatat || rusak { None } else { kondisi })
        .bind(rusak)
        .bind(filter.limit)
        .bind(filter.offset)
        .fetch_all(&self.pool)
        .await?;

        let daftar = rows
            .iter()
            .map(|r| AsetUnitRow {
                id: r.get("id"),
                kode_aset: r.get("kode_aset"),
                nama: r.get("nama"),
                feature_type: r.get("feature_type"),
                kondisi: r.get("kondisi"),
                status: r.get("status"),
                diameter_mm: r.get("diameter_mm"),
                material: r.get("material"),
                tahun_pasang: r.get("tahun_pasang"),
                tahun_bangun: r.get("tahun_bangun"),
                kapasitas_m3: r.get("kapasitas_m3"),
                debit_lps: r.get("debit_lps"),
                head_m: r.get("head_m"),
                daya_kw: r.get("daya_kw"),
                kedalaman_m: r.get("kedalaman_m"),
                jenis_pompa: r.get("jenis_pompa"),
                elevasi_m: r.get("elevasi_m"),
                sumber_dana: r.get("sumber_dana"),
                lon: r.get("lon"),
                lat: r.get("lat"),
            })
            .collect();
        Ok((daftar, total))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::PgPool;

    async fn titik(pool: &PgPool, network: i64, jenis: &str, nama: &str, kondisi: Option<&str>) -> i64 {
        sqlx::query_scalar(
            "INSERT INTO features (network_id, feature_type, geom, nama, kondisi) \
             VALUES ($1, $2, ST_SetSRID(ST_MakePoint(107.1, -6.8), 4326), $3, $4) RETURNING id",
        )
        .bind(network)
        .bind(jenis)
        .bind(nama)
        .bind(kondisi)
        .fetch_one(pool)
        .await
        .unwrap()
    }

    #[ignore = "butuh database PostgreSQL"]
    #[sqlx::test(migrator = "crate::MIGRATOR")]
    async fn dashboard_kpspam_menghitung_kpi_dan_kelengkapan(pool: PgPool) {
        let unit: i64 = sqlx::query_scalar("INSERT INTO networks (nama, unit_spam_id, desa_id) VALUES ('Unit Uji', 1, 1) RETURNING id")
            .fetch_one(&pool)
            .await
            .unwrap();
        let lain: i64 = sqlx::query_scalar("INSERT INTO networks (nama) VALUES ('Unit Lain') RETURNING id")
            .fetch_one(&pool)
            .await
            .unwrap();

        // Dua pipa diameter berbeda dan satu tanpa diameter; panjang dihitung trigger.
        for diameter in [Some(110), Some(110), None] {
            sqlx::query(
                "INSERT INTO features (network_id, feature_type, geom, diameter_mm, material) \
                 VALUES ($1, 'pipa', ST_SetSRID(ST_GeomFromText('LINESTRING(107.1 -6.8, 107.11 -6.8)'), 4326), $2, 'PVC')",
            )
            .bind(unit)
            .bind(diameter)
            .execute(&pool)
            .await
            .unwrap();
        }
        let sr_aktif = titik(&pool, unit, "sr", "SR Aktif", None).await;
        let sr_putus = titik(&pool, unit, "sr", "SR Putus", None).await;
        let _sr_kosong = titik(&pool, unit, "sr", "SR Kosong", None).await;
        let _sumur = titik(&pool, unit, "sumur_bor", "SB 1", Some("rusak_berat")).await;
        let _bpt = titik(&pool, unit, "bak_penahan_tekanan", "BPT 1", Some("baik")).await;
        // Aset unit lain dan aset terhapus tidak ikut terhitung.
        let _lain = titik(&pool, lain, "sr", "SR Lain", None).await;
        let terhapus = titik(&pool, unit, "sr", "SR Terhapus", None).await;
        sqlx::query("UPDATE features SET deleted_at = now() WHERE id = $1")
            .bind(terhapus)
            .execute(&pool)
            .await
            .unwrap();

        sqlx::query(
            "INSERT INTO pelanggan (nama, nomor_meter, golongan_tarif, status, sr_feature_id) \
             VALUES ('Aktif Tanpa Meter', NULL, 'rumah_tangga', 'aktif', $1), \
                    ('Putus', 'M-1', 'rumah_tangga', 'putus', $2)",
        )
        .bind(sr_aktif)
        .bind(sr_putus)
        .execute(&pool)
        .await
        .unwrap();

        sqlx::query(
            "INSERT INTO gangguan (network_id, geom, jenis, deskripsi, pelapor, status, diperbarui_oleh) \
             VALUES ($1, ST_SetSRID(ST_MakePoint(107.1, -6.8), 4326), 'air_mati', 'Air mati', 'Warga', 'dilaporkan', 'uji'), \
                    ($1, ST_SetSRID(ST_MakePoint(107.1, -6.8), 4326), 'pipa_bocor', 'Bocor', 'Warga', 'selesai', 'uji')",
        )
        .bind(unit)
        .execute(&pool)
        .await
        .unwrap();

        let store = Store::from_pool(pool);
        let d = store.dashboard_kpspam(unit).await.unwrap().unwrap();
        assert_eq!(d.pipa_jumlah, 3);
        assert!(d.pipa_panjang_m > 0.0);
        assert_eq!(d.pipa_per_diameter.len(), 2);
        assert_eq!(d.pipa_per_diameter[0].diameter_mm, Some(110));
        assert_eq!(d.pipa_per_diameter[0].jumlah, 2);
        assert_eq!(d.pipa_per_diameter[1].diameter_mm, None);
        assert_eq!(d.sr_jumlah, 3);
        assert_eq!(d.pelanggan_aktif, 1);
        assert_eq!(d.pelanggan_putus, 1);
        assert_eq!(d.perlu_dilengkapi.sr_tanpa_pelanggan, 1);
        assert_eq!(d.perlu_dilengkapi.pelanggan_tanpa_meter, 1);
        assert_eq!(d.perlu_dilengkapi.aset_rusak, 1);
        assert_eq!(d.perlu_dilengkapi.gangguan_terbuka, 1);
        assert_eq!(d.gangguan_terbaru.len(), 2);
        assert!(d.aset_per_jenis.iter().any(|a| a.feature_type == "sumur_bor" && a.jumlah == 1));
        assert!(store.dashboard_kpspam(999_999).await.unwrap().is_none());

        // Daftar aset: saring jenis, kondisi, dan pencarian nama/kode.
        let (daftar, total) = store
            .daftar_aset_unit(unit, &FilterAsetUnit { jenis: Some("sumur_bor".into()), limit: 50, ..Default::default() })
            .await
            .unwrap();
        assert_eq!(total, 1);
        assert_eq!(daftar[0].nama.as_deref(), Some("SB 1"));
        assert!(daftar[0].kode_aset.contains("-sumur_bor-"));
        let (_, total_rusak) = store
            .daftar_aset_unit(unit, &FilterAsetUnit { kondisi: Some("rusak_berat".into()), limit: 50, ..Default::default() })
            .await
            .unwrap();
        assert_eq!(total_rusak, 1);
        let (_, total_cari) = store
            .daftar_aset_unit(unit, &FilterAsetUnit { cari: Some("bpt".into()), limit: 50, ..Default::default() })
            .await
            .unwrap();
        assert_eq!(total_cari, 1);
    }
}
