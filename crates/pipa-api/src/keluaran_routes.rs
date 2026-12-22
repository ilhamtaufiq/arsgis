//! Endpoint keluaran (penyesuaian KAK tahap 6; acuan Bagian 6.1, 11,
//! 12): dasbor publik agregat memakai API publik tahap 5 ditambah
//! ringkasan Perumdam, profil desa/sistem (publik terverifikasi dan
//! internal berwenang), album peta A3 per desa/kecamatan, layer
//! cakupan Perumdam (impor GeoJSON admin dengan pratinjau, hapus lunak
//! beralasan), dan pemeriksaan izin unduh peta PDF/PNG.
//!
//! PDF profil/album dan gambar unduhan peta dirender klien (jsPDF dan
//! kanvas) dari data endpoint ini sebagai peta vektor skematik tanpa
//! basemap raster; server tidak me-render gambar peta. Titik SR dan
//! data pelanggan perorangan tidak masuk endpoint publik, profil,
//! maupun album; unduhan peta hanya menyertakan titik SR bila peran
//! boleh membaca data pelanggan dan memilihnya secara eksplisit.

use std::net::SocketAddr;

use axum::{
    extract::{ConnectInfo, DefaultBodyLimit, Path, Query, State},
    http::HeaderMap,
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use pipa_core::keluaran::{
    izin_unduh_peta, saring_sistem_profil, susun_profil, ImporPerumdamMasukan, SistemProfil,
    PERUMDAM_UKURAN_MAKS,
};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::interop_routes::{cek_batas_publik, soket_dari};
use crate::otorisasi::{Diizinkan, EksporGeospasialBaca, PerumdamKelola, SimamadBaca};
use crate::{bad_request, ApiError, AppState};

/// Batas badan permintaan impor Perumdam: GeoJSON maks 5 MB (pipa-core)
/// plus sampul JSON sumber/tanggal/catatan.
const BATAS_BADAN_PERUMDAM: usize = PERUMDAM_UKURAN_MAKS + 64 * 1024;

pub fn routes() -> Router<AppState> {
    Router::new()
        // Publik tanpa login, dibatasi laju per IP (pola tahap 5).
        .route("/api/v1/publik/perumdam", get(perumdam_publik))
        .route("/api/v1/publik/profil", get(profil_publik))
        // Internal berwenang.
        .route("/api/v1/keluaran/profil", get(profil_internal))
        .route("/api/v1/keluaran/album", get(album))
        .route(
            "/api/v1/keluaran/perumdam",
            get(perumdam_internal).post(perumdam_impor),
        )
        .route(
            "/api/v1/keluaran/perumdam/pratinjau",
            post(perumdam_pratinjau),
        )
        .route("/api/v1/keluaran/perumdam/{id}/hapus", post(perumdam_hapus))
        .route("/api/v1/keluaran/unduh-peta/izin", get(unduh_peta_izin))
        .layer(DefaultBodyLimit::max(BATAS_BADAN_PERUMDAM))
}

/// Tanggal hari ini UTC format YYYY-MM-DD untuk tanggal data keluaran.
fn tanggal_hari_ini() -> String {
    let hari = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| (d.as_secs() / 86_400) as i64)
        .unwrap_or_default();
    // Algoritma civil-from-days (Howard Hinnant).
    let z = hari + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let tahun = if m <= 2 { y + 1 } else { y };
    format!("{tahun:04}-{m:02}-{d:02}")
}

macro_rules! batas_publik {
    ($state:expr, $headers:expr, $soket:expr) => {
        if let Err(respons) = cek_batas_publik($state, $headers, $soket) {
            return Ok(respons);
        }
    };
}

// ---------------------------------------------------------------------------
// Publik: ringkasan Perumdam dan profil terverifikasi
// ---------------------------------------------------------------------------

async fn perumdam_publik(
    State(state): State<AppState>,
    headers: HeaderMap,
    connect: ConnectInfo<SocketAddr>,
) -> Result<Response, ApiError> {
    batas_publik!(&state, &headers, soket_dari(connect));
    let ringkasan = state.store.perumdam_ringkasan().await?;
    let geojson = state.store.perumdam_geojson().await?;
    Ok(Json(json!({
        "data": { "ringkasan": ringkasan, "geojson": geojson },
        "meta": {
            "catatan": "Cakupan layanan Perumdam hasil impor admin. Kosong berarti \
                        belum ada data cakupan yang diimpor, bukan nol layanan. \
                        Luas adalah pendekatan dari geometri, bukan pengukuran resmi.",
        },
    }))
    .into_response())
}

#[derive(Deserialize, Default)]
struct ProfilParams {
    /// desa | sistem
    jenis: Option<String>,
    network_id: Option<i64>,
    desa: Option<String>,
    kecamatan: Option<String>,
}

/// Pilih sistem profil sesuai parameter. Err adalah pesan 400/404.
fn pilih_sistem_profil(
    sistem: Vec<SistemProfil>,
    params: &ProfilParams,
    publik: bool,
) -> Result<
    (
        String,
        String,
        Option<String>,
        Option<String>,
        Vec<SistemProfil>,
    ),
    ApiError,
> {
    let jenis = params.jenis.as_deref().unwrap_or("desa");
    match jenis {
        "sistem" => {
            let network_id = params
                .network_id
                .ok_or_else(|| bad_request("network_id wajib untuk profil sistem"))?;
            let terpilih: Vec<_> = sistem
                .into_iter()
                .filter(|s| s.network_id == network_id)
                .collect();
            if terpilih.is_empty() {
                return Err(ApiError(
                    axum::http::StatusCode::NOT_FOUND,
                    if publik {
                        "sistem terverifikasi tidak ditemukan".into()
                    } else {
                        "sistem tidak ditemukan dalam cakupan akun ini".into()
                    },
                ));
            }
            let pertama = &terpilih[0];
            Ok((
                "sistem".into(),
                format!("Profil Sistem {}", pertama.nama_sistem),
                pertama.kecamatan.clone(),
                pertama.desa.clone(),
                terpilih,
            ))
        }
        "desa" => {
            let desa = params
                .desa
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| bad_request("desa wajib untuk profil desa"))?
                .to_string();
            let kecamatan = params
                .kecamatan
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            let terpilih: Vec<_> = sistem
                .into_iter()
                .filter(|s| {
                    s.desa.as_deref() == Some(desa.as_str())
                        && kecamatan
                            .as_deref()
                            .map_or(true, |k| s.kecamatan.as_deref() == Some(k))
                })
                .collect();
            // Desa tanpa sistem terverifikasi tetap dijawab profil
            // kosong yang jujur, bukan angka contoh.
            let judul = match &kecamatan {
                Some(k) => format!("Profil Desa {desa}, Kecamatan {k}"),
                None => format!("Profil Desa {desa}"),
            };
            Ok(("desa".into(), judul, kecamatan, Some(desa), terpilih))
        }
        lain => Err(bad_request(&format!(
            "jenis profil tidak dikenal: {lain}; gunakan desa atau sistem"
        ))),
    }
}

async fn profil_publik(
    State(state): State<AppState>,
    headers: HeaderMap,
    connect: ConnectInfo<SocketAddr>,
    Query(params): Query<ProfilParams>,
) -> Result<Response, ApiError> {
    batas_publik!(&state, &headers, soket_dari(connect));
    let sistem = state.store.profil_sistem_daftar(None, true).await?;
    let sistem = saring_sistem_profil(sistem, true);
    let (jenis, judul, kecamatan, desa, terpilih) = pilih_sistem_profil(sistem, &params, true)?;
    let profil = susun_profil(
        &jenis,
        judul,
        kecamatan,
        desa,
        true,
        terpilih,
        tanggal_hari_ini(),
    );
    Ok(Json(json!({ "data": profil })).into_response())
}

// ---------------------------------------------------------------------------
// Internal: profil, album, Perumdam, izin unduh peta
// ---------------------------------------------------------------------------

async fn profil_internal(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<SimamadBaca>,
    Query(params): Query<ProfilParams>,
) -> Result<Json<Value>, ApiError> {
    // Profil internal memuat sistem belum terverifikasi dalam scope
    // dengan statusnya tertulis; kpspam hanya unit tugasnya.
    if let Some(network_id) = params.network_id {
        scope.wajib_network(network_id)?;
    }
    let sistem = state
        .store
        .profil_sistem_daftar(scope.network_scope(), false)
        .await?;
    let (jenis, judul, kecamatan, desa, terpilih) = pilih_sistem_profil(sistem, &params, false)?;
    let profil = susun_profil(
        &jenis,
        judul,
        kecamatan,
        desa,
        false,
        terpilih,
        tanggal_hari_ini(),
    );
    Ok(Json(json!({ "data": profil })))
}

#[derive(Deserialize, Default)]
struct AlbumParams {
    /// desa | kecamatan
    cakupan: Option<String>,
    desa: Option<String>,
    kecamatan: Option<String>,
}

async fn album(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<EksporGeospasialBaca>,
    Query(params): Query<AlbumParams>,
) -> Result<Json<Value>, ApiError> {
    let cakupan = params.cakupan.as_deref().unwrap_or("desa");
    let desa = params
        .desa
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let kecamatan = params
        .kecamatan
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    match cakupan {
        "desa" if desa.is_none() => {
            return Err(bad_request("desa wajib untuk album per desa"));
        }
        "kecamatan" if kecamatan.is_none() => {
            return Err(bad_request("kecamatan wajib untuk album per kecamatan"));
        }
        "desa" | "kecamatan" => {}
        lain => {
            return Err(bad_request(&format!(
                "cakupan album tidak dikenal: {lain}; gunakan desa atau kecamatan"
            )));
        }
    }
    let data = state
        .store
        .album_peta(
            scope.network_scope(),
            cakupan,
            kecamatan,
            if cakupan == "desa" { desa } else { None },
            &tanggal_hari_ini(),
        )
        .await?;
    Ok(Json(json!({ "data": data })))
}

async fn perumdam_internal(
    State(state): State<AppState>,
    Diizinkan { .. }: Diizinkan<SimamadBaca>,
) -> Result<Json<Value>, ApiError> {
    let daftar = state.store.perumdam_daftar().await?;
    let ringkasan = state.store.perumdam_ringkasan().await?;
    let riwayat = state.store.perumdam_riwayat().await?;
    Ok(Json(json!({
        "data": { "daftar": daftar, "ringkasan": ringkasan, "riwayat": riwayat }
    })))
}

async fn perumdam_pratinjau(
    Diizinkan { .. }: Diizinkan<PerumdamKelola>,
    Json(body): Json<ImporPerumdamMasukan>,
) -> Result<Json<Value>, ApiError> {
    let isian = body.validasi().map_err(|m| bad_request(&m))?;
    Ok(Json(json!({ "data": isian.pratinjau })))
}

async fn perumdam_impor(
    State(state): State<AppState>,
    Diizinkan { user, .. }: Diizinkan<PerumdamKelola>,
    Json(body): Json<ImporPerumdamMasukan>,
) -> Result<Json<Value>, ApiError> {
    let isian = body.validasi().map_err(|m| bad_request(&m))?;
    let tersimpan = state.store.perumdam_impor(&isian, &user.username).await?;
    Ok(Json(json!({
        "data": { "pratinjau": isian.pratinjau, "tersimpan": tersimpan }
    })))
}

#[derive(Deserialize, Default)]
struct HapusPerumdamBody {
    alasan: Option<String>,
}

async fn perumdam_hapus(
    State(state): State<AppState>,
    Diizinkan { user, .. }: Diizinkan<PerumdamKelola>,
    Path(id): Path<i64>,
    Json(body): Json<HapusPerumdamBody>,
) -> Result<Json<Value>, ApiError> {
    let alasan = body
        .alasan
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| bad_request("alasan hapus wajib diisi"))?;
    if alasan.chars().count() > 500 {
        return Err(bad_request("alasan hapus maksimal 500 karakter"));
    }
    let terhapus = state
        .store
        .perumdam_hapus(id, &user.username, alasan)
        .await?;
    if !terhapus {
        return Err(ApiError(
            axum::http::StatusCode::NOT_FOUND,
            "wilayah cakupan Perumdam tidak ditemukan atau sudah terhapus".into(),
        ));
    }
    Ok(Json(json!({ "data": { "id": id, "terhapus": true } })))
}

#[derive(Deserialize, Default)]
struct UnduhPetaParams {
    sertakan_sr: Option<String>,
}

/// Pemeriksaan izin sebelum klien menggambar unduhan peta PDF/PNG.
/// Peran tanpa izin ekspor geospasial ditolak extractor (403); titik
/// SR hanya diizinkan bila diminta eksplisit dan peran boleh membaca
/// data pelanggan.
async fn unduh_peta_izin(
    Diizinkan { user, .. }: Diizinkan<EksporGeospasialBaca>,
    Query(params): Query<UnduhPetaParams>,
) -> Result<Json<Value>, ApiError> {
    let minta_sr = matches!(params.sertakan_sr.as_deref(), Some("1") | Some("true"));
    let izin = izin_unduh_peta(Some(user.role), minta_sr);
    Ok(Json(json!({ "data": izin })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tanggal_hari_ini_format_iso() {
        let t = tanggal_hari_ini();
        assert_eq!(t.len(), 10, "{t}");
        assert!(t.starts_with("20"), "{t}");
    }
}
