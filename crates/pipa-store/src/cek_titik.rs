//! Cek titik layanan: konteks wilayah dan aset terpetakan terdekat dari satu titik klik di peta.
//!
//! Status yang dikembalikan adalah indikasi dari jarak ke jaringan yang sudah
//! terpetakan, bukan vonis terlayani/tidak terlayani: jaringan yang belum
//! terpetakan tidak terlihat oleh query ini.

use sqlx::Row;

use crate::{Store, StoreError};

/// Radius pencarian aset terdekat. Di luar ini aset dianggap tidak ada di sekitar titik.
pub const RADIUS_CEK_M: f64 = 2_000.0;
/// Di bawah jarak ini titik dianggap dekat jaringan terpetakan.
pub const JARAK_DEKAT_M: f64 = 100.0;

/// Jenis aset yang dianggap sumber air untuk cek titik.
const JENIS_SUMBER: [&str; 6] = ["reservoir", "intake", "mata_air", "bronkaptering", "menara_air", "sumur_bor"];

#[derive(Debug, Clone, serde::Serialize)]
pub struct DesaTitik {
    pub id: i64,
    pub nama: String,
    pub kecamatan: String,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct UnitTitik {
    pub id: i64,
    pub nama: Option<String>,
    pub sistem_layanan: Option<String>,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct AsetTerdekat {
    pub id: i64,
    pub kode_aset: String,
    pub nama: Option<String>,
    pub jenis: String,
    pub diameter_mm: Option<i32>,
    pub network_id: i64,
    pub jaringan_nama: String,
    pub unit_spam_id: Option<i64>,
    pub unit_nama: Option<String>,
    pub jarak_m: f64,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct CekTitik {
    pub lat: f64,
    pub lng: f64,
    /// Desa tempat titik berada. None berarti di luar batas desa Cianjur yang termuat.
    pub desa: Option<DesaTitik>,
    /// Unit SPAM existing di desa itu (dari sinkron APIAMIS). Kosong bila di luar wilayah.
    pub units: Vec<UnitTitik>,
    pub pipa_terdekat: Option<AsetTerdekat>,
    pub sumber_terdekat: Option<AsetTerdekat>,
    /// Sambungan rumah terdekat. Hanya diisi untuk peran yang boleh membaca data pelanggan.
    pub sr_terdekat: Option<AsetTerdekat>,
    /// Desa titik ini punya pipa terpetakan atau tidak. None bila di luar wilayah.
    pub jaringan_desa_ada: Option<bool>,
    /// Indikasi layanan dari data terpetakan; lihat `status_indikasi`.
    pub status: &'static str,
    pub radius_m: f64,
}

/// Status indikasi dari jarak pipa terdekat dan keberadaan jaringan terpetakan di desa.
///
/// - `di_luar_wilayah`: titik di luar batas desa Cianjur yang termuat.
/// - `dekat_jaringan`: pipa terpetakan dalam `JARAK_DEKAT_M`.
/// - `jauh_dari_jaringan`: ada pipa terpetakan, tetapi lebih jauh dari itu
///   (termasuk di luar radius pencarian, selama desa punya jaringan terpetakan).
/// - `belum_ada_jaringan_desa`: tidak ada pipa terpetakan di desa titik ini.
pub fn status_indikasi(dalam_wilayah: bool, jarak_pipa_m: Option<f64>, jaringan_desa_ada: bool) -> &'static str {
    if !dalam_wilayah {
        return "di_luar_wilayah";
    }
    match jarak_pipa_m {
        Some(j) if j <= JARAK_DEKAT_M => "dekat_jaringan",
        Some(_) => "jauh_dari_jaringan",
        None if jaringan_desa_ada => "jauh_dari_jaringan",
        None => "belum_ada_jaringan_desa",
    }
}

impl Store {
    /// Konteks layanan satu titik. `sertakan_sr` hanya benar untuk peran yang
    /// boleh membaca data pelanggan; SR adalah data pelanggan.
    /// `scope` membatasi aset terdekat, daftar unit, dan keberadaan jaringan
    /// desa ke unit tugas akun kpspam (None = global/publik seperti sebelumnya).
    pub async fn cek_titik(
        &self,
        lat: f64,
        lng: f64,
        sertakan_sr: bool,
        scope: Option<&[i64]>,
    ) -> Result<CekTitik, StoreError> {
        let desa = sqlx::query(
            "SELECT d.id, d.nama, d.kecamatan \
             FROM ref_batas_desa b \
             JOIN ref_desa d ON d.kode_bps = b.kode_bps AND d.aktif \
             WHERE ST_Covers(b.geom, ST_SetSRID(ST_MakePoint($1, $2), 4326)) \
             ORDER BY b.kode_bps LIMIT 1",
        )
        .bind(lng)
        .bind(lat)
        .fetch_optional(&self.pool)
        .await?
        .map(|r| DesaTitik { id: r.get("id"), nama: r.get("nama"), kecamatan: r.get("kecamatan") });

        let units = match &desa {
            Some(d) => sqlx::query(
                "SELECT u.id, u.nama, u.sistem_layanan FROM ref_unit_spam u \
                 WHERE u.desa_id = $1 AND u.aktif \
                   AND ($2::bigint[] IS NULL OR EXISTS ( \
                       SELECT 1 FROM networks n WHERE n.unit_spam_id = u.id AND n.id = ANY($2))) \
                 ORDER BY u.id",
            )
            .bind(d.id)
            .bind(scope.map(|ids| ids.to_vec()))
            .fetch_all(&self.pool)
            .await?
            .iter()
            .map(|r| UnitTitik { id: r.get("id"), nama: r.get("nama"), sistem_layanan: r.get("sistem_layanan") })
            .collect(),
            None => Vec::new(),
        };

        let pipa_terdekat = self.aset_terdekat(lat, lng, &["pipa"], scope).await?;
        let sumber_terdekat = self.aset_terdekat(lat, lng, &JENIS_SUMBER, scope).await?;
        let sr_terdekat = if sertakan_sr { self.aset_terdekat(lat, lng, &["sr"], scope).await? } else { None };

        let jaringan_desa_ada = match &desa {
            Some(d) => Some(
                sqlx::query_scalar::<_, bool>(
                    "SELECT EXISTS (SELECT 1 FROM features f \
                     JOIN networks n ON n.id = f.network_id \
                     WHERE f.feature_type = 'pipa' AND f.deleted_at IS NULL AND n.desa_id = $1 \
                       AND ($2::bigint[] IS NULL OR n.id = ANY($2)))",
                )
                .bind(d.id)
                .bind(scope.map(|ids| ids.to_vec()))
                .fetch_one(&self.pool)
                .await?,
            ),
            None => None,
        };

        let status = status_indikasi(
            desa.is_some(),
            pipa_terdekat.as_ref().map(|p| p.jarak_m),
            jaringan_desa_ada.unwrap_or(false),
        );

        Ok(CekTitik {
            lat,
            lng,
            desa,
            units,
            pipa_terdekat,
            sumber_terdekat,
            sr_terdekat,
            jaringan_desa_ada,
            status,
            radius_m: RADIUS_CEK_M,
        })
    }

    /// Aset terdekat dari jenis-jenis yang diminta, dalam radius pencarian.
    /// Jarak geodesik (geography), bukan derajat.
    async fn aset_terdekat(
        &self,
        lat: f64,
        lng: f64,
        jenis: &[&str],
        scope: Option<&[i64]>,
    ) -> Result<Option<AsetTerdekat>, StoreError> {
        let jenis: Vec<String> = jenis.iter().map(|j| j.to_string()).collect();
        let row = sqlx::query(
            "SELECT f.id, f.kode_aset, f.nama, f.feature_type AS jenis, f.diameter_mm, \
                    f.network_id, n.nama AS jaringan_nama, n.unit_spam_id, u.nama AS unit_nama, \
                    ST_Distance(f.geom::geography, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography) AS jarak_m \
             FROM features f \
             JOIN networks n ON n.id = f.network_id \
             LEFT JOIN ref_unit_spam u ON u.id = n.unit_spam_id \
             WHERE f.feature_type = ANY($3::text[]) AND f.deleted_at IS NULL \
               AND ($5::bigint[] IS NULL OR f.network_id = ANY($5)) \
               AND ST_DWithin(f.geom::geography, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography, $4) \
             ORDER BY jarak_m LIMIT 1",
        )
        .bind(lng)
        .bind(lat)
        .bind(&jenis)
        .bind(RADIUS_CEK_M)
        .bind(scope.map(|ids| ids.to_vec()))
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(|r| AsetTerdekat {
            id: r.get("id"),
            kode_aset: r.get("kode_aset"),
            nama: r.get("nama"),
            jenis: r.get("jenis"),
            diameter_mm: r.get("diameter_mm"),
            network_id: r.get("network_id"),
            jaringan_nama: r.get("jaringan_nama"),
            unit_spam_id: r.get("unit_spam_id"),
            unit_nama: r.get("unit_nama"),
            jarak_m: r.get("jarak_m"),
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::status_indikasi;

    #[test]
    fn status_dari_jarak_dan_jaringan_desa() {
        assert_eq!(status_indikasi(false, Some(10.0), true), "di_luar_wilayah");
        assert_eq!(status_indikasi(true, Some(0.0), false), "dekat_jaringan");
        assert_eq!(status_indikasi(true, Some(100.0), false), "dekat_jaringan");
        assert_eq!(status_indikasi(true, Some(100.1), true), "jauh_dari_jaringan");
        // Tidak ada pipa dalam radius, tetapi desa punya jaringan terpetakan: jauh, bukan belum ada.
        assert_eq!(status_indikasi(true, None, true), "jauh_dari_jaringan");
        assert_eq!(status_indikasi(true, None, false), "belum_ada_jaringan_desa");
    }
}
