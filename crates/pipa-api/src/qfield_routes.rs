//! Endpoint pipeline lapangan offline QField/QGIS (tab Lapangan di
//! `/kpspam`, penyesuaian KAK tahap 3): unduh paket lapangan per unit
//! (GeoPackage atau GeoJSON), unggah hasil lapangan masuk staging
//! klasifikasi perbedaan, pratinjau, commit, dan batal batch.
//!
//! Izin (matriks di pipa-core): hanya editor dan admin (semua unit)
//! serta akun kpspam (unit tugasnya), karena paket berisi titik SR.
//! Bendahara, viewer, kepala desa, dan pengunjung tanpa login tidak
//! punya akses; paket tidak pernah publik. Unit eksplisit di luar
//! tugas kpspam: 403; batch milik unit lain: 404. Data pelanggan
//! perorangan (nama pelanggan, HP, RT/RW, meter) tidak ikut paket.
//!
//! Commit hanya menerapkan baris baru/berubah; duplikat dan konflik
//! dilewati. Perubahan yang diterapkan pada unit berstatus
//! diajukan/terverifikasi mengembalikan status verifikasi ke draf
//! (perlu verifikasi ulang tahap 2), tercatat di riwayat verifikasi.

use axum::{
    body::Bytes,
    extract::{DefaultBodyLimit, Path, Query, State},
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::kpspam_routes::pilih_unit;
use crate::otorisasi::{Diizinkan, LapanganKelola, Scope};
use crate::{bad_request, ApiError, AppState};

/// Batas ukuran berkas hasil lapangan. GeoPackage satu desa tanpa foto
/// tertanam jauh di bawah ini; foto dirujuk nama berkasnya saja.
const MAKS_BERKAS_LAPANGAN: usize = 50 * 1024 * 1024;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/v1/kpspam/lapangan/paket", get(unduh_paket))
        .route(
            "/api/v1/kpspam/lapangan/impor",
            get(daftar_impor)
                .post(unggah_impor)
                .layer(DefaultBodyLimit::max(MAKS_BERKAS_LAPANGAN)),
        )
        .route("/api/v1/kpspam/lapangan/impor/{id}", get(detail_impor))
        .route(
            "/api/v1/kpspam/lapangan/impor/{id}/commit",
            post(commit_impor),
        )
        .route("/api/v1/kpspam/lapangan/impor/{id}/batal", post(batal_impor))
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

#[derive(Deserialize)]
struct PaketParams {
    network_id: Option<i64>,
    /// `gpkg` (bawaan) atau `geojson`.
    format: Option<String>,
}

async fn unduh_paket(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<LapanganKelola>,
    Query(p): Query<PaketParams>,
) -> Result<Response, ApiError> {
    let network_id = unit_ada(&state, &scope, p.network_id).await?;
    let format = p.format.as_deref().unwrap_or("gpkg");
    let paket = state
        .store
        .unduh_paket_lapangan(network_id, format, &user.username)
        .await?
        .ok_or_else(|| ApiError(StatusCode::NOT_FOUND, "jaringan tidak ditemukan".into()))?;
    Ok((
        [
            (header::CONTENT_TYPE, paket.content_type.to_string()),
            (
                header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"{}\"", paket.nama_file),
            ),
            (
                header::HeaderName::from_static("x-arsgis-jumlah-fitur"),
                paket.jumlah_fitur.to_string(),
            ),
            (
                header::HeaderName::from_static("x-arsgis-ada-batas-desa"),
                if paket.ada_batas_desa { "1" } else { "0" }.to_string(),
            ),
        ],
        paket.bytes,
    )
        .into_response())
}

#[derive(Deserialize)]
struct DaftarParams {
    network_id: Option<i64>,
}

async fn daftar_impor(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<LapanganKelola>,
    Query(p): Query<DaftarParams>,
) -> Result<Json<Value>, ApiError> {
    if let Some(network_id) = p.network_id {
        scope.wajib_network(network_id)?;
    }
    let data = state
        .store
        .daftar_batch_lapangan(scope.network_scope(), p.network_id)
        .await?;
    Ok(Json(json!({ "data": data })))
}

#[derive(Deserialize)]
struct UnggahParams {
    network_id: Option<i64>,
    nama_file: Option<String>,
}

async fn unggah_impor(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<LapanganKelola>,
    Query(p): Query<UnggahParams>,
    body: Bytes,
) -> Result<Response, ApiError> {
    if body.is_empty() {
        return Err(bad_request("berkas kosong"));
    }
    let network_id = unit_ada(&state, &scope, p.network_id).await?;
    let nama_file = p
        .nama_file
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("hasil-lapangan.gpkg")
        .chars()
        .take(255)
        .collect::<String>();
    let hash = pipa_import::sha256_hex(&body);
    let detail = state
        .store
        .stage_impor_lapangan(network_id, &nama_file, &body, &hash, &user.username)
        .await?;
    Ok((StatusCode::CREATED, Json(json!({ "data": detail }))).into_response())
}

async fn wajib_batch(state: &AppState, scope: &Scope, id: i64) -> Result<(), ApiError> {
    let network_id = state.store.batch_lapangan_network(id).await?;
    scope.wajib_objek_network(network_id, "batch impor lapangan tidak ditemukan")?;
    Ok(())
}

async fn detail_impor(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<LapanganKelola>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, ApiError> {
    wajib_batch(&state, &scope, id).await?;
    let detail = state
        .store
        .detail_batch_lapangan(id)
        .await?
        .ok_or_else(|| {
            ApiError(
                StatusCode::NOT_FOUND,
                "batch impor lapangan tidak ditemukan".into(),
            )
        })?;
    Ok(Json(json!({ "data": detail })))
}

async fn commit_impor(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<LapanganKelola>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, ApiError> {
    wajib_batch(&state, &scope, id).await?;
    let hasil = state
        .store
        .commit_impor_lapangan(id, &user.username, user.role)
        .await?;
    Ok(Json(json!({ "data": hasil })))
}

async fn batal_impor(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<LapanganKelola>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, ApiError> {
    wajib_batch(&state, &scope, id).await?;
    let batch = state.store.batal_impor_lapangan(id, &user.username).await?;
    Ok(Json(json!({ "data": batch })))
}

#[cfg(test)]
mod tests {
    use pipa_core::{Izin, Role};

    #[test]
    fn izin_lapangan_hanya_editor_admin_kpspam() {
        // Paket berisi titik SR: bendahara yang boleh membaca SR di
        // dasbor tetap tidak mengunduh paket lapangan.
        for role in [Role::Editor, Role::Admin, Role::Kpspam] {
            assert!(role.punya(Izin::KelolaLapangan), "{role:?}");
        }
        for role in [Role::Bendahara, Role::Viewer, Role::KepalaDesa] {
            assert!(!role.punya(Izin::KelolaLapangan), "{role:?}");
        }
    }
}
