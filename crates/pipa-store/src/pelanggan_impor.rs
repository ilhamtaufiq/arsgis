//! Transaksi titik SR baru + pelanggan, impor CSV pelanggan per unit, dan
//! ekspor pelanggan unit.
//!
//! Satu baris impor (dan endpoint pelanggan-dengan-SR) adalah satu transaksi:
//! titik SR, riwayat aset, pelanggan, dan riwayat pelanggan ditulis bersama
//! atau batal bersama. Baris impor lain tidak ikut batal bila satu baris
//! gagal; hasil per baris dilaporkan apa adanya ke pemanggil.
//!
//! Koordinat titik SR baru melewati pemeriksaan batas desa yang sama dengan
//! tambah aset existing (`cek_batas`): unit harus unit SPAM berdesa, desa
//! harus punya poligon batas, dan titik harus di dalam batas itu.

use std::collections::{HashMap, HashSet};

use pipa_core::pelanggan_csv::SumberSrImpor;
use pipa_core::{AsetError, PelangganBaruIsian};
use serde::Serialize;
use serde_json::json;
use sqlx::{Postgres, Row, Transaction};

use crate::aset::{cek_batas, fitur_dari_baris, fitur_geojson, tolak_bila_di_luar, BatasCek, FITUR_COLS};
use crate::pelanggan::{insert_pelanggan_tx, InsertPelangganGalat};
use crate::{PelangganRow, Store, StoreError};

/// Unit tujuan impor/ekspor beserta desanya.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct UnitPelanggan {
    pub network_id: i64,
    pub nama: String,
    pub desa_id: Option<i64>,
    pub desa_nama: Option<String>,
}

/// Hasil endpoint pelanggan dengan titik SR baru.
#[derive(Debug, PartialEq)]
pub enum DenganSrHasil {
    Berhasil(PelangganRow),
    UnitTidakAda,
    /// Aturan bisnis menolak, misalnya titik di luar batas desa unit.
    Ditolak(String),
    NomorMeterDipakai,
}

/// Satu baris impor yang siap commit (sudah lolos pratinjau).
#[derive(Debug, Clone)]
pub struct BarisCommitImpor {
    pub nomor_baris: usize,
    pub isian: PelangganBaruIsian,
    pub sumber_sr: SumberSrImpor,
}

/// Hasil commit satu baris impor.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct HasilCommitBaris {
    pub nomor_baris: usize,
    pub pelanggan_id: Option<i64>,
    pub kode_aset_sr: Option<String>,
    pub galat: Option<String>,
}

/// Satu baris ekspor pelanggan unit, termasuk koordinat titik SR-nya.
#[derive(Debug, Clone, PartialEq)]
pub struct EksporPelangganRow {
    pub nama: String,
    pub alamat: Option<String>,
    pub dusun: Option<String>,
    pub rt: Option<String>,
    pub rw: Option<String>,
    pub no_hp: Option<String>,
    pub nomor_meter: Option<String>,
    pub golongan_tarif: String,
    pub status: String,
    pub kode_aset_sr: String,
    pub lat: f64,
    pub lng: f64,
}

fn pesan_aturan(e: AsetError) -> String {
    match e {
        AsetError::Masukan(m) => m,
        AsetError::Aturan(daftar) => daftar.join("; "),
    }
}

fn geometri_titik(lat: f64, lng: f64) -> serde_json::Value {
    json!({ "type": "Point", "coordinates": [lng, lat] })
}

/// Buat titik SR baru dalam transaksi pemanggil, sesudah pemeriksaan batas
/// desa. Mengembalikan (feature_id, kode_aset) atau pesan penolakan.
async fn buat_sr_tx(
    tx: &mut Transaction<'_, Postgres>,
    network_id: i64,
    lat: f64,
    lng: f64,
    nama: &str,
    oleh: &str,
) -> Result<Result<(i64, String), String>, StoreError> {
    let geometry = geometri_titik(lat, lng);
    let cek = cek_batas(tx, network_id, &geometry).await?;
    if matches!(cek, BatasCek::TidakAda) {
        return Ok(Err("unit SPAM tidak ditemukan".into()));
    }
    if let Some(e) = tolak_bila_di_luar(cek) {
        return Ok(Err(pesan_aturan(e)));
    }
    // kode_aset dibuat trigger migrasi 0014 dalam statement ini.
    let row = sqlx::query(&format!(
        "INSERT INTO features (network_id, feature_type, geom, nama) \
         VALUES ($1, 'sr', ST_SetSRID(ST_GeomFromGeoJSON($2), 4326), $3) \
         RETURNING {FITUR_COLS}"
    ))
    .bind(network_id)
    .bind(geometry.to_string())
    .bind(nama)
    .fetch_one(&mut **tx)
    .await?;
    let fitur = fitur_dari_baris(&row)?;
    sqlx::query("INSERT INTO feature_riwayat (feature_id, aksi, diubah_oleh, sesudah) VALUES ($1, 'tambah', $2, $3)")
        .bind(fitur.id)
        .bind(oleh)
        .bind(fitur_geojson(&fitur))
        .execute(&mut **tx)
        .await?;
    Ok(Ok((fitur.id, fitur.kode_aset)))
}

/// Titik SR existing unit ini berdasarkan kode aset, dalam transaksi pemanggil.
async fn sr_dari_kode_tx(
    tx: &mut Transaction<'_, Postgres>,
    network_id: i64,
    kode: &str,
) -> Result<Option<(i64, String)>, StoreError> {
    let row = sqlx::query(
        "SELECT id, kode_aset FROM features \
         WHERE network_id = $1 AND kode_aset = $2 AND feature_type = 'sr' AND deleted_at IS NULL",
    )
    .bind(network_id)
    .bind(kode)
    .fetch_optional(&mut **tx)
    .await?;
    Ok(row.map(|r| (r.get("id"), r.get("kode_aset"))))
}

impl Store {
    /// Unit tujuan impor/ekspor. None bila jaringan tidak ada.
    pub async fn unit_pelanggan(&self, network_id: i64) -> Result<Option<UnitPelanggan>, StoreError> {
        let row = sqlx::query(
            "SELECT n.id, n.nama, n.desa_id, d.nama AS desa_nama \
             FROM networks n LEFT JOIN ref_desa d ON d.id = n.desa_id WHERE n.id = $1",
        )
        .bind(network_id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(|r| UnitPelanggan {
            network_id: r.get("id"),
            nama: r.get("nama"),
            desa_id: r.get("desa_id"),
            desa_nama: r.get("desa_nama"),
        }))
    }

    /// Nomor meter yang sudah dipakai pelanggan mana pun. Indeks unik nomor
    /// meter bersifat global, jadi pratinjau memeriksa global juga; pesan ke
    /// pengguna tidak menyebut unit pemiliknya.
    pub async fn meter_terpakai(&self, meter: &[String]) -> Result<HashSet<String>, StoreError> {
        if meter.is_empty() {
            return Ok(HashSet::new());
        }
        let rows: Vec<String> = sqlx::query_scalar("SELECT nomor_meter FROM pelanggan WHERE nomor_meter = ANY($1)")
            .bind(meter)
            .fetch_all(&self.pool)
            .await?;
        Ok(rows.into_iter().collect())
    }

    /// Kode aset SR yang ada di unit ini, dipetakan ke feature_id-nya.
    pub async fn sr_kode_di_unit(&self, network_id: i64, kode: &[String]) -> Result<HashMap<String, i64>, StoreError> {
        if kode.is_empty() {
            return Ok(HashMap::new());
        }
        let rows = sqlx::query(
            "SELECT id, kode_aset FROM features \
             WHERE network_id = $1 AND kode_aset = ANY($2) AND feature_type = 'sr' AND deleted_at IS NULL",
        )
        .bind(network_id)
        .bind(kode)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.iter().map(|r| (r.get("kode_aset"), r.get("id"))).collect())
    }

    /// Apakah tiap titik berada dalam batas desa unit, untuk pratinjau impor.
    /// Elemen kedua terisi pesan bila unitnya sendiri tidak bisa menerima
    /// titik baru (bukan unit SPAM berdesa, atau desa belum punya batas);
    /// dalam keadaan itu semua titik bernilai false.
    pub async fn koordinat_dalam_batas(
        &self,
        network_id: i64,
        titik: &[(f64, f64)],
    ) -> Result<(Vec<bool>, Option<String>), StoreError> {
        if titik.is_empty() {
            return Ok((Vec::new(), None));
        }
        let info = sqlx::query(
            "SELECT n.unit_spam_id IS NOT NULL AND n.desa_id IS NOT NULL AS unit, \
                    d.nama AS desa, b.kode_bps IS NOT NULL AS punya_batas \
             FROM networks n \
             LEFT JOIN ref_desa d ON d.id = n.desa_id \
             LEFT JOIN ref_batas_desa b ON b.kode_bps = d.kode_bps \
             WHERE n.id = $1",
        )
        .bind(network_id)
        .fetch_optional(&self.pool)
        .await?;
        let Some(info) = info else {
            return Ok((vec![false; titik.len()], Some("unit SPAM tidak ditemukan".into())));
        };
        if !info.try_get::<bool, _>("unit")? {
            return Ok((
                vec![false; titik.len()],
                Some(
                    "jaringan ini bukan unit SPAM yang punya desa, sehingga batas wilayah tidak bisa diperiksa".into(),
                ),
            ));
        }
        if !info.try_get::<bool, _>("punya_batas")? {
            let desa: Option<String> = info.try_get("desa")?;
            return Ok((
                vec![false; titik.len()],
                Some(format!(
                    "desa {} belum punya batas wilayah, sehingga titik SR baru tidak bisa ditambah",
                    desa.unwrap_or_default()
                )),
            ));
        }
        let lngs: Vec<f64> = titik.iter().map(|&(_, lng)| lng).collect();
        let lats: Vec<f64> = titik.iter().map(|&(lat, _)| lat).collect();
        let rows = sqlx::query(
            "SELECT t.ord, COALESCE(ST_Covers(b.geom, ST_SetSRID(ST_MakePoint(t.lng, t.lat), 4326)), false) AS dalam \
             FROM networks n \
             JOIN ref_desa d ON d.id = n.desa_id \
             JOIN ref_batas_desa b ON b.kode_bps = d.kode_bps \
             CROSS JOIN unnest($2::float8[], $3::float8[]) WITH ORDINALITY AS t(lng, lat, ord) \
             WHERE n.id = $1 ORDER BY t.ord",
        )
        .bind(network_id)
        .bind(&lngs)
        .bind(&lats)
        .fetch_all(&self.pool)
        .await?;
        let dalam: Vec<bool> = rows.iter().map(|r| r.get("dalam")).collect();
        // Jumlah baris harus sama dengan jumlah titik; bila tidak, gagal tertutup.
        if dalam.len() != titik.len() {
            return Ok((vec![false; titik.len()], Some("pemeriksaan batas desa gagal".into())));
        }
        Ok((dalam, None))
    }

    /// Tambah pelanggan sekaligus titik SR barunya dalam satu transaksi.
    /// Gagal di langkah mana pun membatalkan keduanya. Desa pelanggan
    /// mengikuti isian, atau desa unit bila isian tidak menyebut desa.
    pub async fn tambah_pelanggan_dengan_sr(
        &self,
        network_id: i64,
        lat: f64,
        lng: f64,
        mut isian: PelangganBaruIsian,
        oleh: &str,
    ) -> Result<DenganSrHasil, StoreError> {
        let Some(unit) = self.unit_pelanggan(network_id).await? else {
            return Ok(DenganSrHasil::UnitTidakAda);
        };
        if isian.desa_id.is_none() {
            isian.desa_id = unit.desa_id;
        }
        let mut tx = self.pool.begin().await?;
        let (sr_id, _kode) = match buat_sr_tx(&mut tx, network_id, lat, lng, &isian.nama, oleh).await? {
            Ok(hasil) => hasil,
            Err(pesan) => return Ok(DenganSrHasil::Ditolak(pesan)),
        };
        let pelanggan_id = match insert_pelanggan_tx(&mut tx, &isian.ke_isian(sr_id), oleh).await {
            Ok(id) => id,
            // Transaksi dibuang di sini: titik SR yang baru dibuat ikut batal.
            Err(InsertPelangganGalat::NomorMeterDipakai) => return Ok(DenganSrHasil::NomorMeterDipakai),
            Err(InsertPelangganGalat::Store(e)) => return Err(e),
        };
        tx.commit().await?;
        Ok(match self.get_pelanggan(pelanggan_id).await? {
            Some(row) => DenganSrHasil::Berhasil(row),
            None => {
                return Err(StoreError::Data(format!(
                    "pelanggan {pelanggan_id} hilang setelah ditambah"
                )))
            }
        })
    }

    /// Commit baris impor yang lolos pratinjau. Tiap baris satu transaksi;
    /// kegagalan satu baris (meter keburu dipakai, kode SR hilang, titik di
    /// luar batas) dilaporkan per baris dan tidak membatalkan baris lain.
    /// Resolusi kode/koordinat dan batas diperiksa ulang di dalam transaksi,
    /// bukan mengandalkan hasil pratinjau.
    pub async fn commit_impor_pelanggan(
        &self,
        network_id: i64,
        baris: &[BarisCommitImpor],
        oleh: &str,
    ) -> Result<Vec<HasilCommitBaris>, StoreError> {
        let unit = self.unit_pelanggan(network_id).await?;
        let mut hasil = Vec::with_capacity(baris.len());
        for b in baris {
            let gagal = |galat: String| HasilCommitBaris {
                nomor_baris: b.nomor_baris,
                pelanggan_id: None,
                kode_aset_sr: None,
                galat: Some(galat),
            };
            let Some(unit) = &unit else {
                hasil.push(gagal("unit SPAM tidak ditemukan".into()));
                continue;
            };
            match self.commit_satu_baris(network_id, unit.desa_id, b, oleh).await {
                Ok((pelanggan_id, kode)) => hasil.push(HasilCommitBaris {
                    nomor_baris: b.nomor_baris,
                    pelanggan_id: Some(pelanggan_id),
                    kode_aset_sr: Some(kode),
                    galat: None,
                }),
                Err(CommitBarisGalat::Pesan(pesan)) => hasil.push(gagal(pesan)),
                Err(CommitBarisGalat::Store(e)) => return Err(e),
            }
        }
        Ok(hasil)
    }

    async fn commit_satu_baris(
        &self,
        network_id: i64,
        desa_unit: Option<i64>,
        b: &BarisCommitImpor,
        oleh: &str,
    ) -> Result<(i64, String), CommitBarisGalat> {
        let mut tx = self.pool.begin().await?;
        let (sr_id, kode) = match &b.sumber_sr {
            SumberSrImpor::Koordinat { lat, lng } => buat_sr_tx(&mut tx, network_id, *lat, *lng, &b.isian.nama, oleh)
                .await?
                .map_err(CommitBarisGalat::Pesan)?,
            SumberSrImpor::KodeAset(kode) => sr_dari_kode_tx(&mut tx, network_id, kode).await?.ok_or_else(|| {
                CommitBarisGalat::Pesan(format!("kode_aset_sr {kode} tidak ditemukan sebagai titik SR unit ini"))
            })?,
            SumberSrImpor::KodeAtauKoordinat { kode, lat, lng } => {
                match sr_dari_kode_tx(&mut tx, network_id, kode).await? {
                    Some(ada) => ada,
                    None => buat_sr_tx(&mut tx, network_id, *lat, *lng, &b.isian.nama, oleh)
                        .await?
                        .map_err(CommitBarisGalat::Pesan)?,
                }
            }
        };
        let mut isian = b.isian.clone();
        if isian.desa_id.is_none() {
            isian.desa_id = desa_unit;
        }
        let pelanggan_id = match insert_pelanggan_tx(&mut tx, &isian.ke_isian(sr_id), oleh).await {
            Ok(id) => id,
            Err(InsertPelangganGalat::NomorMeterDipakai) => {
                return Err(CommitBarisGalat::Pesan(
                    "nomor meter sudah dipakai pelanggan lain".into(),
                ));
            }
            Err(InsertPelangganGalat::Store(e)) => return Err(CommitBarisGalat::Store(e)),
        };
        tx.commit().await?;
        Ok((pelanggan_id, kode))
    }

    /// Semua pelanggan satu unit untuk ekspor CSV, urut nama. Tanpa batas
    /// baris daftar biasa karena ekspor memang mengambil seluruh unit.
    pub async fn ekspor_pelanggan_unit(&self, network_id: i64) -> Result<Vec<EksporPelangganRow>, StoreError> {
        let rows = sqlx::query(
            "SELECT p.nama, p.alamat, p.dusun, p.rt, p.rw, p.no_hp, p.nomor_meter, \
                    p.golongan_tarif, p.status, f.kode_aset AS kode_aset_sr, \
                    ST_Y(f.geom) AS lat, ST_X(f.geom) AS lng \
             FROM pelanggan p JOIN features f ON f.id = p.sr_feature_id \
             WHERE f.network_id = $1 \
             ORDER BY p.nama, p.id",
        )
        .bind(network_id)
        .fetch_all(&self.pool)
        .await?;
        rows.iter()
            .map(|r| {
                Ok(EksporPelangganRow {
                    nama: r.try_get("nama")?,
                    alamat: r.try_get("alamat")?,
                    dusun: r.try_get("dusun")?,
                    rt: r.try_get("rt")?,
                    rw: r.try_get("rw")?,
                    no_hp: r.try_get("no_hp")?,
                    nomor_meter: r.try_get("nomor_meter")?,
                    golongan_tarif: r.try_get("golongan_tarif")?,
                    status: r.try_get("status")?,
                    kode_aset_sr: r.try_get("kode_aset_sr")?,
                    lat: r.try_get("lat")?,
                    lng: r.try_get("lng")?,
                })
            })
            .collect()
    }
}

enum CommitBarisGalat {
    Pesan(String),
    Store(StoreError),
}

impl From<StoreError> for CommitBarisGalat {
    fn from(e: StoreError) -> Self {
        CommitBarisGalat::Store(e)
    }
}

impl From<sqlx::Error> for CommitBarisGalat {
    fn from(e: sqlx::Error) -> Self {
        CommitBarisGalat::Store(e.into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use pipa_core::{validasi_pelanggan_baru, PelangganBaruMasukan};
    use sqlx::PgPool;

    fn isian_baru(nama: &str, meter: Option<&str>) -> PelangganBaruIsian {
        validasi_pelanggan_baru(&PelangganBaruMasukan {
            nama: nama.into(),
            alamat: None,
            nomor_meter: meter.map(str::to_string),
            golongan_tarif: "rumah_tangga".into(),
            status: None,
            desa_id: None,
            dusun: Some("Krajan".into()),
            no_hp: Some("081234567890".into()),
            rt: Some("001".into()),
            rw: Some("002".into()),
        })
        .unwrap()
    }

    /// Unit SPAM berdesa dengan poligon batas persegi di sekitar (107.1, -6.8).
    async fn unit_berbatas(pool: &PgPool) -> i64 {
        sqlx::query(
            "INSERT INTO ref_batas_desa (kode_bps, kecamatan, desa, geom) VALUES \
             ('3203012001', 'Kec', 'Desa Uji', \
              ST_Multi(ST_SetSRID(ST_MakeEnvelope(107.0, -6.9, 107.2, -6.7), 4326)))",
        )
        .execute(pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO ref_desa (id, nama, kecamatan, kode_bps) VALUES (21, 'Desa Uji', 'Kec', '3203012001')",
        )
        .execute(pool)
        .await
        .unwrap();
        sqlx::query_scalar("INSERT INTO networks (nama, unit_spam_id, desa_id) VALUES ('Unit Uji', 1, 21) RETURNING id")
            .fetch_one(pool)
            .await
            .unwrap()
    }

    /// Butuh DATABASE_URL ke PostgreSQL dengan PostGIS (sqlx membuat database uji sementara).
    /// Jalankan: `cargo test -p pipa-store -- --ignored`
    #[ignore = "butuh database PostgreSQL"]
    #[sqlx::test(migrator = "crate::MIGRATOR")]
    async fn transaksi_sr_pelanggan_atomik_dan_impor_per_baris(pool: PgPool) {
        let store = Store::from_pool(pool.clone());
        let unit = unit_berbatas(&pool).await;

        // Titik di dalam batas: SR + pelanggan + kontak/RT/RW tersimpan.
        let p1 = match store
            .tambah_pelanggan_dengan_sr(unit, -6.8, 107.1, isian_baru("Siti Aminah", Some("M-1")), "op1")
            .await
            .unwrap()
        {
            DenganSrHasil::Berhasil(p) => p,
            other => panic!("{other:?}"),
        };
        assert_eq!(p1.no_hp.as_deref(), Some("081234567890"));
        assert_eq!((p1.rt.as_deref(), p1.rw.as_deref()), (Some("001"), Some("002")));
        assert_eq!(p1.desa_id, Some(21));
        assert_eq!(p1.network_id, unit);

        // Nomor meter bentrok: pelanggan batal DAN titik SR barunya ikut batal.
        let sr_sebelum: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM features WHERE feature_type = 'sr'")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(
            store
                .tambah_pelanggan_dengan_sr(unit, -6.81, 107.11, isian_baru("Budi", Some("M-1")), "op1")
                .await
                .unwrap(),
            DenganSrHasil::NomorMeterDipakai
        );
        let sr_sesudah: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM features WHERE feature_type = 'sr'")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(sr_sebelum, sr_sesudah);

        // Titik di luar batas desa ditolak, tidak ada yang tersimpan.
        assert!(matches!(
            store
                .tambah_pelanggan_dengan_sr(unit, -6.5, 107.1, isian_baru("Citra", Some("M-2")), "op1")
                .await
                .unwrap(),
            DenganSrHasil::Ditolak(_)
        ));

        // Pratinjau: meter existing, kode SR unit, dan batas koordinat.
        assert!(store.meter_terpakai(&["M-1".into()]).await.unwrap().contains("M-1"));
        assert!(store
            .sr_kode_di_unit(unit, &[p1.kode_aset_sr.clone()])
            .await
            .unwrap()
            .contains_key(&p1.kode_aset_sr));
        let (dalam, alasan) = store
            .koordinat_dalam_batas(unit, &[(-6.8, 107.1), (-6.5, 107.1)])
            .await
            .unwrap();
        assert_eq!(dalam, vec![true, false]);
        assert!(alasan.is_none());

        // Commit impor: baris koordinat, baris kode existing, baris kode
        // hilang, dan baris meter bentrok. Yang gagal tidak membatalkan lain.
        let baris = vec![
            BarisCommitImpor {
                nomor_baris: 2,
                isian: isian_baru("Dedi", Some("M-3")),
                sumber_sr: SumberSrImpor::Koordinat {
                    lat: -6.82,
                    lng: 107.12,
                },
            },
            BarisCommitImpor {
                nomor_baris: 3,
                isian: isian_baru("Euis", Some("M-4")),
                sumber_sr: SumberSrImpor::KodeAset(p1.kode_aset_sr.clone()),
            },
            BarisCommitImpor {
                nomor_baris: 4,
                isian: isian_baru("Fajar", Some("M-5")),
                sumber_sr: SumberSrImpor::KodeAset("0021-sr-999999".into()),
            },
            BarisCommitImpor {
                nomor_baris: 5,
                isian: isian_baru("Gita", Some("M-1")),
                sumber_sr: SumberSrImpor::Koordinat {
                    lat: -6.83,
                    lng: 107.13,
                },
            },
        ];
        let hasil = store.commit_impor_pelanggan(unit, &baris, "op1").await.unwrap();
        assert!(hasil[0].galat.is_none() && hasil[0].kode_aset_sr.is_some());
        assert!(hasil[1].galat.is_none());
        assert_eq!(hasil[1].kode_aset_sr.as_deref(), Some(p1.kode_aset_sr.as_str()));
        assert!(hasil[2].galat.as_deref().unwrap().contains("tidak ditemukan"));
        assert!(hasil[3].galat.as_deref().unwrap().contains("nomor meter"));

        // Ekspor unit memuat pelanggan berhasil saja, dengan koordinat SR.
        let ekspor = store.ekspor_pelanggan_unit(unit).await.unwrap();
        assert_eq!(ekspor.len(), 3);
        let siti = ekspor.iter().find(|e| e.nama == "Siti Aminah").unwrap();
        assert!((siti.lat - -6.8).abs() < 1e-9 && (siti.lng - 107.1).abs() < 1e-9);
        assert_eq!(siti.no_hp.as_deref(), Some("081234567890"));

        // Pelanggan dari SR untuk panel peta.
        let (sr, pelanggan) = store.pelanggan_dari_sr(p1.sr_feature_id).await.unwrap().unwrap();
        assert_eq!(sr.network_id, unit);
        assert_eq!(pelanggan.len(), 2);
    }
}
