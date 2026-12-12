//! Sinkron data referensi SPM air minum dari Arumanis (APIAMIS), dan pembaca batas desa GeoJSON.
//! Hanya membaca dari Arumanis. Tidak bergantung pada database arsgis.

use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Deserializer};
use serde_json::Value;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum SyncError {
    #[error("permintaan ke Arumanis gagal: {0}")]
    Http(#[from] reqwest::Error),
    #[error("Arumanis menjawab {status} untuk {url}")]
    Status { status: u16, url: String },
    #[error("data dari Arumanis tidak sesuai format: {0}")]
    Format(String),
    #[error("GeoJSON batas desa tidak valid: {0}")]
    Geojson(String),
}

/// Angka dari Arumanis bisa berupa angka, string angka, atau null. Null dan teks tidak valid menjadi 0.
fn lenient_i64<'de, D: Deserializer<'de>>(d: D) -> Result<i64, D::Error> {
    Ok(match Value::deserialize(d)? {
        Value::Number(n) => n.as_i64().or_else(|| n.as_f64().map(|f| f as i64)).unwrap_or(0),
        Value::String(s) => s.trim().parse::<f64>().map(|f| f as i64).unwrap_or(0),
        Value::Bool(b) => i64::from(b),
        _ => 0,
    })
}

fn lenient_bool<'de, D: Deserializer<'de>>(d: D) -> Result<bool, D::Error> {
    Ok(match Value::deserialize(d)? {
        Value::Bool(b) => b,
        Value::Number(n) => n.as_i64().unwrap_or(0) != 0,
        Value::String(s) => matches!(s.trim(), "1" | "true"),
        _ => false,
    })
}

/// Baris `GET /api/public/spam-units/map-stats`: ringkasan capaian per desa.
#[derive(Debug, Clone, Deserialize)]
pub struct DesaStat {
    pub desa_id: i64,
    pub desa: Option<String>,
    pub kecamatan: Option<String>,
    #[serde(default, deserialize_with = "lenient_i64")]
    pub target: i64,
    #[serde(default, deserialize_with = "lenient_i64")]
    pub unit_count: i64,
    #[serde(default, deserialize_with = "lenient_i64")]
    pub sr: i64,
    #[serde(default, deserialize_with = "lenient_i64")]
    pub kk: i64,
    #[serde(default, deserialize_with = "lenient_i64")]
    pub jiwa: i64,
    #[serde(default, deserialize_with = "lenient_i64")]
    pub bjp_master: i64,
    #[serde(default, deserialize_with = "lenient_i64")]
    pub bjp_unit: i64,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct Pengelola {
    pub pokmas: Option<String>,
    pub perdes: Option<String>,
    pub kepala: Option<String>,
    pub bendahara: Option<String>,
    pub sekretaris: Option<String>,
}

impl Pengelola {
    fn is_empty(&self) -> bool {
        [&self.pokmas, &self.perdes, &self.kepala, &self.bendahara, &self.sekretaris]
            .iter()
            .all(|v| clean(v.as_deref()).is_none())
    }
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct Achievement {
    #[serde(default, deserialize_with = "lenient_i64")]
    pub jumlah_sr: i64,
    #[serde(default, deserialize_with = "lenient_i64")]
    pub jumlah_kk: i64,
    #[serde(default, deserialize_with = "lenient_i64")]
    pub jumlah_jiwa: i64,
    #[serde(default, deserialize_with = "lenient_i64")]
    pub jumlah_bjp_kk: i64,
}

/// Teks opsional dari Arumanis: string dipangkas, angka/bool dijadikan teks, kosong/null menjadi None.
fn lenient_opt_string<'de, D: Deserializer<'de>>(d: D) -> Result<Option<String>, D::Error> {
    Ok(match Value::deserialize(d)? {
        Value::String(s) => clean(Some(&s)),
        Value::Number(n) => Some(n.to_string()),
        Value::Bool(b) => Some(b.to_string()),
        _ => None,
    })
}

/// Capaian existing satu tahun dari field `capaian_per_tahun` (data tabular, tanpa koordinat).
/// Semua field opsional/toleran: API lama tidak mengirimnya, nama alias wajar ikut diterima.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct CapaianTahun {
    #[serde(default, deserialize_with = "lenient_opt_i64")]
    pub tahun: Option<i64>,
    #[serde(default, alias = "jumlah_sr", deserialize_with = "lenient_i64")]
    pub sr: i64,
    #[serde(default, alias = "jumlah_kk", deserialize_with = "lenient_i64")]
    pub kk: i64,
    #[serde(default, alias = "jumlah_jiwa", deserialize_with = "lenient_i64")]
    pub jiwa: i64,
    #[serde(default, alias = "bjp_kk", alias = "jumlah_bjp_kk", deserialize_with = "lenient_i64")]
    pub bjp: i64,
    #[serde(default, alias = "nilai_anggaran", alias = "pagu", deserialize_with = "lenient_opt_i64")]
    pub anggaran: Option<i64>,
    #[serde(default, alias = "sumber_dana", deserialize_with = "lenient_opt_string")]
    pub sumber: Option<String>,
}

/// Baris `GET /api/spam-units`, hanya kolom yang dipakai arsgis.
/// Field existing SPM (anggaran, capaian per tahun, status, tahun dibangun, lokasi) bersifat aditif:
/// absen di API lama berarti kosong, bukan error. Nama utama yang diasumsikan tercantum di field,
/// alias wajar diterima agar selisih nama dengan APIAMIS tidak menggagalkan sinkron.
#[derive(Debug, Clone, Deserialize)]
pub struct Unit {
    pub id: i64,
    #[serde(deserialize_with = "lenient_i64")]
    pub desa_id: i64,
    pub name: Option<String>,
    pub sistem_layanan: Option<String>,
    pub sumber_dana: Option<String>,
    #[serde(default, deserialize_with = "lenient_bool")]
    pub is_simspam: bool,
    pub pengelola: Option<Pengelola>,
    #[serde(default)]
    pub achievements: Vec<Achievement>,
    #[serde(default, alias = "total_anggaran", deserialize_with = "lenient_opt_i64")]
    pub anggaran_total: Option<i64>,
    #[serde(default, alias = "capaian_tahunan", alias = "riwayat_capaian")]
    pub capaian_per_tahun: Vec<CapaianTahun>,
    #[serde(default, alias = "status_unit", deserialize_with = "lenient_opt_string")]
    pub status: Option<String>,
    #[serde(default, alias = "tahun_pembangunan", alias = "tahun_bangun", deserialize_with = "lenient_opt_i64")]
    pub tahun_dibangun: Option<i64>,
    #[serde(default, deserialize_with = "lenient_opt_string")]
    pub lokasi: Option<String>,
    #[serde(default, alias = "detail_lokasi", deserialize_with = "lenient_opt_string")]
    pub lokasi_detail: Option<String>,
}

/// Capaian unit: jumlah seluruh rekam tahunan (acuan s/d 2025 + integrasi 2026+), sama dengan Arumanis.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Capaian {
    pub sr: i64,
    pub kk: i64,
    pub jiwa: i64,
    pub bjp_kk: i64,
}

impl Unit {
    pub fn capaian(&self) -> Capaian {
        self.achievements.iter().fold(Capaian::default(), |acc, a| Capaian {
            sr: acc.sr + a.jumlah_sr,
            kk: acc.kk + a.jumlah_kk,
            jiwa: acc.jiwa + a.jumlah_jiwa,
            bjp_kk: acc.bjp_kk + a.jumlah_bjp_kk,
        })
    }
}

/// Pokmas tingkat desa. Di Arumanis pengelola disimpan per unit, jadi arsgis menurunkannya per desa.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct PokmasDesa {
    pub desa_id: i64,
    pub nama: Option<String>,
    pub perdes: Option<String>,
    pub kepala: Option<String>,
    pub bendahara: Option<String>,
    pub sekretaris: Option<String>,
    /// True bila unit-unit di desa ini mencatat nama Pokmas yang berbeda.
    pub konflik: bool,
    /// Unit yang punya data pengelola, urut id.
    pub sumber_unit_ids: Vec<i64>,
}

fn clean(v: Option<&str>) -> Option<String> {
    v.map(str::trim).filter(|s| !s.is_empty() && *s != "-").map(str::to_string)
}

/// Kunci pembanding nama wilayah: huruf kecil, hanya huruf dan angka.
/// SQL padanannya: `regexp_replace(lower(x), '[^a-z0-9]', '', 'g')`.
pub fn normalize(s: &str) -> String {
    s.to_lowercase().chars().filter(|c| c.is_ascii_alphanumeric()).collect()
}

/// Satu Pokmas per desa: diambil dari unit dengan id terkecil yang punya data pengelola.
/// Desa yang unitnya tidak punya data pengelola tetap muncul dengan field kosong.
pub fn derive_pokmas(units: &[Unit]) -> Vec<PokmasDesa> {
    let mut by_desa: BTreeMap<i64, Vec<&Unit>> = BTreeMap::new();
    for u in units {
        by_desa.entry(u.desa_id).or_default().push(u);
    }

    by_desa
        .into_iter()
        .map(|(desa_id, mut list)| {
            list.sort_by_key(|u| u.id);
            let with_data: Vec<&Unit> = list
                .iter()
                .copied()
                .filter(|u| u.pengelola.as_ref().is_some_and(|p| !p.is_empty()))
                .collect();
            let names: BTreeSet<String> = with_data
                .iter()
                .filter_map(|u| clean(u.pengelola.as_ref()?.pokmas.as_deref()))
                .map(|n| normalize(&n))
                .collect();

            let primary = with_data.first().and_then(|u| u.pengelola.clone()).unwrap_or_default();
            PokmasDesa {
                desa_id,
                nama: clean(primary.pokmas.as_deref()),
                perdes: clean(primary.perdes.as_deref()),
                kepala: clean(primary.kepala.as_deref()),
                bendahara: clean(primary.bendahara.as_deref()),
                sekretaris: clean(primary.sekretaris.as_deref()),
                konflik: names.len() > 1,
                sumber_unit_ids: with_data.iter().map(|u| u.id).collect(),
            }
        })
        .collect()
}

/// Satu poligon desa dari GeoJSON BPS (properti `village_code`, `district`, `village`).
#[derive(Debug, Clone)]
pub struct BatasDesa {
    pub kode_bps: String,
    pub kecamatan: String,
    pub desa: String,
    pub geometry: Value,
}

pub fn parse_batas_desa(json: &str) -> Result<Vec<BatasDesa>, SyncError> {
    let root: Value = serde_json::from_str(json).map_err(|e| SyncError::Geojson(e.to_string()))?;
    let features = root
        .get("features")
        .and_then(Value::as_array)
        .ok_or_else(|| SyncError::Geojson("tidak ada FeatureCollection.features".into()))?;

    let mut out = Vec::with_capacity(features.len());
    for (i, f) in features.iter().enumerate() {
        let props = f.get("properties").cloned().unwrap_or(Value::Null);
        let text = |k: &str| props.get(k).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).map(str::to_string);
        let (Some(kode_bps), Some(kecamatan), Some(desa)) = (text("village_code"), text("district"), text("village")) else {
            return Err(SyncError::Geojson(format!("fitur ke-{i} tanpa village_code, district, atau village")));
        };
        let geometry = f.get("geometry").cloned().unwrap_or(Value::Null);
        let kind = geometry.get("type").and_then(Value::as_str).unwrap_or("");
        if kind != "Polygon" && kind != "MultiPolygon" {
            return Err(SyncError::Geojson(format!("fitur {kode_bps} bukan Polygon/MultiPolygon")));
        }
        out.push(BatasDesa { kode_bps, kecamatan, desa, geometry });
    }
    Ok(out)
}

/// Angka opsional dari Arumanis: null, angka, atau string angka. Teks lain dianggap kosong.
fn lenient_opt_i64<'de, D: Deserializer<'de>>(d: D) -> Result<Option<i64>, D::Error> {
    Ok(match Value::deserialize(d)? {
        Value::Number(n) => n.as_i64().or_else(|| n.as_f64().map(|f| f as i64)),
        Value::String(s) => s.trim().parse::<f64>().ok().map(|f| f as i64),
        _ => None,
    })
}

/// Baris `GET /api/public/v1/pekerjaan` (scope `pekerjaan:read`): ringkas, tanpa pagu dan catatan.
/// `tahun` belum ada di respons publik. Dibaca bila suatu saat ditambahkan, jika tidak ada dibiarkan kosong.
#[derive(Debug, Clone, Deserialize)]
pub struct Pekerjaan {
    #[serde(deserialize_with = "lenient_i64")]
    pub id: i64,
    pub nama_paket: Option<String>,
    #[serde(default, deserialize_with = "lenient_opt_i64")]
    pub desa_id: Option<i64>,
    #[serde(default, deserialize_with = "lenient_opt_i64")]
    pub tahun: Option<i64>,
}

/// Klien baca Arumanis. Dua cara masuk untuk endpoint yang butuh login:
/// - `api_key` (disarankan untuk layanan): header `X-API-Key`, jalur `/public/v1/*`, tidak kedaluwarsa.
/// - `token` (Sanctum, umur terbatas): header Bearer, jalur internal. Dipakai bila tidak ada kunci API.
pub struct ArumanisClient {
    http: reqwest::Client,
    base: String,
    token: Option<String>,
    api_key: Option<String>,
}

/// Jalur daftar unit SPAM: jalur publik bila memakai kunci API, jalur internal bila memakai token.
pub fn units_path(use_api_key: bool) -> &'static str {
    if use_api_key {
        "/public/v1/spam-units"
    } else {
        "/spam-units"
    }
}

/// Kunci API apa adanya tanpa spasi di ujung (sering ikut tersalin). Kosong menjadi tidak ada.
pub fn normalize_api_key(key: &str) -> Option<String> {
    let k = key.trim();
    (!k.is_empty()).then(|| k.to_string())
}

#[derive(Deserialize)]
struct Envelope<T> {
    data: T,
    #[serde(default)]
    meta: Option<Meta>,
}

#[derive(Deserialize)]
struct Meta {
    #[serde(default, deserialize_with = "lenient_i64")]
    last_page: i64,
}

/// Token Sanctum berbentuk `id|rahasia`. Nilai yang disalin dari cookie Arumanis di-URL-encode
/// (`id%7Crahasia`) dan akan ditolak sebagai Bearer, jadi dikembalikan ke bentuk aslinya.
pub fn normalize_token(token: &str) -> String {
    token.trim().replace("%7C", "|").replace("%7c", "|")
}

impl ArumanisClient {
    pub fn new(base: &str, token: Option<String>) -> Result<Self, SyncError> {
        Self::with_credentials(base, token, None)
    }

    /// `api_key` menang bila keduanya ada: kunci tidak kedaluwarsa, token Sanctum kedaluwarsa dalam beberapa jam.
    pub fn with_credentials(base: &str, token: Option<String>, api_key: Option<String>) -> Result<Self, SyncError> {
        let http = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(60))
            .user_agent("arsgis-sync")
            .build()?;
        let token = token.map(|t| normalize_token(&t)).filter(|t| !t.is_empty());
        let api_key = api_key.and_then(|k| normalize_api_key(&k));
        Ok(Self { http, base: base.trim_end_matches('/').to_string(), token, api_key })
    }

    pub fn has_token(&self) -> bool {
        self.token.is_some()
    }

    /// Kunci API terpasang. Daftar pekerjaan hanya tersedia lewat jalur kunci API.
    pub fn has_api_key(&self) -> bool {
        self.api_key.is_some()
    }

    /// Ada kunci API atau token, jadi endpoint yang butuh login (unit SPAM, Pokmas) bisa dipanggil.
    pub fn has_credentials(&self) -> bool {
        self.api_key.is_some() || self.token.is_some()
    }

    async fn get<T: for<'de> Deserialize<'de>>(&self, path: &str) -> Result<Envelope<T>, SyncError> {
        let url = format!("{}{}", self.base, path);
        let mut req = self.http.get(&url).header("Accept", "application/json");
        if let Some(k) = &self.api_key {
            req = req.header("X-API-Key", k);
        } else if let Some(t) = &self.token {
            req = req.bearer_auth(t);
        }
        let res = req.send().await?;
        if !res.status().is_success() {
            return Err(SyncError::Status { status: res.status().as_u16(), url });
        }
        let body = res.text().await?;
        serde_json::from_str(&body).map_err(|e| SyncError::Format(format!("{path}: {e}")))
    }

    /// Ringkasan capaian per desa. Endpoint publik, tidak butuh token.
    pub async fn desa_stats(&self) -> Result<Vec<DesaStat>, SyncError> {
        Ok(self.get::<Vec<DesaStat>>("/public/spam-units/map-stats").await?.data)
    }

    /// Semua pekerjaan (nama paket) dari `/public/v1/pekerjaan`. Butuh kunci API dengan scope `pekerjaan:read`.
    /// Kunci tanpa scope itu menjawab 403, yang dilaporkan pemanggil sebagai `SyncError::Status`.
    pub async fn pekerjaan(&self) -> Result<Vec<Pekerjaan>, SyncError> {
        if !self.has_api_key() {
            return Err(SyncError::Format("daftar pekerjaan butuh ARUMANIS_API_KEY dengan scope pekerjaan:read".into()));
        }
        let mut out = Vec::new();
        let mut page = 1;
        loop {
            let env = self.get::<Vec<Pekerjaan>>(&format!("/public/v1/pekerjaan?per_page=200&page={page}")).await?;
            let last = env.meta.map(|m| m.last_page).unwrap_or(1).max(1);
            out.extend(env.data);
            if page >= last {
                break;
            }
            page += 1;
        }
        Ok(out)
    }

    /// Semua unit SPAM beserta pengelola dan capaian. Butuh token.
    pub async fn units(&self) -> Result<Vec<Unit>, SyncError> {
        let mut out = Vec::new();
        let mut page = 1;
        loop {
            let path = units_path(self.api_key.is_some());
            let env = self.get::<Vec<Unit>>(&format!("{path}?per_page=200&page={page}")).await?;
            let last = env.meta.map(|m| m.last_page).unwrap_or(1).max(1);
            out.extend(env.data);
            if page >= last {
                break;
            }
            page += 1;
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unit(id: i64, desa_id: i64, pokmas: Option<&str>, kepala: Option<&str>) -> Unit {
        Unit {
            id,
            desa_id,
            name: None,
            sistem_layanan: None,
            sumber_dana: None,
            is_simspam: false,
            pengelola: Some(Pengelola {
                pokmas: pokmas.map(String::from),
                kepala: kepala.map(String::from),
                ..Default::default()
            }),
            achievements: vec![],
            anggaran_total: None,
            capaian_per_tahun: vec![],
            status: None,
            tahun_dibangun: None,
            lokasi: None,
            lokasi_detail: None,
        }
    }

    #[test]
    fn normalize_ignores_case_and_punctuation() {
        assert_eq!(normalize("Cikidang Bayang-bang"), "cikidangbayangbang");
        assert_eq!(normalize("CAMPAKA MULYA"), normalize("Campaka Mulya"));
    }

    #[test]
    fn pokmas_single_unit() {
        let p = derive_pokmas(&[unit(5, 1, Some(" Tirta Jaya "), Some("Asep"))]);
        assert_eq!(p.len(), 1);
        assert_eq!(p[0].nama.as_deref(), Some("Tirta Jaya"));
        assert!(!p[0].konflik);
        assert_eq!(p[0].sumber_unit_ids, vec![5]);
    }

    #[test]
    fn pokmas_takes_lowest_unit_and_flags_conflict() {
        let p = derive_pokmas(&[unit(9, 1, Some("Mekar Sari"), None), unit(3, 1, Some("Tirta Jaya"), None)]);
        assert_eq!(p[0].nama.as_deref(), Some("Tirta Jaya"));
        assert!(p[0].konflik);
        assert_eq!(p[0].sumber_unit_ids, vec![3, 9]);
    }

    #[test]
    fn pokmas_same_name_different_spelling_is_not_conflict() {
        let p = derive_pokmas(&[unit(1, 1, Some("TIRTA JAYA"), None), unit(2, 1, Some("Tirta-Jaya"), None)]);
        assert!(!p[0].konflik);
    }

    #[test]
    fn pokmas_empty_pengelola_still_listed() {
        let mut u = unit(1, 7, None, None);
        u.pengelola = Some(Pengelola { pokmas: Some(" - ".into()), ..Default::default() });
        let p = derive_pokmas(&[u]);
        assert_eq!(p[0].desa_id, 7);
        assert_eq!(p[0].nama, None);
        assert!(p[0].sumber_unit_ids.is_empty());
    }

    #[test]
    fn unit_parses_lenient_numbers_and_sums_capaian() {
        let u: Unit = serde_json::from_str(
            r#"{"id":1,"desa_id":"206","is_simspam":1,"pengelola":null,
                "achievements":[{"jumlah_sr":"10","jumlah_kk":8,"jumlah_jiwa":null,"jumlah_bjp_kk":2},
                                {"jumlah_sr":5,"jumlah_kk":5,"jumlah_jiwa":25,"jumlah_bjp_kk":0}]}"#,
        )
        .unwrap();
        assert_eq!(u.desa_id, 206);
        assert!(u.is_simspam);
        assert_eq!(u.capaian(), Capaian { sr: 15, kk: 13, jiwa: 25, bjp_kk: 2 });
    }

    #[test]
    fn unit_payload_lama_tanpa_field_existing_tetap_lolos() {
        let u: Unit = serde_json::from_str(
            r#"{"id":1,"desa_id":206,"name":"Unit A","achievements":[{"jumlah_sr":10}]}"#,
        )
        .unwrap();
        assert_eq!(u.anggaran_total, None);
        assert!(u.capaian_per_tahun.is_empty());
        assert_eq!(u.status, None);
        assert_eq!(u.tahun_dibangun, None);
        assert_eq!(u.lokasi, None);
        assert_eq!(u.lokasi_detail, None);
    }

    #[test]
    fn unit_payload_baru_existing_terbaca() {
        let u: Unit = serde_json::from_str(
            r#"{"id":2,"desa_id":206,"anggaran_total":1500000000,"status":"berfungsi",
                "tahun_dibangun":2019,"lokasi":"Kp. Cikidang","lokasi_detail":"RT 02/RW 05",
                "capaian_per_tahun":[
                  {"tahun":2019,"sr":80,"kk":80,"jiwa":320,"bjp":10,"anggaran":900000000,"sumber":"DAK"},
                  {"tahun":"2021","sr":"120","kk":118,"jiwa":470,"bjp_kk":12,"anggaran":null,"sumber":null}]}"#,
        )
        .unwrap();
        assert_eq!(u.anggaran_total, Some(1_500_000_000));
        assert_eq!(u.status.as_deref(), Some("berfungsi"));
        assert_eq!(u.tahun_dibangun, Some(2019));
        assert_eq!(u.lokasi.as_deref(), Some("Kp. Cikidang"));
        assert_eq!(u.lokasi_detail.as_deref(), Some("RT 02/RW 05"));
        assert_eq!(u.capaian_per_tahun.len(), 2);
        assert_eq!(u.capaian_per_tahun[0].tahun, Some(2019));
        assert_eq!(u.capaian_per_tahun[0].anggaran, Some(900_000_000));
        assert_eq!(u.capaian_per_tahun[0].sumber.as_deref(), Some("DAK"));
        assert_eq!(u.capaian_per_tahun[1].tahun, Some(2021));
        assert_eq!(u.capaian_per_tahun[1].sr, 120);
        assert_eq!(u.capaian_per_tahun[1].bjp, 12);
        assert_eq!(u.capaian_per_tahun[1].anggaran, None);
    }

    #[test]
    fn unit_alias_field_existing_diterima() {
        let u: Unit = serde_json::from_str(
            r#"{"id":3,"desa_id":206,"total_anggaran":"750000000","status_unit":"rusak ringan",
                "tahun_pembangunan":"2015","detail_lokasi":"dekat balai desa",
                "capaian_tahunan":[{"tahun":2015,"jumlah_sr":40,"jumlah_kk":40,"jumlah_jiwa":160,
                                     "jumlah_bjp_kk":5,"nilai_anggaran":750000000,"sumber_dana":"APBD"}]}"#,
        )
        .unwrap();
        assert_eq!(u.anggaran_total, Some(750_000_000));
        assert_eq!(u.status.as_deref(), Some("rusak ringan"));
        assert_eq!(u.tahun_dibangun, Some(2015));
        assert_eq!(u.lokasi_detail.as_deref(), Some("dekat balai desa"));
        assert_eq!(u.capaian_per_tahun[0].sr, 40);
        assert_eq!(u.capaian_per_tahun[0].bjp, 5);
        assert_eq!(u.capaian_per_tahun[0].sumber.as_deref(), Some("APBD"));
    }

    #[test]
    fn batas_desa_parses_bps_properties() {
        let json = r#"{"type":"FeatureCollection","features":[
            {"type":"Feature","properties":{"village_code":"id3203170009","district":"Ciranjang","village":"Cibiuk"},
             "geometry":{"type":"MultiPolygon","coordinates":[[[[107.1,-6.8],[107.2,-6.8],[107.2,-6.9],[107.1,-6.8]]]]}}]}"#;
        let b = parse_batas_desa(json).unwrap();
        assert_eq!(b[0].kode_bps, "id3203170009");
        assert_eq!(b[0].desa, "Cibiuk");
    }

    #[test]
    fn token_from_cookie_is_decoded() {
        assert_eq!(normalize_token(" 12%7Cabc "), "12|abc");
        assert_eq!(normalize_token("12|abc"), "12|abc");
    }

    #[test]
    fn api_key_uses_public_path_and_token_uses_internal_path() {
        assert_eq!(units_path(true), "/public/v1/spam-units");
        assert_eq!(units_path(false), "/spam-units");
    }

    #[test]
    fn api_key_is_trimmed_and_blank_means_none() {
        assert_eq!(normalize_api_key("  amis_live_abc \n").as_deref(), Some("amis_live_abc"));
        assert_eq!(normalize_api_key("   "), None);
        assert_eq!(normalize_api_key(""), None);
    }

    #[test]
    fn credentials_exist_with_either_key_or_token() {
        let none = ArumanisClient::with_credentials("https://x.id/api", None, None).unwrap();
        assert!(!none.has_credentials() && !none.has_token());
        let key = ArumanisClient::with_credentials("https://x.id/api", None, Some("amis_live_abc".into())).unwrap();
        assert!(key.has_credentials() && !key.has_token());
        let token = ArumanisClient::with_credentials("https://x.id/api", Some("1|abc".into()), None).unwrap();
        assert!(token.has_credentials() && token.has_token());
        // Isian kosong (spasi saja) tidak dihitung sebagai kredensial.
        let blank = ArumanisClient::with_credentials("https://x.id/api", Some("  ".into()), Some("  ".into())).unwrap();
        assert!(!blank.has_credentials());
    }

    #[test]
    fn pekerjaan_parses_null_dan_string_desa() {
        let daftar: Vec<Pekerjaan> = serde_json::from_str(
            r#"[{"id":12,"nama_paket":"SR Cibiuk","kode_rekening":"x","kecamatan_id":3,"desa_id":"206","status":"aktif"},
                {"id":"13","nama_paket":null,"desa_id":null,"status":null}]"#,
        )
        .unwrap();
        assert_eq!(daftar[0].desa_id, Some(206));
        assert_eq!(daftar[0].tahun, None);
        assert_eq!(daftar[1].id, 13);
        assert_eq!(daftar[1].desa_id, None);
        assert_eq!(daftar[1].nama_paket, None);
    }

    #[test]
    fn batas_desa_rejects_points() {
        let json = r#"{"features":[{"properties":{"village_code":"x","district":"a","village":"b"},"geometry":{"type":"Point","coordinates":[1,2]}}]}"#;
        assert!(parse_batas_desa(json).is_err());
    }
}
