//! Endpoint simulasi EPANET: simpan/daftar/detail/hapus simulasi tersimpan
//! per unit SPAM, dan impor aset dari model .inp menjadi aset unit SPAM.
//!
//! Semua endpoint butuh peran editor/admin/kpspam (sama seperti impor KML),
//! karena simulasi tersimpan bisa berasal dari data SR dan impor menulis aset.
//! Akun kpspam terbatas ke unit tugasnya walaupun menu Simulasi disembunyikan
//! untuk peran itu di frontend tahap ini.
//! Simulasi itu sendiri berjalan di browser; server hanya menyimpan model.

use axum::{
    extract::{DefaultBodyLimit, Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use pipa_store::{AsetEpanet, ImporEpanetHasil, SimulasiBaru};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::{ApiError, AppState, Editor};

/// Batas teks .inp yang disimpan/diimpor (2 MB, jauh di atas model desa).
const MAKS_INP_BYTES: usize = 2 * 1024 * 1024;
/// Batas jumlah aset sekali impor .inp.
const MAKS_ASET_IMPOR: usize = 20_000;
/// Tubuh permintaan terbesar: .inp + baris aset hasil pemetaan klien.
const BATAS_TUBUH: usize = 16 * 1024 * 1024;

const JENIS_ASET_IMPOR: [&str; 6] = ["pipa", "reservoir", "menara_air", "pompa", "valve", "sr"];

fn bad_request(msg: impl Into<String>) -> ApiError {
    ApiError(StatusCode::BAD_REQUEST, msg.into())
}

#[derive(Deserialize)]
struct SimpanBody {
    network_id: i64,
    nama: String,
    sumber: String,
    inp: String,
    asumsi: Option<Value>,
    ringkasan: Option<Value>,
}

#[derive(Deserialize)]
struct DaftarParams {
    network_id: i64,
}

#[derive(Deserialize)]
struct AsetBody {
    feature_type: String,
    nama: Option<String>,
    diameter_mm: Option<i32>,
    elevasi_m: Option<f64>,
    kapasitas_m3: Option<f64>,
    geometry: Value,
    extra: Option<Value>,
}

#[derive(Deserialize)]
struct ImporBody {
    network_id: i64,
    nama_file: String,
    /// Teks .inp asli; hash-nya dihitung server untuk cegah impor ganda.
    inp: String,
    izinkan_ganda: Option<bool>,
    aset: Vec<AsetBody>,
}

/// Validasi isian simpan simulasi. Murni, supaya bisa diuji tanpa database.
fn periksa_simpan(body: &SimpanBody) -> Result<(), String> {
    let nama = body.nama.trim();
    if nama.is_empty() || nama.chars().count() > 120 {
        return Err("nama simulasi wajib diisi, maksimal 120 karakter".into());
    }
    if !matches!(
        body.sumber.as_str(),
        "jaringan_arsgis" | "impor_inp" | "gambar_sendiri" | "impor_peta"
    ) {
        return Err(
            "sumber simulasi harus jaringan_arsgis, impor_inp, gambar_sendiri, atau impor_peta".into(),
        );
    }
    if body.inp.trim().is_empty() {
        return Err("teks .inp kosong".into());
    }
    if body.inp.len() > MAKS_INP_BYTES {
        return Err("teks .inp melebihi batas 2 MB".into());
    }
    for (label, nilai) in [("asumsi", &body.asumsi), ("ringkasan", &body.ringkasan)] {
        if let Some(v) = nilai {
            if !v.is_object() {
                return Err(format!("{label} harus berupa objek JSON"));
            }
            if v.to_string().len() > 64 * 1024 {
                return Err(format!("{label} terlalu besar"));
            }
        }
    }
    Ok(())
}

fn koordinat_wajar(c: &Value) -> bool {
    let Some(arr) = c.as_array() else {
        return false;
    };
    if arr.len() < 2 {
        return false;
    }
    let (Some(lng), Some(lat)) = (arr[0].as_f64(), arr[1].as_f64()) else {
        return false;
    };
    lng.is_finite()
        && lat.is_finite()
        && (-180.0..=180.0).contains(&lng)
        && (-90.0..=90.0).contains(&lat)
}

/// Validasi satu baris aset impor. Murni, supaya bisa diuji tanpa database.
fn periksa_aset(a: &AsetBody) -> Result<AsetEpanet, String> {
    if !JENIS_ASET_IMPOR.contains(&a.feature_type.as_str()) {
        return Err(format!("jenis aset tidak dikenal: {}", a.feature_type));
    }
    if let Some(d) = a.diameter_mm {
        if !(1..=2000).contains(&d) {
            return Err("diameter_mm harus antara 1 dan 2000".into());
        }
    }
    if let Some(e) = a.elevasi_m {
        if !e.is_finite() || !(-500.0..=9000.0).contains(&e) {
            return Err("elevasi_m di luar rentang wajar".into());
        }
    }
    if let Some(k) = a.kapasitas_m3 {
        if !k.is_finite() || !(0.0..=1_000_000.0).contains(&k) {
            return Err("kapasitas_m3 di luar rentang wajar".into());
        }
    }
    let jenis_geom = a.geometry.get("type").and_then(Value::as_str).unwrap_or("");
    let coords = a
        .geometry
        .get("coordinates")
        .cloned()
        .unwrap_or(Value::Null);
    let geom_wajar = match (a.feature_type.as_str(), jenis_geom) {
        ("pipa", "LineString") => coords
            .as_array()
            .is_some_and(|arr| arr.len() >= 2 && arr.iter().all(koordinat_wajar)),
        (jenis, "Point") if jenis != "pipa" => koordinat_wajar(&coords),
        _ => false,
    };
    if !geom_wajar {
        return Err(format!(
            "geometri aset {} tidak wajar: pipa harus LineString dan aset titik harus Point, dengan koordinat bujur/lintang",
            a.feature_type
        ));
    }
    let nama = a
        .nama
        .as_ref()
        .map(|n| n.trim().chars().take(200).collect::<String>());
    Ok(AsetEpanet {
        feature_type: a.feature_type.clone(),
        nama: nama.filter(|n| !n.is_empty()),
        diameter_mm: a.diameter_mm,
        elevasi_m: a.elevasi_m,
        kapasitas_m3: a.kapasitas_m3,
        geometry: a.geometry.to_string(),
        extra: a
            .extra
            .clone()
            .unwrap_or_else(|| json!({ "sumber": "impor_epanet" })),
    })
}

fn periksa_impor(body: &ImporBody) -> Result<Vec<AsetEpanet>, String> {
    if body.inp.trim().is_empty() {
        return Err("teks .inp kosong".into());
    }
    if body.inp.len() > MAKS_INP_BYTES {
        return Err("teks .inp melebihi batas 2 MB".into());
    }
    if body.aset.is_empty() {
        return Err("tidak ada aset yang bisa diimpor dari model ini".into());
    }
    if body.aset.len() > MAKS_ASET_IMPOR {
        return Err(format!(
            "aset melebihi batas {MAKS_ASET_IMPOR} sekali impor"
        ));
    }
    body.aset.iter().map(periksa_aset).collect()
}

async fn simpan(
    State(state): State<AppState>,
    Editor { user, scope }: Editor,
    Json(body): Json<SimpanBody>,
) -> Result<Response, ApiError> {
    scope.wajib_network(body.network_id)?;
    periksa_simpan(&body).map_err(bad_request)?;
    let baru = SimulasiBaru {
        network_id: body.network_id,
        nama: body.nama.trim().to_string(),
        sumber: body.sumber,
        inp: body.inp,
        asumsi: body.asumsi.unwrap_or_else(|| json!({})),
        ringkasan: body.ringkasan.unwrap_or_else(|| json!({})),
        dibuat_oleh: user.username,
    };
    match state.store.simpan_simulasi(&baru).await? {
        Some(s) => Ok((StatusCode::CREATED, Json(json!({ "data": s }))).into_response()),
        None => Err(bad_request("jaringan/unit SPAM tujuan tidak ditemukan")),
    }
}

async fn daftar(
    State(state): State<AppState>,
    Editor { scope, .. }: Editor,
    Query(params): Query<DaftarParams>,
) -> Result<Json<Value>, ApiError> {
    scope.wajib_network(params.network_id)?;
    let data = state.store.daftar_simulasi(params.network_id).await?;
    Ok(Json(json!({ "data": data })))
}

async fn detail(
    State(state): State<AppState>,
    Editor { scope, .. }: Editor,
    Path(id): Path<i64>,
) -> Result<Json<Value>, ApiError> {
    match state.store.detail_simulasi(id).await? {
        Some(s) if scope.boleh_network(s.network_id) => Ok(Json(json!({ "data": s }))),
        _ => Err(ApiError(
            StatusCode::NOT_FOUND,
            "simulasi tersimpan tidak ditemukan".into(),
        )),
    }
}

async fn hapus(
    State(state): State<AppState>,
    Editor { scope, .. }: Editor,
    Path(id): Path<i64>,
) -> Result<Json<Value>, ApiError> {
    let ada = state.store.detail_simulasi(id).await?;
    scope.wajib_objek_network(ada.map(|s| s.network_id), "simulasi tersimpan tidak ditemukan")?;
    if state.store.hapus_simulasi(id).await? {
        Ok(Json(json!({ "data": { "dihapus": true } })))
    } else {
        Err(ApiError(
            StatusCode::NOT_FOUND,
            "simulasi tersimpan tidak ditemukan".into(),
        ))
    }
}

async fn impor_aset(
    State(state): State<AppState>,
    Editor { user, scope }: Editor,
    Json(body): Json<ImporBody>,
) -> Result<Response, ApiError> {
    scope.wajib_network(body.network_id)?;
    let aset = periksa_impor(&body).map_err(bad_request)?;
    let hash = pipa_import::sha256_hex(body.inp.as_bytes());
    let nama_file = {
        let n = body.nama_file.trim();
        if n.is_empty() {
            "impor.inp".to_string()
        } else {
            n.chars().take(200).collect()
        }
    };
    let hasil = state
        .store
        .impor_aset_epanet(
            body.network_id,
            &nama_file,
            &hash,
            &user.username,
            body.izinkan_ganda.unwrap_or(false),
            &aset,
            scope.network_scope(),
        )
        .await?;
    match hasil {
        ImporEpanetHasil::Berhasil { batch_id, ditulis, dilewati_luar_batas, per_jenis } => Ok((
            StatusCode::CREATED,
            Json(json!({
                "data": {
                    "batch_id": batch_id,
                    "ditulis": ditulis,
                    "dilewati_luar_batas": dilewati_luar_batas,
                    "per_jenis": per_jenis,
                }
            })),
        )
            .into_response()),
        ImporEpanetHasil::JaringanTidakAda => {
            Err(bad_request("jaringan tujuan bukan unit SPAM dengan desa, impor tidak bisa dilakukan"))
        }
        ImporEpanetHasil::Duplikat(k) => Ok((
            StatusCode::CONFLICT,
            Json(json!({
                "error": format!(
                    "berkas .inp ini sama dengan batch impor #{} ({}) yang sudah di-commit. Kirim izinkan_ganda=true bila memang ingin mengimpor lagi.",
                    k.batch_id, k.nama_file
                ),
                "duplikat": { "batch_id": k.batch_id, "nama_file": k.nama_file, "created_at": k.created_at },
            })),
        )
            .into_response()),
    }
}

pub fn routes() -> Router<AppState> {
    Router::new()
        .route(
            "/api/v1/simulasi",
            get(daftar)
                .post(simpan)
                .layer(DefaultBodyLimit::max(BATAS_TUBUH)),
        )
        .route("/api/v1/simulasi/{id}", get(detail).delete(hapus))
        .route(
            "/api/v1/imports/epanet",
            post(impor_aset).layer(DefaultBodyLimit::max(BATAS_TUBUH)),
        )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn body_simpan() -> SimpanBody {
        SimpanBody {
            network_id: 1,
            nama: "Uji".into(),
            sumber: "jaringan_arsgis".into(),
            inp: "[JUNCTIONS]\nJ1 0 0\n".into(),
            asumsi: None,
            ringkasan: None,
        }
    }

    #[test]
    fn simpan_valid() {
        assert!(periksa_simpan(&body_simpan()).is_ok());
        let mut b = body_simpan();
        b.sumber = "gambar_sendiri".into();
        assert!(periksa_simpan(&b).is_ok());
        let mut b = body_simpan();
        b.sumber = "impor_peta".into();
        assert!(periksa_simpan(&b).is_ok());
    }

    #[test]
    fn simpan_menolak_nama_kosong_sumber_asing_dan_inp_besar() {
        let mut b = body_simpan();
        b.nama = "  ".into();
        assert!(periksa_simpan(&b).is_err());
        let mut b = body_simpan();
        b.sumber = "lainnya".into();
        assert!(periksa_simpan(&b).is_err());
        let mut b = body_simpan();
        b.inp = "x".repeat(MAKS_INP_BYTES + 1);
        assert!(periksa_simpan(&b).is_err());
    }

    fn aset_pipa() -> AsetBody {
        AsetBody {
            feature_type: "pipa".into(),
            nama: Some("P1".into()),
            diameter_mm: Some(100),
            elevasi_m: None,
            kapasitas_m3: None,
            geometry: json!({ "type": "LineString", "coordinates": [[107.14, -6.82], [107.15, -6.82]] }),
            extra: None,
        }
    }

    #[test]
    fn aset_pipa_valid() {
        let a = periksa_aset(&aset_pipa()).unwrap();
        assert_eq!(a.diameter_mm, Some(100));
        assert_eq!(a.extra["sumber"], "impor_epanet");
    }

    #[test]
    fn aset_menolak_jenis_asing_dan_koordinat_bukan_latlng() {
        let mut a = aset_pipa();
        a.feature_type = "gedung".into();
        assert!(periksa_aset(&a).is_err());
        let mut a = aset_pipa();
        a.geometry = json!({ "type": "LineString", "coordinates": [[500000.0, 9245000.0], [500100.0, 9245000.0]] });
        assert!(periksa_aset(&a).is_err());
        let mut a = aset_pipa();
        a.geometry = json!({ "type": "Point", "coordinates": [107.14, -6.82] });
        assert!(periksa_aset(&a).is_err());
    }
}
