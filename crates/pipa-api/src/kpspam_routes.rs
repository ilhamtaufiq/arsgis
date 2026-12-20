//! Dasbor KPSPAM satu unit SPAM (`/kpspam` di frontend).
//!
//! Hanya peran pengelola data (kpspam, editor, admin) lewat extractor
//! `Editor`. Akun kpspam terkunci ke unit tugasnya: unit eksplisit di luar
//! tugas ditolak 403, akun tanpa penugasan ditolak jelas, dan tanpa
//! `network_id` unit tugas pertama dipakai. Editor dan admin boleh memilih
//! unit mana pun, tetapi wajib menyebutnya.

use axum::{
    extract::{Query, State},
    http::StatusCode,
    routing::get,
    Json, Router,
};
use pipa_core::{FeatureType, Kondisi};
use pipa_store::FilterAsetUnit;
use serde::Deserialize;
use serde_json::{json, Value};

use crate::otorisasi::Scope;
use crate::{ApiError, AppState, Editor};

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/v1/kpspam/dashboard", get(dashboard_kpspam))
        .route("/api/v1/kpspam/aset", get(daftar_aset))
}

/// Unit yang akan dibaca, dari `network_id` eksplisit atau penugasan akun.
///
/// - Unit eksplisit bukan unit tugas kpspam: 403 (sama seperti endpoint lain).
/// - Tanpa unit, kpspam memakai unit tugas pertamanya; tanpa penugasan: 403
///   dengan pesan jelas, bukan daftar kosong yang membingungkan.
/// - Tanpa unit, editor/admin: 400 karena mereka boleh semua unit dan harus memilih.
pub(crate) fn pilih_unit(scope: &Scope, network_id: Option<i64>) -> Result<i64, ApiError> {
    match network_id {
        Some(id) => {
            scope.wajib_network(id)?;
            Ok(id)
        }
        None => match scope.network_scope() {
            Some([pertama, ..]) => Ok(*pertama),
            Some([]) => Err(ApiError(
                StatusCode::FORBIDDEN,
                "akun KPSPAM ini belum ditugaskan unit SPAM oleh admin".into(),
            )),
            None => Err(ApiError(
                StatusCode::BAD_REQUEST,
                "network_id wajib: pilih unit SPAM".into(),
            )),
        },
    }
}

#[derive(Deserialize)]
struct DashboardParams {
    network_id: Option<i64>,
}

/// Agregat beranda unit: pipa per diameter, SR dan pelanggan, aset per jenis,
/// panel perlu dilengkapi, dan gangguan terbaru. Dihitung SQL di pipa-store.
async fn dashboard_kpspam(
    State(state): State<AppState>,
    Editor { scope, .. }: Editor,
    Query(params): Query<DashboardParams>,
) -> Result<Json<Value>, ApiError> {
    let network_id = pilih_unit(&scope, params.network_id)?;
    let dashboard = state
        .store
        .dashboard_kpspam(network_id)
        .await?
        .ok_or_else(|| ApiError(StatusCode::NOT_FOUND, "jaringan tidak ditemukan".into()))?;
    Ok(Json(json!({ "data": dashboard })))
}

#[derive(Deserialize)]
struct AsetParams {
    network_id: Option<i64>,
    q: Option<String>,
    jenis: Option<String>,
    kondisi: Option<String>,
    limit: Option<i64>,
    page: Option<i64>,
}

/// Batas halaman daftar aset: bawaan 50, paling sedikit 1, paling banyak 200.
fn batas_halaman(limit: Option<i64>, page: Option<i64>) -> Result<(i64, i64), ApiError> {
    let limit = limit.unwrap_or(50);
    if !(1..=200).contains(&limit) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "limit harus antara 1 dan 200".into()));
    }
    let page = page.unwrap_or(1);
    if page < 1 {
        return Err(ApiError(StatusCode::BAD_REQUEST, "page harus 1 atau lebih".into()));
    }
    Ok((limit, page))
}

/// Daftar aset satu unit dengan pencarian nama/kode dan saringan jenis+kondisi.
async fn daftar_aset(
    State(state): State<AppState>,
    Editor { scope, .. }: Editor,
    Query(params): Query<AsetParams>,
) -> Result<Json<Value>, ApiError> {
    let network_id = pilih_unit(&scope, params.network_id)?;
    // Unit yang tidak ada menjawab 404, bukan daftar kosong.
    if !state.store.jaringan_semua_ada(&[network_id]).await? {
        return Err(ApiError(StatusCode::NOT_FOUND, "jaringan tidak ditemukan".into()));
    }
    let jenis = params
        .jenis
        .as_deref()
        .map(str::trim)
        .filter(|j| !j.is_empty())
        .map(|j| FeatureType::parse(j).map(|t| t.as_str().to_string()))
        .transpose()?;
    let kondisi = params
        .kondisi
        .as_deref()
        .map(str::trim)
        .filter(|k| !k.is_empty())
        .map(|k| {
            if k == "belum_tercatat" || k == "rusak" || Kondisi::parse(k).is_ok() {
                Ok(k.to_string())
            } else {
                Err(ApiError(
                    StatusCode::BAD_REQUEST,
                    "kondisi harus baik, rusak_ringan, rusak_berat, tidak_berfungsi, rusak, atau belum_tercatat".into(),
                ))
            }
        })
        .transpose()?;
    let (limit, page) = batas_halaman(params.limit, params.page)?;
    let filter = FilterAsetUnit {
        cari: params.q.map(|q| q.trim().to_string()).filter(|q| !q.is_empty()),
        jenis,
        kondisi,
        limit,
        offset: (page - 1) * limit,
    };
    let (daftar, total) = state.store.daftar_aset_unit(network_id, &filter).await?;
    Ok(Json(json!({
        "data": daftar,
        "meta": { "page": page, "limit": limit, "total": total, "network_id": network_id },
    })))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::CurrentUser;
    use pipa_core::Role;

    fn pengguna(role: Role) -> CurrentUser {
        CurrentUser { username: "uji".into(), role }
    }

    #[test]
    fn kpspam_unit_eksplisit_hanya_unit_tugas() {
        let scope = Scope::kpspam(pengguna(Role::Kpspam), vec![(3, Some(10)), (5, Some(11))]);
        assert_eq!(pilih_unit(&scope, Some(5)).unwrap(), 5);
        assert_eq!(pilih_unit(&scope, Some(4)).unwrap_err().0, StatusCode::FORBIDDEN);
    }

    #[test]
    fn kpspam_tanpa_unit_memakai_unit_tugas_pertama() {
        let scope = Scope::kpspam(pengguna(Role::Kpspam), vec![(3, Some(10)), (5, Some(11))]);
        assert_eq!(pilih_unit(&scope, None).unwrap(), 3);
    }

    #[test]
    fn kpspam_tanpa_penugasan_ditolak_jelas() {
        let scope = Scope::kpspam(pengguna(Role::Kpspam), vec![]);
        let err = pilih_unit(&scope, None).unwrap_err();
        assert_eq!(err.0, StatusCode::FORBIDDEN);
        assert!(err.1.contains("belum ditugaskan"));
        // Unit eksplisit pun tetap 403, bukan bocor sebagai data unit lain.
        assert_eq!(pilih_unit(&scope, Some(3)).unwrap_err().0, StatusCode::FORBIDDEN);
    }

    #[test]
    fn editor_dan_admin_boleh_semua_unit_tetapi_wajib_memilih() {
        for role in [Role::Editor, Role::Admin] {
            let scope = Scope::global(pengguna(role));
            assert_eq!(pilih_unit(&scope, Some(999)).unwrap(), 999);
            assert_eq!(pilih_unit(&scope, None).unwrap_err().0, StatusCode::BAD_REQUEST);
        }
    }

    #[test]
    fn batas_halaman_dijaga_wajar() {
        assert_eq!(batas_halaman(None, None).unwrap(), (50, 1));
        assert_eq!(batas_halaman(Some(200), Some(3)).unwrap(), (200, 3));
        assert!(batas_halaman(Some(0), None).is_err());
        assert!(batas_halaman(Some(201), None).is_err());
        assert!(batas_halaman(None, Some(0)).is_err());
    }
}
