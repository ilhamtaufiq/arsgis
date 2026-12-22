//! Endpoint verifikasi berjenjang data SPAM per sistem/desa (tab
//! Verifikasi di `/kpspam`, penyesuaian KAK tahap 2): status dan tahap
//! pemeriksaan, validasi otomatis, transisi desa/KPSPAM -> fasilitator/
//! operator -> Dinas dengan catatan koreksi per putaran, berita acara
//! verifikasi yang dapat diekspor csv, metadata akurasi titik aset/SR,
//! dan daftar status dengan penyaring agregat resmi (hanya
//! terverifikasi) untuk tahap 4-6.
//!
//! Izin (matriks di pipa-core): membaca untuk editor, admin, bendahara
//! (baca-saja), dan kpspam (unit tugas); transisi dan isian untuk
//! kpspam (mengajukan unit tugasnya), editor (memeriksa), dan admin
//! (menetapkan terverifikasi) — peran per aksi ditegakkan
//! `pipa_core::verifikasi::transisi`. Viewer dan kepala desa tidak punya
//! akses, sama seperti SIMAMAD. Unit eksplisit di luar tugas kpspam:
//! 403; objek per id milik unit lain: 404. Data SR perorangan tidak ada
//! di endpoint ini; metadata akurasi menempel pada titik SR tanpa nama
//! pelanggan.

use axum::{
    extract::{Path, Query, State},
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post, put},
    Json, Router,
};
use pipa_core::verifikasi::{AksiVerifikasi, AkurasiMasukan, BeritaAcaraMasukan};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::kpspam_routes::pilih_unit;
use crate::otorisasi::{Diizinkan, Scope, VerifikasiBaca, VerifikasiKelola};
use crate::{bad_request, ApiError, AppState};

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/v1/kpspam/verifikasi", get(ambil_verifikasi))
        .route("/api/v1/kpspam/verifikasi/daftar", get(daftar_verifikasi))
        .route(
            "/api/v1/kpspam/verifikasi/transisi",
            post(transisi_verifikasi),
        )
        .route(
            "/api/v1/kpspam/verifikasi/berita-acara",
            post(tambah_berita_acara),
        )
        .route(
            "/api/v1/kpspam/verifikasi/berita-acara/{id}",
            put(ubah_berita_acara),
        )
        .route(
            "/api/v1/kpspam/verifikasi/berita-acara/{id}/hapus",
            post(hapus_berita_acara),
        )
        .route(
            "/api/v1/kpspam/verifikasi/berita-acara/{id}/ekspor",
            get(ekspor_berita_acara),
        )
        .route(
            "/api/v1/kpspam/verifikasi/akurasi/{feature_id}",
            get(ambil_akurasi).put(simpan_akurasi),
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

#[derive(Deserialize)]
struct UnitParams {
    network_id: Option<i64>,
}

async fn ambil_verifikasi(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<VerifikasiBaca>,
    Query(p): Query<UnitParams>,
) -> Result<Json<Value>, ApiError> {
    let network_id = unit_ada(&state, &scope, p.network_id).await?;
    let data = state
        .store
        .verifikasi_unit(network_id)
        .await?
        .ok_or_else(|| ApiError(StatusCode::NOT_FOUND, "jaringan tidak ditemukan".into()))?;
    Ok(Json(
        json!({ "data": data, "meta": { "network_id": network_id } }),
    ))
}

#[derive(Deserialize)]
struct DaftarParams {
    /// "1"/"true": hanya data terverifikasi (agregat resmi tahap 4-6).
    resmi: Option<String>,
}

async fn daftar_verifikasi(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<VerifikasiBaca>,
    Query(p): Query<DaftarParams>,
) -> Result<Json<Value>, ApiError> {
    let hanya_resmi = matches!(p.resmi.as_deref(), Some("1") | Some("true"));
    let data = state
        .store
        .verifikasi_daftar(scope.network_scope(), hanya_resmi)
        .await?;
    Ok(Json(
        json!({ "data": data, "meta": { "hanya_resmi": hanya_resmi } }),
    ))
}

#[derive(Deserialize)]
struct TransisiBody {
    network_id: Option<i64>,
    aksi: Option<String>,
    catatan: Option<String>,
}

async fn transisi_verifikasi(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<VerifikasiKelola>,
    Json(body): Json<TransisiBody>,
) -> Result<Json<Value>, ApiError> {
    let network_id = unit_ada(&state, &scope, body.network_id).await?;
    let aksi_teks = body.aksi.as_deref().map(str::trim).unwrap_or("");
    let aksi = AksiVerifikasi::parse(aksi_teks)
        .ok_or_else(|| bad_request(&format!("aksi verifikasi tidak dikenal: {aksi_teks}")))?;
    let catatan = body
        .catatan
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    if catatan.is_some_and(|c| c.chars().count() > 2000) {
        return Err(bad_request("catatan verifikasi maksimal 2000 karakter"));
    }
    let data = state
        .store
        .verifikasi_transisi(network_id, aksi, catatan, &user.username, user.role)
        .await?;
    Ok(Json(json!({ "data": data })))
}

#[derive(Deserialize)]
struct BeritaAcaraBody {
    network_id: Option<i64>,
    #[serde(flatten)]
    isian: BeritaAcaraMasukan,
}

async fn tambah_berita_acara(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<VerifikasiKelola>,
    Json(body): Json<BeritaAcaraBody>,
) -> Result<Json<Value>, ApiError> {
    let network_id = unit_ada(&state, &scope, body.network_id).await?;
    let isian = body.isian.validasi().map_err(|m| bad_request(&m))?;
    let data = state
        .store
        .verifikasi_berita_acara_tambah(network_id, &isian, &user.username)
        .await?;
    Ok(Json(json!({ "data": data })))
}

async fn wajib_berita_acara(state: &AppState, scope: &Scope, id: i64) -> Result<(), ApiError> {
    let network_id = state.store.verifikasi_berita_acara_network(id).await?;
    scope.wajib_objek_network(network_id, "berita acara tidak ditemukan")?;
    Ok(())
}

async fn ubah_berita_acara(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<VerifikasiKelola>,
    Path(id): Path<i64>,
    Json(body): Json<BeritaAcaraBody>,
) -> Result<Json<Value>, ApiError> {
    wajib_berita_acara(&state, &scope, id).await?;
    let isian = body.isian.validasi().map_err(|m| bad_request(&m))?;
    let data = state
        .store
        .verifikasi_berita_acara_ubah(id, &isian, &user.username)
        .await?;
    Ok(Json(json!({ "data": data })))
}

#[derive(Deserialize)]
struct HapusBody {
    alasan: Option<String>,
}

async fn hapus_berita_acara(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<VerifikasiKelola>,
    Path(id): Path<i64>,
    Json(body): Json<HapusBody>,
) -> Result<Json<Value>, ApiError> {
    wajib_berita_acara(&state, &scope, id).await?;
    let alasan = body
        .alasan
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| bad_request("alasan hapus wajib diisi"))?;
    state
        .store
        .verifikasi_berita_acara_hapus(id, alasan, &user.username)
        .await?;
    Ok(Json(json!({ "data": { "id": id, "dihapus": true } })))
}

/// Satu nilai csv: dikutip bila mengandung pemisah, kutip, atau baris baru.
fn nilai_csv(teks: &str) -> String {
    if teks.contains([';', '"', '\n', '\r']) {
        format!("\"{}\"", teks.replace('"', "\"\""))
    } else {
        teks.to_string()
    }
}

/// Ekspor berita acara sebagai csv titik koma (dibuka rapi di Excel
/// locale Indonesia), pola sama dengan ekspor keuangan dan pelanggan.
async fn ekspor_berita_acara(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<VerifikasiBaca>,
    Path(id): Path<i64>,
) -> Result<Response, ApiError> {
    wajib_berita_acara(&state, &scope, id).await?;
    let ba = state
        .store
        .verifikasi_berita_acara_ambil(id)
        .await?
        .ok_or_else(|| ApiError(StatusCode::NOT_FOUND, "berita acara tidak ditemukan".into()))?;
    let status_data = state.store.verifikasi_status(ba.network_id).await?;
    let baris: [(&str, String); 11] = [
        ("Nomor berita acara", ba.nomor.clone().unwrap_or_default()),
        ("Tanggal", ba.tanggal.clone()),
        ("Tempat", ba.tempat.clone().unwrap_or_default()),
        ("Unit SPAM", ba.nama_unit.clone()),
        ("Desa", ba.desa_nama.clone().unwrap_or_default()),
        ("Kecamatan", ba.kecamatan.clone().unwrap_or_default()),
        ("Kepala desa", ba.nama_kepala_desa.clone()),
        ("Ketua pengelola", ba.nama_ketua_pengelola.clone()),
        (
            "Status berita acara",
            if ba.status == "ditandatangani" {
                "Ditandatangani".into()
            } else {
                "Belum ditandatangani".into()
            },
        ),
        (
            "Status data",
            status_data
                .as_ref()
                .map(|s| s.status.clone())
                .unwrap_or_else(|| "draf".into()),
        ),
        ("Catatan", ba.catatan.clone().unwrap_or_default()),
    ];
    let mut isi = String::from("\u{feff}Berita Acara Verifikasi Data SPAM\n");
    for (label, nilai) in baris {
        isi.push_str(&format!("{};{}\n", nilai_csv(label), nilai_csv(&nilai)));
    }
    let nama_berkas = format!("berita-acara-verifikasi-{}.csv", ba.id);
    Ok((
        [
            (header::CONTENT_TYPE, "text/csv; charset=utf-8".to_string()),
            (
                header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"{nama_berkas}\""),
            ),
        ],
        isi,
    )
        .into_response())
}

async fn wajib_fitur(state: &AppState, scope: &Scope, feature_id: i64) -> Result<(), ApiError> {
    let network_id = state.store.verifikasi_fitur_network(feature_id).await?;
    scope.wajib_objek_network(network_id, "aset tidak ditemukan")?;
    Ok(())
}

async fn ambil_akurasi(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<VerifikasiBaca>,
    Path(feature_id): Path<i64>,
) -> Result<Json<Value>, ApiError> {
    wajib_fitur(&state, &scope, feature_id).await?;
    let data = state
        .store
        .verifikasi_akurasi_ambil(feature_id)
        .await?
        .ok_or_else(|| ApiError(StatusCode::NOT_FOUND, "aset tidak ditemukan".into()))?;
    Ok(Json(json!({ "data": data })))
}

async fn simpan_akurasi(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<VerifikasiKelola>,
    Path(feature_id): Path<i64>,
    Json(isian): Json<AkurasiMasukan>,
) -> Result<Json<Value>, ApiError> {
    wajib_fitur(&state, &scope, feature_id).await?;
    let isian = isian.validasi().map_err(|m| bad_request(&m))?;
    let data = state
        .store
        .verifikasi_akurasi_simpan(feature_id, &isian, &user.username)
        .await?;
    Ok(Json(json!({ "data": data })))
}

#[cfg(test)]
mod tests {
    use pipa_core::{Izin, Role};

    #[test]
    fn izin_verifikasi_sesuai_matriks() {
        // Kpspam, editor, dan admin mengelola (peran per aksi di core);
        // bendahara baca-saja; viewer dan kepala desa tanpa akses.
        for role in [Role::Editor, Role::Admin, Role::Kpspam] {
            assert!(role.punya(Izin::BacaVerifikasi), "{role:?}");
            assert!(role.punya(Izin::KelolaVerifikasi), "{role:?}");
        }
        assert!(Role::Bendahara.punya(Izin::BacaVerifikasi));
        assert!(!Role::Bendahara.punya(Izin::KelolaVerifikasi));
        for role in [Role::Viewer, Role::KepalaDesa] {
            assert!(!role.punya(Izin::BacaVerifikasi), "{role:?}");
            assert!(!role.punya(Izin::KelolaVerifikasi), "{role:?}");
        }
    }

    #[test]
    fn nilai_csv_dikutip_bila_perlu() {
        assert_eq!(super::nilai_csv("Desa Contoh"), "Desa Contoh");
        assert_eq!(super::nilai_csv("a;b"), "\"a;b\"");
        assert_eq!(super::nilai_csv("kata \"x\""), "\"kata \"\"x\"\"\"");
    }
}
