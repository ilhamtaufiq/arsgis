//! Endpoint model SIMAMAD dan kinerja periodik per sistem/unit SPAM
//! (tab SIMAMAD di `/kpspam`, penyesuaian KAK tahap 1): identitas
//! SIMSPAM/Kemendagri dan bentuk pengelola, kinerja per triwulan dengan
//! status keberfungsian terhitung ambang KAK, agregat iuran dan biaya O/M
//! manual berdampingan turunan keuangan transaksional, pemeriksaan
//! kualitas air, dan debit sumber air.
//!
//! Izin (matriks di pipa-core): membaca untuk editor, admin, bendahara
//! (baca-saja), dan kpspam (unit tugas); mengubah untuk editor dan admin
//! semua unit serta kpspam unit tugasnya. Viewer dan kepala desa tidak
//! punya akses, sama seperti profil dan keuangan; data di sini seluruhnya
//! agregat per sistem, tidak ada data pelanggan perorangan. Unit eksplisit
//! di luar tugas kpspam: 403; objek per id milik unit lain: 404.

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    routing::{get, post, put},
    Json, Router,
};
use pipa_core::simamad::{KinerjaMasukan, KualitasAirMasukan, SistemMasukan, SumberAirMasukan};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::kpspam_routes::pilih_unit;
use crate::otorisasi::{Diizinkan, Scope, SimamadBaca, SimamadKelola};
use crate::{bad_request, ApiError, AppState};

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/v1/kpspam/simamad", get(ambil_simamad))
        .route("/api/v1/kpspam/simamad/sistem", put(simpan_sistem))
        .route("/api/v1/kpspam/simamad/kinerja", put(simpan_kinerja))
        .route("/api/v1/kpspam/simamad/kualitas-air", post(tambah_kualitas))
        .route(
            "/api/v1/kpspam/simamad/kualitas-air/{id}",
            put(ubah_kualitas),
        )
        .route(
            "/api/v1/kpspam/simamad/kualitas-air/{id}/hapus",
            post(hapus_kualitas),
        )
        .route("/api/v1/kpspam/simamad/sumber-air", post(tambah_sumber))
        .route("/api/v1/kpspam/simamad/sumber-air/{id}", put(ubah_sumber))
        .route(
            "/api/v1/kpspam/simamad/sumber-air/{id}/hapus",
            post(hapus_sumber),
        )
}

/// Unit tujuan + pastikan jaringannya ada (404), sesudah pemeriksaan scope.
async fn unit_ada(
    state: &AppState,
    scope: &Scope,
    network_id: Option<i64>,
) -> Result<i64, ApiError> {
    let network_id = pilih_unit(scope, network_id)?;
    if !state.store.jaringan_semua_ada(&[network_id]).await? {
        return Err(ApiError(
            StatusCode::NOT_FOUND,
            "jaringan tidak ditemukan".into(),
        ));
    }
    Ok(network_id)
}

/// Objek per id: milik unit lain atau tidak ada sama-sama 404.
async fn wajib_objek(
    state: &AppState,
    scope: &Scope,
    jenis: &str,
    id: i64,
    pesan: &str,
) -> Result<i64, ApiError> {
    let network_id = state.store.simamad_objek_network(jenis, id).await?;
    scope.wajib_objek_network(network_id, pesan)
}

#[derive(Deserialize)]
struct UnitParams {
    network_id: Option<i64>,
}

async fn ambil_simamad(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<SimamadBaca>,
    Query(p): Query<UnitParams>,
) -> Result<Json<Value>, ApiError> {
    let network_id = unit_ada(&state, &scope, p.network_id).await?;
    let data = state
        .store
        .simamad_unit(network_id)
        .await?
        .ok_or_else(|| ApiError(StatusCode::NOT_FOUND, "jaringan tidak ditemukan".into()))?;
    Ok(Json(
        json!({ "data": data, "meta": { "network_id": network_id } }),
    ))
}

#[derive(Deserialize)]
struct SimpanSistemBody {
    network_id: Option<i64>,
    #[serde(flatten)]
    isian: SistemMasukan,
}

async fn simpan_sistem(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<SimamadKelola>,
    Json(body): Json<SimpanSistemBody>,
) -> Result<Json<Value>, ApiError> {
    let network_id = unit_ada(&state, &scope, body.network_id).await?;
    let isian = body.isian.validasi().map_err(|m| bad_request(&m))?;
    let data = state
        .store
        .simamad_sistem_simpan(network_id, &isian, &user.username)
        .await?;
    Ok(Json(json!({ "data": data })))
}

#[derive(Deserialize)]
struct SimpanKinerjaBody {
    network_id: Option<i64>,
    #[serde(flatten)]
    isian: KinerjaMasukan,
}

async fn simpan_kinerja(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<SimamadKelola>,
    Json(body): Json<SimpanKinerjaBody>,
) -> Result<Json<Value>, ApiError> {
    let network_id = unit_ada(&state, &scope, body.network_id).await?;
    let isian = body.isian.validasi().map_err(|m| bad_request(&m))?;
    let data = state
        .store
        .simamad_kinerja_simpan(network_id, &isian, &user.username)
        .await?;
    Ok(Json(json!({ "data": data })))
}

#[derive(Deserialize)]
struct KualitasBody {
    network_id: Option<i64>,
    #[serde(flatten)]
    isian: KualitasAirMasukan,
}

async fn tambah_kualitas(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<SimamadKelola>,
    Json(body): Json<KualitasBody>,
) -> Result<Json<Value>, ApiError> {
    let network_id = unit_ada(&state, &scope, body.network_id).await?;
    let isian = body.isian.validasi().map_err(|m| bad_request(&m))?;
    let data = state
        .store
        .simamad_kualitas_tambah(network_id, &isian, &user.username)
        .await?;
    Ok(Json(json!({ "data": data })))
}

async fn ubah_kualitas(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<SimamadKelola>,
    Path(id): Path<i64>,
    Json(body): Json<KualitasBody>,
) -> Result<Json<Value>, ApiError> {
    wajib_objek(
        &state,
        &scope,
        "kualitas_air",
        id,
        "pemeriksaan kualitas air tidak ditemukan",
    )
    .await?;
    let isian = body.isian.validasi().map_err(|m| bad_request(&m))?;
    let data = state
        .store
        .simamad_kualitas_ubah(id, &isian, &user.username)
        .await?;
    Ok(Json(json!({ "data": data })))
}

#[derive(Deserialize)]
struct HapusBody {
    alasan: Option<String>,
}

fn alasan_hapus(body: &HapusBody) -> Result<String, ApiError> {
    body.alasan
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .ok_or_else(|| bad_request("alasan hapus wajib diisi"))
}

async fn hapus_kualitas(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<SimamadKelola>,
    Path(id): Path<i64>,
    Json(body): Json<HapusBody>,
) -> Result<Json<Value>, ApiError> {
    wajib_objek(
        &state,
        &scope,
        "kualitas_air",
        id,
        "pemeriksaan kualitas air tidak ditemukan",
    )
    .await?;
    let alasan = alasan_hapus(&body)?;
    state
        .store
        .simamad_kualitas_hapus(id, &alasan, &user.username)
        .await?;
    Ok(Json(json!({ "data": { "id": id, "dihapus": true } })))
}

#[derive(Deserialize)]
struct SumberBody {
    network_id: Option<i64>,
    #[serde(flatten)]
    isian: SumberAirMasukan,
}

async fn tambah_sumber(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<SimamadKelola>,
    Json(body): Json<SumberBody>,
) -> Result<Json<Value>, ApiError> {
    let network_id = unit_ada(&state, &scope, body.network_id).await?;
    let isian = body.isian.validasi().map_err(|m| bad_request(&m))?;
    let data = state
        .store
        .simamad_sumber_tambah(network_id, &isian, &user.username)
        .await?;
    Ok(Json(json!({ "data": data })))
}

async fn ubah_sumber(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<SimamadKelola>,
    Path(id): Path<i64>,
    Json(body): Json<SumberBody>,
) -> Result<Json<Value>, ApiError> {
    wajib_objek(
        &state,
        &scope,
        "sumber_air",
        id,
        "sumber air tidak ditemukan",
    )
    .await?;
    let isian = body.isian.validasi().map_err(|m| bad_request(&m))?;
    let data = state
        .store
        .simamad_sumber_ubah(id, &isian, &user.username)
        .await?;
    Ok(Json(json!({ "data": data })))
}

async fn hapus_sumber(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<SimamadKelola>,
    Path(id): Path<i64>,
    Json(body): Json<HapusBody>,
) -> Result<Json<Value>, ApiError> {
    wajib_objek(
        &state,
        &scope,
        "sumber_air",
        id,
        "sumber air tidak ditemukan",
    )
    .await?;
    let alasan = alasan_hapus(&body)?;
    state
        .store
        .simamad_sumber_hapus(id, &alasan, &user.username)
        .await?;
    Ok(Json(json!({ "data": { "id": id, "dihapus": true } })))
}

#[cfg(test)]
mod tests {
    use pipa_core::{Izin, Role};

    #[test]
    fn izin_simamad_sesuai_matriks() {
        // Editor dan admin mengelola semua unit; kpspam unit tugasnya
        // (scope ditegakkan extractor dan wajib_network/wajib_objek).
        for role in [Role::Editor, Role::Admin, Role::Kpspam] {
            assert!(role.punya(Izin::BacaSimamad), "{role:?}");
            assert!(role.punya(Izin::KelolaSimamad), "{role:?}");
        }
        // Bendahara baca-saja; viewer dan kepala desa tanpa akses.
        assert!(Role::Bendahara.punya(Izin::BacaSimamad));
        assert!(!Role::Bendahara.punya(Izin::KelolaSimamad));
        for role in [Role::Viewer, Role::KepalaDesa] {
            assert!(!role.punya(Izin::BacaSimamad), "{role:?}");
            assert!(!role.punya(Izin::KelolaSimamad), "{role:?}");
        }
    }
}
