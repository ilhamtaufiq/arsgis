//! Server HTTP WebGIS perpipaan: API, autentikasi, dan penyajian frontend dari satu container.

mod arumanis_auth;
mod auth;
mod demnas;
mod otorisasi;
mod keuangan_routes;
mod kpspam_routes;
mod profil_routes;
mod simamad_routes;
mod verifikasi_routes;
mod interop_routes;
mod keluaran_routes;
mod neraca_routes;
mod qfield_routes;
mod pelanggan_routes;
mod simulasi_routes;
mod om_routes;
mod sync;

use std::{
    convert::Infallible,
    env,
    io::{self, BufRead},
    net::SocketAddr,
    path::PathBuf,
};

use std::collections::BTreeMap;
use std::sync::Arc;

use axum::{
    body::Bytes,
    extract::{DefaultBodyLimit, FromRequestParts, Path, Query, State},
    http::{header, request::Parts, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use pipa_core::{can_read_types, parse_types, AsetError, AtributAset, AtributPatch, Bbox, CoreError, FeatureType, Izin, Role};
use pipa_store::{
    fitur_geojson, AsetBaru, AsetUbah, BatalHasil, CatalogInput, CatalogPatch, CommitOutcome, PokmasDesa, PokmasInput,
    PulihHasil, Store, StoreError, StagingRow, TulisHasil,
};
use serde::Deserialize;
use serde_json::{json, Value};
use tower_http::{compression::CompressionLayer, services::ServeDir, trace::TraceLayer};

use crate::auth::{clear_cookie_value, session_cookie, set_cookie_value, verify_token, CurrentUser};
use crate::otorisasi::{muat_scope, scope_dari_parts, scope_opsional, Scope};

/// Batas ukuran berkas impor. KML dengan gambar tertanam bisa besar.
const MAX_IMPORT_BYTES: usize = 20 * 1024 * 1024;

#[derive(Clone)]
pub(crate) struct AppState {
    pub(crate) store: Store,
    syncer: sync::Syncer,
    pub(crate) jwt_secret: Vec<u8>,
    cookie_secure: bool,
    /// Folder foto laporan gangguan (Tahap C).
    pub(crate) foto_dir: PathBuf,
    /// Folder berkas dokumen profil KPSPAM. Tidak disajikan statis publik;
    /// unduhan lewat endpoint terautentikasi ter-scope unit.
    pub(crate) dokumen_dir: PathBuf,
    /// Layanan elevasi/hillshade DEMNAS BIG; tidak tersedia bila folder tile kosong.
    pub(crate) demnas: Arc<demnas::Demnas>,
    /// Konfigurasi masuk dengan akun arumanis (validasi ke apiamis).
    arumanis: arumanis_auth::KonfigArumanis,
    pembatas_login: Arc<arumanis_auth::Pembatas>,
    /// Pembatas laju endpoint publik interoperabilitas (agregat, OGC,
    /// WFS, metadata publik): in-memory per proses, per IP klien.
    pub(crate) pembatas_publik: Arc<pipa_core::interop::PembatasLaju>,
}

/// Pengguna dari cookie sesi, atau `None` untuk pengunjung tanpa login.
struct MaybeUser(Option<CurrentUser>);

impl FromRequestParts<AppState> for MaybeUser {
    type Rejection = Infallible;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Self::Rejection> {
        let user = session_cookie(parts).and_then(|t| verify_token(t, &state.jwt_secret));
        Ok(MaybeUser(user))
    }
}

#[derive(Debug)]
pub(crate) struct ApiError(pub(crate) StatusCode, pub(crate) String);

impl ApiError {
    fn unauthorized() -> Self {
        ApiError(StatusCode::UNAUTHORIZED, "username atau password salah".into())
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.0, Json(json!({ "error": self.1 }))).into_response()
    }
}

impl From<CoreError> for ApiError {
    fn from(e: CoreError) -> Self {
        ApiError(StatusCode::BAD_REQUEST, e.to_string())
    }
}

impl From<StoreError> for ApiError {
    fn from(e: StoreError) -> Self {
        match e {
            StoreError::TooManyFeatures => ApiError(StatusCode::UNPROCESSABLE_ENTITY, e.to_string()),
            StoreError::Om(o) => ApiError::from(o),
            StoreError::Aturan(m) => ApiError(StatusCode::BAD_REQUEST, m),
            StoreError::Konflik(m) => ApiError(StatusCode::CONFLICT, m),
            StoreError::Duplicate => ApiError(StatusCode::CONFLICT, "slug sudah dipakai".into()),
            StoreError::Constraint => ApiError(
                StatusCode::BAD_REQUEST,
                "kombinasi isian tidak valid: layer chip butuh chip_urut, layer selain internal butuh url".into(),
            ),
            other => {
                tracing::error!(error = %other, "kesalahan database");
                ApiError(StatusCode::INTERNAL_SERVER_ERROR, "kesalahan internal".into())
            }
        }
    }
}

#[derive(Deserialize)]
struct GeoParams {
    bbox: String,
    types: Option<String>,
}

#[derive(Deserialize)]
struct LoginBody {
    username: String,
    password: String,
}

async fn healthz(State(state): State<AppState>) -> Result<Json<Value>, ApiError> {
    state.store.ping().await?;
    Ok(Json(json!({ "status": "ok" })))
}

/// Daftar jaringan. Publik untuk peran global dan pengunjung; akun kpspam
/// hanya melihat unit tugasnya (kosong bila belum ditugaskan).
async fn list_networks(State(state): State<AppState>, MaybeUser(user): MaybeUser) -> Result<Json<Value>, ApiError> {
    let scope = scope_opsional(&state, user).await?;
    let mut networks = state.store.list_networks().await?;
    if let Some(scope) = &scope {
        if scope.terbatas() {
            networks.retain(|n| scope.boleh_network(n.id));
        }
    }
    Ok(Json(json!({ "data": networks })))
}

/// Katalog layer menurut peran pemanggil. Isinya berbeda per peran, jadi hanya boleh di-cache oleh
/// peramban pengguna itu sendiri (`private`), bukan oleh proxy bersama.
async fn list_catalog(State(state): State<AppState>, MaybeUser(user): MaybeUser) -> Result<Response, ApiError> {
    let scope = scope_opsional(&state, user).await?;
    let layers = state.store.list_catalog(scope.as_ref().map(|s| s.user.role)).await?;
    let mut response = Json(json!({ "data": layers })).into_response();
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("private, max-age=60"));
    response.headers_mut().insert(header::VARY, HeaderValue::from_static("Cookie"));
    Ok(response)
}

async fn login(State(state): State<AppState>, Json(body): Json<LoginBody>) -> Result<Response, ApiError> {
    let user = state
        .store
        .find_user(body.username.trim())
        .await?
        .filter(|u| u.active)
        .ok_or_else(ApiError::unauthorized)?;

    if !auth::verify_password(&body.password, &user.password_hash) {
        return Err(ApiError::unauthorized());
    }
    let role = Role::parse(&user.role).map_err(|e| ApiError(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    let token = auth::issue_token(&user.username, role, &state.jwt_secret)
        .map_err(|e| ApiError(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    let network_ids: Vec<i64> = if role == Role::Kpspam {
        state.store.penugasan_pengguna(user.id).await?.into_iter().map(|(id, _)| id).collect()
    } else {
        Vec::new()
    };

    let mut response =
        Json(json!({ "username": user.username, "role": role.as_str(), "network_ids": network_ids })).into_response();
    let cookie = HeaderValue::from_str(&set_cookie_value(&token, state.cookie_secure))
        .map_err(|e| ApiError(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    response.headers_mut().insert(header::SET_COOKIE, cookie);
    Ok(response)
}

#[derive(Deserialize)]
struct LoginSsoBody {
    code: String,
}

/// Masuk SSO arumanis: kode handoff dari portal ditukar server-side ke
/// apiamis, peran dipetakan paling sempit, akun bayangan lokal diperbarui,
/// lalu cookie sesi arsgis diterbitkan. Pesan galat generik. Akun
/// lokal/kpspam lama tidak disentuh.
async fn login_sso(
    State(state): State<AppState>,
    Json(body): Json<LoginSsoBody>,
) -> Result<Response, ApiError> {
    let code = body.code.trim();
    if code.is_empty() || code.len() > 128 || !state.pembatas_login.boleh(code) {
        return Err(ApiError::unauthorized());
    }
    let (email_sah, roles) = match arumanis_auth::tukar_kode(&state.arumanis, code).await {
        arumanis_auth::HasilValidasi::Sah { email, roles } => (email, roles),
        arumanis_auth::HasilValidasi::Ditolak => return Err(ApiError::unauthorized()),
        arumanis_auth::HasilValidasi::Gangguan => {
            return Err(ApiError(
                StatusCode::BAD_GATEWAY,
                "layanan akun arumanis sedang tidak terjangkau, coba lagi nanti".into(),
            ));
        }
    };
    let role = arumanis_auth::petakan_peran(&state.arumanis, &email_sah, &roles);
    let tersimpan = state
        .store
        .upsert_pengguna_arumanis(&email_sah, arumanis_auth::PENANDA_ARUMANIS, role.as_str())
        .await?;
    if !tersimpan {
        // Username sudah dipakai akun lokal/kpspam; jangan timpa.
        tracing::warn!("masuk SSO arumanis ditolak: email bentrok akun lokal");
        return Err(ApiError::unauthorized());
    }
    let token = auth::issue_token(&email_sah, role, &state.jwt_secret)
        .map_err(|e| ApiError(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    let mut response =
        Json(json!({ "username": email_sah, "role": role.as_str(), "network_ids": [] })).into_response();
    let cookie = HeaderValue::from_str(&set_cookie_value(&token, state.cookie_secure))
        .map_err(|e| ApiError(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    response.headers_mut().insert(header::SET_COOKIE, cookie);
    Ok(response)
}

async fn logout(State(state): State<AppState>) -> Response {
    let mut response = StatusCode::NO_CONTENT.into_response();
    if let Ok(cookie) = HeaderValue::from_str(&clear_cookie_value(state.cookie_secure)) {
        response.headers_mut().insert(header::SET_COOKIE, cookie);
    }
    response
}

/// Sesi saat ini. Peran dan penugasan unit dibaca segar dari database,
/// jadi perubahan admin langsung terlihat tanpa login ulang.
async fn me(State(state): State<AppState>, MaybeUser(user): MaybeUser) -> Result<Json<Value>, ApiError> {
    let user = user.ok_or_else(ApiError::unauthorized)?;
    let scope = muat_scope(&state, &user).await?;
    Ok(Json(json!({
        "username": scope.user.username,
        "role": scope.user.role.as_str(),
        "network_ids": scope.network_ids.clone().unwrap_or_default(),
    })))
}

async fn network_geojson(
    State(state): State<AppState>,
    MaybeUser(user): MaybeUser,
    Path(id): Path<i64>,
    Query(params): Query<GeoParams>,
) -> Result<Response, ApiError> {
    features_geojson(&state, user, Some(id), params).await
}

/// Fitur dari semua unit SPAM dalam bbox. Pilihan unit dilakukan di klien.
async fn all_geojson(
    State(state): State<AppState>,
    MaybeUser(user): MaybeUser,
    Query(params): Query<GeoParams>,
) -> Result<Response, ApiError> {
    features_geojson(&state, user, None, params).await
}

async fn features_geojson(
    state: &AppState,
    user: Option<CurrentUser>,
    network_id: Option<i64>,
    params: GeoParams,
) -> Result<Response, ApiError> {
    let bbox = Bbox::parse(&params.bbox)?;
    // Tanpa `types`, hanya jenis publik yang dikembalikan. Data pelanggan harus diminta eksplisit.
    let types: Vec<FeatureType> = match parse_types(params.types.as_deref())? {
        Some(list) => list,
        None => FeatureType::ALL.into_iter().filter(|t| !t.is_customer_data()).collect(),
    };
    let scope = scope_opsional(state, user).await?;
    // Unit eksplisit di path yang bukan unit tugas ditolak 403.
    if let (Some(scope), Some(id)) = (&scope, network_id) {
        scope.wajib_network(id)?;
    }
    let role = scope.as_ref().map(|s| s.user.role);
    if !can_read_types(role, &types) {
        let denied: Vec<&str> = types
            .iter()
            .filter(|t| !role.map_or(!t.is_customer_data(), |r| r.can_read(**t)))
            .map(|t| t.as_str())
            .collect();
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            format!("tidak punya izin untuk jenis: {}", denied.join(", ")),
        ));
    }

    let network_scope = scope.as_ref().and_then(|s| s.network_scope());
    let rows = state.store.features_in_bbox(network_id, bbox, Some(&types), network_scope).await?;
    let features: Vec<Value> = rows
        .into_iter()
        .map(|f| {
            json!({
                "type": "Feature",
                "id": f.id,
                "geometry": f.geometry,
                "properties": {
                    "network_id": f.network_id,
                    "feature_type": f.feature_type,
                    "nama": f.nama,
                    "diameter_mm": f.diameter_mm,
                    "material": f.material,
                    "tahun_pasang": f.tahun_pasang,
                    "kondisi": f.kondisi,
                    "status": f.status,
                    "fungsi": f.fungsi,
                    "kapasitas_m3": f.kapasitas_m3,
                    "debit_lps": f.debit_lps,
                    "elevasi_m": f.elevasi_m,
                    "tahun_bangun": f.tahun_bangun,
                    "sumber_dana": f.sumber_dana,
                    "head_m": f.head_m,
                    "daya_kw": f.daya_kw,
                    "kedalaman_m": f.kedalaman_m,
                    "jenis_pompa": f.jenis_pompa,
                    "kode_aset": f.kode_aset,
                    "pekerjaan_id": f.pekerjaan_id,
                    "pekerjaan_nama": f.pekerjaan_nama,
                    "dusun_id": f.dusun_id,
                    "terlayani": f.terlayani,
                },
            })
        })
        .collect();

    let mut response = Json(json!({ "type": "FeatureCollection", "features": features })).into_response();
    response
        .headers_mut()
        .insert(header::CONTENT_TYPE, HeaderValue::from_static("application/geo+json"));
    // Respons bergantung pada peran, jadi cache bersama dilarang.
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("private, no-cache"));
    Ok(response)
}

/// Pengguna yang boleh mengelola data: editor, admin, dan kpspam (terbatas
/// unit tugasnya; handler wajib memeriksa `scope` untuk targetnya).
pub(crate) struct Editor {
    pub(crate) user: CurrentUser,
    pub(crate) scope: Scope,
}

impl FromRequestParts<AppState> for Editor {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Self::Rejection> {
        let scope = scope_dari_parts(parts, state).await?;
        if !scope.user.role.punya(Izin::KelolaData) {
            return Err(ApiError(StatusCode::FORBIDDEN, "aksi ini butuh peran editor atau admin".into()));
        }
        Ok(Editor { user: scope.user.clone(), scope })
    }
}

#[derive(Deserialize)]
struct UploadParams {
    /// Jaringan (= unit SPAM) tujuan impor. Wajib.
    network_id: Option<i64>,
    nama_file: Option<String>,
    /// Jenis untuk Point yang namanya tidak menyebut jenis, misalnya `sr`.
    titik: Option<String>,
    /// Pekerjaan (nama paket) untuk seluruh aset batch ini. Opsional.
    pekerjaan_id: Option<i64>,
}

#[derive(Deserialize)]
struct CommitParams {
    network_id: i64,
    /// True bila berkas yang sama dengan batch committed sebelumnya memang akan diimpor lagi.
    izinkan_ganda: Option<bool>,
}

async fn upload_import(
    State(state): State<AppState>,
    Editor { user, scope }: Editor,
    Query(params): Query<UploadParams>,
    body: Bytes,
) -> Result<Response, ApiError> {
    if body.is_empty() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "berkas kosong".into()));
    }
    // KML teks biasa atau KMZ (zip berisi doc.kml); dikenali dari isi berkas, bukan dari nama.
    let xml = pipa_import::kml_text(&body).map_err(|e| ApiError(StatusCode::BAD_REQUEST, e.to_string()))?;
    let xml = xml.as_str();
    let network_id = params
        .network_id
        .ok_or_else(|| bad_request("network_id wajib: pilih unit SPAM tujuan impor"))?;
    scope.wajib_network(network_id)?;
    if state.store.network_unit(network_id).await?.is_none() {
        return Err(bad_request("jaringan ini bukan unit SPAM dengan desa, impor tidak bisa dilakukan"));
    }
    let titik = params.titik.as_deref().map(FeatureType::parse).transpose()?;
    if let Some(p) = params.pekerjaan_id {
        match state.store.desa_pekerjaan(p).await? {
            None => return Err(bad_request("pekerjaan tidak ditemukan atau tidak aktif")),
            Some(desa_id) => {
                // Akun kpspam hanya boleh menautkan pekerjaan desa unit tugasnya.
                if scope.terbatas() && !desa_id.is_some_and(|d| scope.boleh_desa(d)) {
                    return Err(ApiError(
                        StatusCode::FORBIDDEN,
                        "pekerjaan ini bukan pekerjaan desa unit tugas akun ini".into(),
                    ));
                }
            }
        }
    }
    let preview = pipa_import::parse_kml(xml, titik).map_err(|e| ApiError(StatusCode::BAD_REQUEST, e.to_string()))?;

    let mut per_jenis: BTreeMap<&str, usize> = BTreeMap::new();
    for f in &preview.features {
        *per_jenis.entry(f.feature_type.as_str()).or_default() += 1;
    }
    let dilewati: Vec<Value> = preview
        .skipped
        .iter()
        .map(|s| json!({ "nama": s.nama, "alasan": s.alasan }))
        .collect();
    let laporan = json!({
        "jumlah_fitur": preview.features.len(),
        "per_jenis": per_jenis,
        "dilewati": dilewati,
        "bukan_fitur": preview.bukan_fitur,
    });
    if preview.features.is_empty() {
        return Ok((StatusCode::UNPROCESSABLE_ENTITY, Json(json!({ "error": "tidak ada fitur yang bisa diimpor", "laporan": laporan }))).into_response());
    }

    let rows: Vec<StagingRow> = preview
        .features
        .iter()
        .map(|f| StagingRow {
            feature_type: f.feature_type.as_str().to_string(),
            nama: f.nama.clone(),
            diameter_mm: f.diameter_mm,
            geometry: f.geometry.to_string(),
        })
        .collect();
    let nama_file = params.nama_file.unwrap_or_else(|| "impor.kml".into());
    // Hash dari bytes asli berkas. Berkas yang sudah pernah di-commit hanya diberi tahu, tetap disimpan sebagai staged.
    let hash = pipa_import::sha256_hex(&body);
    let kandidat = state.store.batch_committed_dengan_hash(&hash, scope.network_scope()).await?;
    let duplikat = pipa_core::impor::cari_duplikat(&hash, None, &kandidat).map(duplikat_json);
    let id = state
        .store
        .create_batch(&nama_file, &laporan, &user.username, network_id, &hash, params.pekerjaan_id, &rows)
        .await?;
    let batch = state
        .store
        .get_batch(id)
        .await?
        .ok_or_else(|| internal("batch hilang sesaat setelah dibuat"))?;

    Ok((
        StatusCode::CREATED,
        Json(json!({
            "id": id,
            "status": "staged",
            "nama_file": nama_file,
            "network_id": network_id,
            "laporan": batch.laporan,
            "duplikat": duplikat,
            "pekerjaan_id": params.pekerjaan_id,
        })),
    )
        .into_response())
}

async fn get_import(
    State(state): State<AppState>,
    Editor { scope, .. }: Editor,
    Path(id): Path<i64>,
) -> Result<Json<Value>, ApiError> {
    let batch = state
        .store
        .get_batch(id)
        .await?
        .ok_or_else(|| ApiError(StatusCode::NOT_FOUND, "batch impor tidak ditemukan".into()))?;
    scope.wajib_objek_network(batch.network_id, "batch impor tidak ditemukan")?;
    Ok(Json(json!({
        "id": batch.id,
        "nama_file": batch.nama_file,
        "status": batch.status,
        "network_id": batch.network_id,
        "dibuat_oleh": batch.dibuat_oleh,
        "laporan": batch.laporan,
    })))
}

/// Bentuk JSON `duplikat` pada respons upload dan commit.
fn duplikat_json(k: &pipa_core::impor::KandidatDuplikat) -> Value {
    json!({ "batch_id": k.batch_id, "nama_file": k.nama_file, "created_at": k.created_at })
}

/// Pekerjaan aktif untuk dropdown impor. Dapat dibaca semua pengguna yang sudah masuk.
async fn list_pekerjaan(
    State(state): State<AppState>,
    om_routes::Viewer { scope, .. }: om_routes::Viewer,
) -> Result<Json<Value>, ApiError> {
    let daftar = state.store.list_pekerjaan(scope.desa_scope()).await?;
    Ok(Json(json!({ "data": daftar })))
}

async fn commit_import(
    State(state): State<AppState>,
    Editor { scope, .. }: Editor,
    Path(id): Path<i64>,
    Query(params): Query<CommitParams>,
) -> Result<Response, ApiError> {
    let networks = state.store.list_networks().await?;
    if !networks.iter().any(|n| n.id == params.network_id) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "jaringan tidak ditemukan".into()));
    }
    scope.wajib_network(params.network_id)?;
    // Batch unit lain menjawab 404 sebelum commit dicoba.
    let batch = state.store.get_batch(id).await?;
    scope.wajib_objek_network(batch.and_then(|b| b.network_id), "batch impor tidak ditemukan")?;
    let izinkan_ganda = params.izinkan_ganda.unwrap_or(false);
    match state.store.commit_batch(id, params.network_id, izinkan_ganda, scope.network_scope()).await? {
        CommitOutcome::Committed { ditulis, dilewati } => Ok(Json(json!({
            "id": id,
            "status": "committed",
            "fitur_ditulis": ditulis,
            "fitur_dilewati": dilewati,
        }))
        .into_response()),
        CommitOutcome::NetworkMismatch => Err(bad_request("jaringan tidak sama dengan tujuan batch impor")),
        CommitOutcome::NotFound => Err(ApiError(StatusCode::NOT_FOUND, "batch impor tidak ditemukan".into())),
        CommitOutcome::AlreadyCommitted => Err(ApiError(StatusCode::CONFLICT, "batch sudah di-commit".into())),
        CommitOutcome::Dibatalkan => Err(ApiError(StatusCode::CONFLICT, "batch impor sudah dibatalkan".into())),
        CommitOutcome::Duplikat(k) => Ok((
            StatusCode::CONFLICT,
            Json(json!({
                "error": format!(
                    "berkas ini sama dengan batch impor #{} ({}) yang sudah di-commit. Kirim izinkan_ganda=true bila memang ingin mengimpor lagi.",
                    k.batch_id, k.nama_file
                ),
                "duplikat": duplikat_json(&k),
            })),
        )
            .into_response()),
    }
}

/// Batalkan satu impor utuh. `dibatalkan` = jumlah fitur yang dihapus dari peta (0 untuk batch staged).
async fn batal_import(
    State(state): State<AppState>,
    Editor { user, scope }: Editor,
    Path(id): Path<i64>,
) -> Result<Json<Value>, ApiError> {
    let batch = state.store.get_batch(id).await?;
    scope.wajib_objek_network(batch.and_then(|b| b.network_id), "batch impor tidak ditemukan")?;
    match state.store.batalkan_impor(id, &user.username).await? {
        BatalHasil::Berhasil { dibatalkan } => Ok(Json(json!({ "data": { "dibatalkan": dibatalkan } }))),
        BatalHasil::TidakAda => Err(ApiError(StatusCode::NOT_FOUND, "batch impor tidak ditemukan".into())),
        BatalHasil::SudahDibatalkan => Err(ApiError(StatusCode::CONFLICT, "batch impor sudah dibatalkan".into())),
    }
}

#[derive(Deserialize)]
struct DaftarImporParams {
    limit: Option<i64>,
}

/// Batas daftar riwayat impor: bawaan 100, paling sedikit 1, paling banyak 200.
fn batas_daftar_impor(limit: Option<i64>) -> i64 {
    limit.unwrap_or(100).clamp(1, 200)
}

/// Riwayat batch impor untuk editor dan admin, terbaru dulu.
/// Bentuk barisnya sama dengan daftar admin, ditambah `created_at` ISO dan `pekerjaan_nama`
/// yang dipakai tabel halaman Impor.
async fn list_imports(
    State(state): State<AppState>,
    Editor { scope, .. }: Editor,
    Query(params): Query<DaftarImporParams>,
) -> Result<Json<Value>, ApiError> {
    let imports = state.store.list_imports(batas_daftar_impor(params.limit), scope.network_scope()).await?;
    Ok(Json(json!({ "data": imports })))
}

/// Ringkasan jaringan. Sambungan rumah dan riwayat impor hanya untuk editor dan admin.
async fn dashboard(
    State(state): State<AppState>,
    MaybeUser(user): MaybeUser,
    Path(id): Path<i64>,
) -> Result<Json<Value>, ApiError> {
    let scope = scope_opsional(&state, user).await?;
    if let Some(scope) = &scope {
        scope.wajib_network(id)?;
    }
    let customer = scope.as_ref().is_some_and(|s| s.user.role.punya(Izin::BacaDataPelanggan));
    let networks = state.store.list_networks().await?;
    let nama = networks
        .iter()
        .find(|n| n.id == id)
        .map(|n| n.nama.clone())
        .ok_or_else(|| ApiError(StatusCode::NOT_FOUND, "jaringan tidak ditemukan".into()))?;

    let fitur = state.store.feature_counts(id, customer).await?;
    let pipa = state.store.pipa_lengths(id).await?;
    let network_scope = scope.as_ref().and_then(|s| s.network_scope());
    let impor = if customer { state.store.recent_imports(10, network_scope).await? } else { Vec::new() };
    Ok(Json(json!({
        "jaringan": nama,
        "bisa_melihat_sr": customer,
        "fitur": fitur,
        "pipa": pipa,
        "impor_terakhir": impor,
    })))
}

/// Pengguna dengan peran admin. Dipakai untuk semua endpoint /api/v1/admin.
struct Admin(CurrentUser);

impl FromRequestParts<AppState> for Admin {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Self::Rejection> {
        let scope = scope_dari_parts(parts, state).await?;
        if scope.user.role != Role::Admin {
            return Err(ApiError(StatusCode::FORBIDDEN, "khusus admin".into()));
        }
        Ok(Admin(scope.user))
    }
}

#[derive(Deserialize)]
struct NewUserBody {
    username: String,
    password: String,
    role: String,
    /// Unit tugas untuk peran kpspam. Kosong/tidak dikirim berarti belum ditugaskan.
    network_ids: Option<Vec<i64>>,
}

#[derive(Deserialize)]
struct UserPatchBody {
    role: Option<String>,
    active: Option<bool>,
    /// Ganti seluruh penugasan unit akun kpspam. Tidak dikirim berarti tidak diubah;
    /// daftar kosong mencabut semua penugasan.
    network_ids: Option<Vec<i64>>,
}

/// Rapikan daftar unit tugas: buang duplikat, urut naik.
fn rapikan_network_ids(ids: &[i64]) -> Vec<i64> {
    let mut ids = ids.to_vec();
    ids.sort_unstable();
    ids.dedup();
    ids
}

/// Periksa penugasan unit: hanya untuk peran kpspam dan semua unit harus ada.
async fn periksa_penugasan(state: &AppState, role: Role, ids: &[i64]) -> Result<Vec<i64>, ApiError> {
    let ids = rapikan_network_ids(ids);
    if role != Role::Kpspam && !ids.is_empty() {
        return Err(bad_request("penugasan unit hanya untuk peran kpspam"));
    }
    if !state.store.jaringan_semua_ada(&ids).await? {
        return Err(bad_request("unit tugas tidak ditemukan"));
    }
    Ok(ids)
}

#[derive(Deserialize)]
struct NewNetworkBody {
    nama: String,
    deskripsi: Option<String>,
}

fn internal(e: impl std::fmt::Display) -> ApiError {
    tracing::error!(error = %e, "kesalahan internal");
    ApiError(StatusCode::INTERNAL_SERVER_ERROR, "kesalahan internal".into())
}

fn bad_request(msg: &str) -> ApiError {
    ApiError(StatusCode::BAD_REQUEST, msg.into())
}

async fn admin_list_users(State(state): State<AppState>, _: Admin) -> Result<Json<Value>, ApiError> {
    let users = state.store.list_users().await?;
    Ok(Json(json!({ "data": users })))
}

async fn admin_create_user(
    State(state): State<AppState>,
    _: Admin,
    Json(body): Json<NewUserBody>,
) -> Result<Response, ApiError> {
    let username = body.username.trim();
    if username.is_empty() || username.len() > 50 || !username.chars().all(|c| c.is_alphanumeric() || c == '_' || c == '.') {
        return Err(bad_request("username 1–50 karakter: huruf, angka, titik, atau garis bawah"));
    }
    if body.password.len() < 10 {
        return Err(bad_request("password minimal 10 karakter"));
    }
    let role = Role::parse(&body.role).map_err(|e| bad_request(&e.to_string()))?;
    if state.store.list_users().await?.iter().any(|u| u.username == username) {
        return Err(ApiError(StatusCode::CONFLICT, "username sudah dipakai".into()));
    }
    let network_ids = periksa_penugasan(&state, role, body.network_ids.as_deref().unwrap_or(&[])).await?;
    let hash = auth::hash_password(&body.password).map_err(internal)?;
    let id = state
        .store
        .create_user_dengan_penugasan(username, &hash, role.as_str(), &network_ids)
        .await?;
    Ok((
        StatusCode::CREATED,
        Json(json!({ "id": id, "username": username, "role": role.as_str(), "network_ids": network_ids })),
    )
        .into_response())
}

async fn admin_update_user(
    State(state): State<AppState>,
    Admin(me): Admin,
    Path(id): Path<i64>,
    Json(body): Json<UserPatchBody>,
) -> Result<Json<Value>, ApiError> {
    let role = body.role.as_deref().map(Role::parse).transpose().map_err(|e| bad_request(&e.to_string()))?;
    let users = state.store.list_users().await?;
    let target = users
        .iter()
        .find(|u| u.id == id)
        .ok_or_else(|| ApiError(StatusCode::NOT_FOUND, "pengguna tidak ditemukan".into()))?;

    // Admin tidak boleh mengunci dirinya sendiri dari halaman ini.
    if target.username == me.username {
        let demoted = role.is_some_and(|r| r != Role::Admin);
        let deactivated = body.active == Some(false);
        if demoted || deactivated {
            return Err(bad_request("tidak bisa menurunkan atau menonaktifkan akun sendiri"));
        }
    }

    // Peran efektif sesudah perubahan menentukan penugasan: akun bukan kpspam
    // selalu dibersihkan penugasannya, akun kpspam diganti bila network_ids dikirim.
    let peran_efektif = role.or_else(|| Role::parse(&target.role).ok()).unwrap_or(Role::Viewer);
    let penugasan: Option<Vec<i64>> = match (peran_efektif, &body.network_ids) {
        (Role::Kpspam, Some(ids)) => Some(periksa_penugasan(&state, peran_efektif, ids).await?),
        (Role::Kpspam, None) => None,
        (_, Some(ids)) if !ids.is_empty() => {
            return Err(bad_request("penugasan unit hanya untuk peran kpspam"));
        }
        _ => Some(Vec::new()),
    };
    state
        .store
        .update_user_dengan_penugasan(id, role.map(Role::as_str), body.active, penugasan.as_deref())
        .await?;
    Ok(Json(json!({ "id": id, "ok": true })))
}

async fn admin_list_networks(State(state): State<AppState>, _: Admin) -> Result<Json<Value>, ApiError> {
    let networks = state.store.list_networks().await?;
    Ok(Json(json!({ "data": networks })))
}

async fn admin_create_network(
    State(state): State<AppState>,
    _: Admin,
    Json(body): Json<NewNetworkBody>,
) -> Result<Response, ApiError> {
    let nama = body.nama.trim();
    if nama.is_empty() || nama.len() > 120 {
        return Err(bad_request("nama jaringan 1–120 karakter"));
    }
    let deskripsi = body.deskripsi.as_deref().map(str::trim).filter(|d| !d.is_empty());
    let id = state.store.create_network(nama, deskripsi).await?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id, "nama": nama }))).into_response())
}

/// Semua layer katalog, termasuk yang nonaktif dan untuk semua peran.
async fn admin_list_catalog(State(state): State<AppState>, _: Admin) -> Result<Json<Value>, ApiError> {
    let layers = state.store.list_catalog_admin().await?;
    Ok(Json(json!({ "data": layers })))
}

async fn admin_create_catalog(
    State(state): State<AppState>,
    Admin(me): Admin,
    Json(body): Json<CatalogInput>,
) -> Result<Response, ApiError> {
    let input = body.validated().map_err(|m| bad_request(&m))?;
    let id = state.store.create_catalog(&input).await?;
    tracing::info!(admin = %me.username, id, slug = %input.slug, min_role = %input.min_role, "layer katalog ditambah");
    Ok((StatusCode::CREATED, Json(json!({ "id": id, "slug": input.slug }))).into_response())
}

async fn admin_patch_catalog(
    State(state): State<AppState>,
    Admin(me): Admin,
    Path(id): Path<i64>,
    Json(body): Json<CatalogPatch>,
) -> Result<Json<Value>, ApiError> {
    let patch = body.validated().map_err(|m| bad_request(&m))?;
    if !state.store.update_catalog(id, &patch).await? {
        return Err(ApiError(StatusCode::NOT_FOUND, "layer tidak ditemukan".into()));
    }
    tracing::info!(admin = %me.username, id, "layer katalog diubah");
    Ok(Json(json!({ "id": id, "ok": true })))
}

async fn admin_delete_catalog(
    State(state): State<AppState>,
    Admin(me): Admin,
    Path(id): Path<i64>,
) -> Result<Response, ApiError> {
    if !state.store.delete_catalog(id).await? {
        return Err(ApiError(StatusCode::NOT_FOUND, "layer tidak ditemukan".into()));
    }
    tracing::info!(admin = %me.username, id, "layer katalog dihapus");
    Ok(StatusCode::NO_CONTENT.into_response())
}

async fn admin_list_imports(State(state): State<AppState>, _: Admin) -> Result<Json<Value>, ApiError> {
    let imports = state.store.list_imports(100, None).await?;
    Ok(Json(json!({ "data": imports })))
}

#[derive(Deserialize)]
struct CekTitikParams {
    lat: f64,
    lng: f64,
}

/// Cek titik layanan: desa titik itu, unit SPAM-nya, dan aset terpetakan terdekat.
/// Sama seperti data peta lain: publik untuk jaringan, sambungan rumah hanya
/// untuk peran yang boleh membaca data pelanggan. Statusnya indikasi jarak ke
/// jaringan terpetakan, bukan vonis terlayani.
async fn cek_titik(
    State(state): State<AppState>,
    MaybeUser(user): MaybeUser,
    Query(params): Query<CekTitikParams>,
) -> Result<Json<Value>, ApiError> {
    if !(-90.0..=90.0).contains(&params.lat) || !(-180.0..=180.0).contains(&params.lng) {
        return Err(bad_request("lat harus -90..90 dan lng harus -180..180"));
    }
    let scope = scope_opsional(&state, user).await?;
    let sertakan_sr = scope.as_ref().is_some_and(|s| s.user.role.can_read(FeatureType::Sr));
    let network_scope = scope.as_ref().and_then(|s| s.network_scope());
    let hasil = state.store.cek_titik(params.lat, params.lng, sertakan_sr, network_scope).await?;
    Ok(Json(json!({ "data": hasil })))
}

/// Daftar desa dengan capaian SPM (publik, tanpa nama pengurus Pokmas).
async fn list_desa(State(state): State<AppState>) -> Result<Json<Value>, ApiError> {
    let desa = state.store.list_desa().await?;
    Ok(Json(json!({ "data": desa })))
}

/// Detail satu desa. Publik untuk data umum; nama pengurus Pokmas hanya untuk editor dan admin.
async fn desa_detail(
    State(state): State<AppState>,
    MaybeUser(user): MaybeUser,
    Path(id): Path<i64>,
) -> Result<Json<Value>, ApiError> {
    let scope = scope_opsional(&state, user).await?;
    // Nama pengurus Pokmas hanya untuk peran berhak dan, bagi kpspam, desa unit tugasnya.
    let lihat_pengurus = scope
        .as_ref()
        .is_some_and(|s| s.user.role.punya(Izin::BacaNamaPokmas) && s.boleh_desa(id));
    let mut detail = state.store.desa_detail(id).await?.ok_or_else(desa_tidak_ditemukan)?;
    if !lihat_pengurus {
        sembunyikan_pengurus(&mut detail.pokmas);
    }
    Ok(Json(json!({ "data": detail })))
}

fn desa_tidak_ditemukan() -> ApiError {
    ApiError(StatusCode::NOT_FOUND, "desa tidak ditemukan".into())
}

fn sembunyikan_pengurus(pokmas: &mut Option<PokmasDesa>) {
    if let Some(p) = pokmas.as_mut() {
        p.kepala = None;
        p.bendahara = None;
        p.sekretaris = None;
    }
}

/// Pokmas efektif satu desa. Publik untuk nama dan perdes; nama pengurus dan catatan koreksi hanya untuk editor dan admin.
async fn desa_pokmas(
    State(state): State<AppState>,
    MaybeUser(user): MaybeUser,
    Path(id): Path<i64>,
) -> Result<Json<Value>, ApiError> {
    let scope = scope_opsional(&state, user).await?;
    let editor = scope
        .as_ref()
        .is_some_and(|s| s.user.role.punya(Izin::BacaNamaPokmas) && s.boleh_desa(id));
    let detail = state.store.pokmas_detail(id).await?.ok_or_else(desa_tidak_ditemukan)?;
    let mut pokmas = detail.efektif.pokmas;
    let koreksi = if editor {
        detail.koreksi.map(|k| {
            json!({ "catatan": k.catatan, "diperbarui_oleh": k.diperbarui_oleh, "diperbarui_pada": k.diperbarui_pada })
        })
    } else {
        sembunyikan_pengurus(&mut pokmas);
        None
    };
    Ok(Json(json!({
        "data": { "sumber": detail.efektif.sumber, "pokmas": pokmas, "koreksi": koreksi }
    })))
}

/// Ganti Pokmas satu desa dengan isian dari arsgis. Data arumanis tidak diubah.
async fn simpan_desa_pokmas(
    State(state): State<AppState>,
    Editor { user: me, scope }: Editor,
    Path(id): Path<i64>,
    Json(body): Json<PokmasInput>,
) -> Result<Json<Value>, ApiError> {
    scope.wajib_desa(id)?;
    let isian = body.validated().map_err(|m| bad_request(&m))?;
    if !state.store.simpan_pokmas_koreksi(id, &isian, &me.username).await? {
        return Err(desa_tidak_ditemukan());
    }
    tracing::info!(user = %me.username, desa = id, "pokmas desa diubah");
    Ok(Json(json!({ "id": id, "ok": true })))
}

/// Kembalikan Pokmas satu desa ke data arumanis dengan menghapus koreksinya.
async fn hapus_desa_pokmas(
    State(state): State<AppState>,
    Editor { user: me, scope }: Editor,
    Path(id): Path<i64>,
) -> Result<Response, ApiError> {
    scope.wajib_desa(id)?;
    if !state.store.desa_aktif(id).await? {
        return Err(desa_tidak_ditemukan());
    }
    state.store.hapus_pokmas_koreksi(id, &me.username).await?;
    tracing::info!(user = %me.username, desa = id, "pokmas desa dikembalikan ke data arumanis");
    Ok(StatusCode::NO_CONTENT.into_response())
}

/// Poligon desa dengan capaian SPM, untuk peta cakupan. Publik; nama pengurus tidak ikut.
async fn desa_geojson(State(state): State<AppState>) -> Result<Response, ApiError> {
    let rows = state.store.desa_geo().await?;
    let features: Vec<Value> = rows
        .into_iter()
        .filter_map(|d| {
            let geometry: Value = serde_json::from_str(&d.geometry).ok()?;
            Some(json!({
                "type": "Feature",
                "id": d.summary.id,
                "geometry": geometry,
                "properties": d.summary,
            }))
        })
        .collect();
    let mut response = Json(json!({ "type": "FeatureCollection", "features": features })).into_response();
    response
        .headers_mut()
        .insert(header::CONTENT_TYPE, HeaderValue::from_static("application/geo+json"));
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("public, max-age=300"));
    Ok(response)
}

/// Kelengkapan data per desa: SR tercatat vs SR di peta, pipa, batas, dan Pokmas.
/// Hanya editor dan admin global; akun kpspam ditolak karena ini agregat semua desa.
async fn kelengkapan(State(state): State<AppState>, Editor { scope, .. }: Editor) -> Result<Json<Value>, ApiError> {
    if scope.terbatas() {
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            "kelengkapan semua desa hanya untuk editor dan admin".into(),
        ));
    }
    let rows = state.store.kelengkapan_desa().await?;
    let mut por_status: BTreeMap<&str, i64> = BTreeMap::new();
    for r in &rows {
        *por_status.entry(r.status).or_default() += 1;
    }
    let ringkasan = json!({
        "jumlah_desa": rows.len(),
        "per_status": por_status,
        "sr_tercatat": rows.iter().map(|r| r.sr_tercatat).sum::<i64>(),
        "sr_peta": rows.iter().map(|r| r.sr_peta).sum::<i64>(),
        "pipa_km": rows.iter().map(|r| r.pipa_km).sum::<f64>(),
        "tanpa_pokmas": rows.iter().filter(|r| !r.punya_pokmas).count(),
        "pokmas_konflik": rows.iter().filter(|r| r.pokmas_konflik).count(),
    });
    Ok(Json(json!({ "ringkasan": ringkasan, "data": rows })))
}

async fn admin_sync(State(state): State<AppState>, Admin(me): Admin) -> Result<Json<Value>, ApiError> {
    match state.syncer.run(&format!("admin:{}", me.username)).await {
        Ok(report) => Ok(Json(json!(report))),
        Err(sync::SyncBusy) => Err(ApiError(StatusCode::CONFLICT, "sinkron lain sedang berjalan".into())),
    }
}

async fn admin_sync_runs(State(state): State<AppState>, _: Admin) -> Result<Json<Value>, ApiError> {
    let runs = state.store.list_sync_runs(20).await?;
    Ok(Json(json!({ "data": runs, "interval_menit": state.syncer.interval_menit() })))
}

/// Isian POST /api/v1/features. Atribut ikut di tingkat atas body, sama dengan nama kolomnya.
#[derive(Deserialize)]
struct AsetBaruBody {
    network_id: i64,
    feature_type: String,
    geometry: Value,
    #[serde(flatten)]
    atribut: AtributAset,
}

fn parse_body<T: serde::de::DeserializeOwned>(body: &[u8]) -> Result<T, ApiError> {
    serde_json::from_slice(body).map_err(|e| bad_request(&format!("isian tidak valid: {e}")))
}

/// 400 untuk isian yang tidak well-formed, 422 untuk aturan bisnis.
fn aset_error(e: AsetError) -> ApiError {
    match e {
        AsetError::Masukan(m) => ApiError(StatusCode::BAD_REQUEST, m),
        AsetError::Aturan(daftar) => ApiError(StatusCode::UNPROCESSABLE_ENTITY, daftar.join("; ")),
    }
}

fn hasil_tulis<T>(h: TulisHasil<T>) -> Result<T, ApiError> {
    match h {
        TulisHasil::Berhasil(v) => Ok(v),
        TulisHasil::TidakAda => Err(ApiError(StatusCode::NOT_FOUND, "data tidak ditemukan".into())),
        TulisHasil::Ditolak(e) => Err(aset_error(e)),
    }
}

async fn create_feature(
    State(state): State<AppState>,
    Editor { user, scope }: Editor,
    body: Bytes,
) -> Result<Response, ApiError> {
    let b: AsetBaruBody = parse_body(&body)?;
    scope.wajib_network(b.network_id)?;
    let feature_type = FeatureType::parse(&b.feature_type)?;
    let baru = AsetBaru { network_id: b.network_id, feature_type, geometry: b.geometry, atribut: b.atribut };
    let fitur = hasil_tulis(state.store.tambah_aset(baru, &user.username).await?)?;
    Ok((StatusCode::CREATED, Json(json!({ "data": fitur_geojson(&fitur) }))).into_response())
}

async fn patch_feature(
    State(state): State<AppState>,
    Editor { user, scope }: Editor,
    Path(id): Path<i64>,
    body: Bytes,
) -> Result<Json<Value>, ApiError> {
    scope.wajib_objek_network(state.store.jaringan_fitur(id).await?, "data tidak ditemukan")?;
    let mut v: Value = parse_body(&body)?;
    let obj = v.as_object_mut().ok_or_else(|| bad_request("isian harus berupa objek JSON"))?;
    let geometry = obj.remove("geometry");
    if matches!(geometry, Some(Value::Null)) {
        return Err(bad_request("geometry tidak boleh null"));
    }
    let atribut: AtributPatch = serde_json::from_value(v).map_err(|e| bad_request(&format!("isian tidak valid: {e}")))?;
    let fitur = hasil_tulis(state.store.ubah_aset(id, AsetUbah { geometry, atribut }, &user.username).await?)?;
    Ok(Json(json!({ "data": fitur_geojson(&fitur) })))
}

async fn delete_feature(
    State(state): State<AppState>,
    Editor { user, scope }: Editor,
    Path(id): Path<i64>,
) -> Result<Response, ApiError> {
    scope.wajib_objek_network(state.store.jaringan_fitur(id).await?, "data tidak ditemukan")?;
    hasil_tulis(state.store.hapus_aset(id, &user.username).await?)?;
    Ok(StatusCode::NO_CONTENT.into_response())
}

async fn feature_riwayat(
    State(state): State<AppState>,
    Editor { scope, .. }: Editor,
    Path(id): Path<i64>,
) -> Result<Json<Value>, ApiError> {
    scope.wajib_objek_network(state.store.jaringan_fitur(id).await?, "data tidak ditemukan")?;
    let riwayat = state
        .store
        .riwayat_aset(id)
        .await?
        .ok_or_else(|| ApiError(StatusCode::NOT_FOUND, "data tidak ditemukan".into()))?;
    Ok(Json(json!({ "data": riwayat })))
}

#[derive(Deserialize)]
struct TerhapusParams {
    limit: Option<i64>,
    page: Option<i64>,
}

/// Aset yang sedang terhapus, untuk dipulihkan. Terbaru dihapus di atas.
async fn daftar_terhapus(
    State(state): State<AppState>,
    Editor { scope, .. }: Editor,
    Query(params): Query<TerhapusParams>,
) -> Result<Json<Value>, ApiError> {
    let limit = params.limit.unwrap_or(50);
    if !(1..=200).contains(&limit) {
        return Err(bad_request("limit harus antara 1 dan 200"));
    }
    let page = params.page.unwrap_or(1);
    if page < 1 {
        return Err(bad_request("page harus 1 atau lebih"));
    }
    let (daftar, total) = state.store.daftar_terhapus(limit, (page - 1) * limit, scope.network_scope()).await?;
    Ok(Json(json!({ "data": daftar, "meta": { "page": page, "limit": limit, "total": total } })))
}

/// Pulihkan aset yang dihapus. Pemeriksaan batas desa dan atribut wajib diulang. Gagal menjawab 422.
async fn pulihkan_feature(
    State(state): State<AppState>,
    Editor { user, scope }: Editor,
    Path(id): Path<i64>,
) -> Result<Json<Value>, ApiError> {
    scope.wajib_objek_network(state.store.jaringan_fitur(id).await?, "aset tidak ditemukan")?;
    match state.store.pulihkan_aset(id, &user.username).await? {
        PulihHasil::Berhasil(fitur) => Ok(Json(json!({ "data": fitur_geojson(&fitur) }))),
        PulihHasil::TidakAda => Err(ApiError(StatusCode::NOT_FOUND, "aset tidak ditemukan".into())),
        PulihHasil::TidakTerhapus => Err(ApiError(StatusCode::CONFLICT, "aset tidak sedang dihapus".into())),
        PulihHasil::Ditolak(e) => Err(aset_error(e)),
    }
}

fn router(state: AppState, web_dist: PathBuf, basemap_dir: PathBuf) -> Router {
    let index = web_dist.join("index.html");
    let spa = ServeDir::new(&web_dist).fallback(tower_http::services::ServeFile::new(index));

    Router::new()
        .route("/healthz", get(healthz))
        .route("/api/v1/auth/login", post(login))
        .route("/api/v1/auth/sso", post(login_sso))
        .route("/api/v1/auth/logout", post(logout))
        .route("/api/v1/auth/me", get(me))
        .route("/api/v1/catalog", get(list_catalog))
        .route("/api/v1/networks", get(list_networks))
        .route("/api/v1/networks/{id}/geojson", get(network_geojson))
        .route("/api/v1/features/geojson", get(all_geojson))
        .route("/api/v1/features", post(create_feature))
        .route(
            "/api/v1/features/{id}",
            axum::routing::patch(patch_feature).delete(delete_feature),
        )
        .route("/api/v1/features/{id}/riwayat", get(feature_riwayat))
        .route("/api/v1/features/{id}/pulihkan", post(pulihkan_feature))
        .route("/api/v1/features/terhapus", get(daftar_terhapus))
        .route(
            "/api/v1/imports",
            get(list_imports).post(upload_import).layer(DefaultBodyLimit::max(MAX_IMPORT_BYTES)),
        )
        .route("/api/v1/networks/{id}/dashboard", get(dashboard))
        .route("/api/v1/admin/users", get(admin_list_users).post(admin_create_user))
        .route("/api/v1/admin/users/{id}", axum::routing::patch(admin_update_user))
        .route("/api/v1/admin/networks", get(admin_list_networks).post(admin_create_network))
        .route("/api/v1/admin/catalog", get(admin_list_catalog).post(admin_create_catalog))
        .route(
            "/api/v1/admin/catalog/{id}",
            axum::routing::patch(admin_patch_catalog).delete(admin_delete_catalog),
        )
        .route("/api/v1/admin/imports", get(admin_list_imports))
        .route("/api/v1/admin/sync", post(admin_sync))
        .route("/api/v1/admin/sync-runs", get(admin_sync_runs))
        .route("/api/v1/cek-titik", get(cek_titik))
        .route("/api/v1/desa", get(list_desa))
        .route("/api/v1/desa/geojson", get(desa_geojson))
        .route("/api/v1/desa/{id}", get(desa_detail))
        .route(
            "/api/v1/desa/{id}/pokmas",
            get(desa_pokmas).put(simpan_desa_pokmas).delete(hapus_desa_pokmas),
        )
        .route("/api/v1/dashboard/kelengkapan", get(kelengkapan))
        .route("/api/v1/imports/{id}", get(get_import))
        .route("/api/v1/imports/{id}/commit", post(commit_import))
        .route("/api/v1/imports/{id}/batal", post(batal_import))
        .route("/api/v1/pekerjaan", get(list_pekerjaan))
        .merge(kpspam_routes::routes())
        .merge(keuangan_routes::routes())
        .merge(profil_routes::routes())
        .merge(simamad_routes::routes())
        .merge(verifikasi_routes::routes())
        .merge(qfield_routes::routes())
        .merge(neraca_routes::routes())
        .merge(interop_routes::routes())
        .merge(keluaran_routes::routes())
        .merge(pelanggan_routes::router())
        .merge(simulasi_routes::routes())
        // Operasi dan pemeliharaan (Tahap C): gangguan, perbaikan, jadwal perawatan, dan rehabilitasi.
        .merge(om_routes::routes())
        // Elevasi dan hillshade DEMNAS (Ina-Geoportal/BIG), baca saja dari volume tile.
        .merge(demnas::routes())
        // Berkas PMTiles disajikan statis; ServeDir mendukung range request yang dibutuhkan PMTiles.
        .nest_service("/basemap", ServeDir::new(basemap_dir))
        .fallback_service(spa)
        .layer(CompressionLayer::new().gzip(true).br(true))
        .layer(TraceLayer::new_for_http())
        .layer(axum::middleware::from_fn(security_headers))
        .with_state(state)
}

/// Security header di semua respons (pentest 19 Des 2026). CSP masih
/// report-only supaya tile peta, foto, dan worker tidak patah diam-diam.
async fn security_headers(
    req: axum::extract::Request,
    next: axum::middleware::Next,
) -> Response {
    let mut res = next.run(req).await;
    let headers = res.headers_mut();
    for (name, value) in [
        ("strict-transport-security", "max-age=31536000; includeSubDomains"),
        ("x-content-type-options", "nosniff"),
        ("x-frame-options", "SAMEORIGIN"),
        ("referrer-policy", "strict-origin-when-cross-origin"),
        ("permissions-policy", "camera=(), microphone=(), geolocation=(self)"),
        (
            "content-security-policy-report-only",
            "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; \
             style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; \
             font-src 'self' data: https://fonts.gstatic.com; \
             img-src 'self' data: blob: https:; media-src 'self' blob: https:; \
             connect-src 'self' https: wss:; worker-src 'self' blob:; \
             object-src 'none'; base-uri 'self'; form-action 'self'; \
             frame-ancestors 'self'",
        ),
    ] {
        headers
            .entry(name)
            .or_insert_with(|| HeaderValue::from_static(value));
    }
    res
}

fn jwt_secret() -> Result<Vec<u8>, String> {
    let secret = env::var("JWT_SECRET").map_err(|_| "JWT_SECRET wajib di-set (minimal 32 karakter)".to_string())?;
    if secret.len() < 32 {
        return Err("JWT_SECRET terlalu pendek (minimal 32 karakter)".into());
    }
    Ok(secret.into_bytes())
}

/// `pipa-api create-user <username> <role> [network_id ...]`: password dari env
/// PIPA_PASSWORD atau baris pertama stdin. network_id hanya untuk peran kpspam
/// (unit tugasnya); penugasan juga bisa diatur dari halaman Admin.
async fn create_user(args: &[String]) -> Result<(), Box<dyn std::error::Error>> {
    let [username, role, network_ids @ ..] = args else {
        return Err(
            "pemakaian: pipa-api create-user <username> <viewer|kepala_desa|bendahara|editor|kpspam|admin> [network_id ...]"
                .into(),
        );
    };
    let role = Role::parse(role)?;
    let network_ids: Vec<i64> = network_ids.iter().map(|s| s.parse()).collect::<Result<_, _>>()?;
    if role != Role::Kpspam && !network_ids.is_empty() {
        return Err("network_id hanya untuk peran kpspam".into());
    }
    let password = match env::var("PIPA_PASSWORD") {
        Ok(p) => p,
        Err(_) => {
            let mut line = String::new();
            io::stdin().lock().read_line(&mut line)?;
            line.trim_end_matches(['\r', '\n']).to_string()
        }
    };
    if password.len() < 10 {
        return Err("password minimal 10 karakter".into());
    }

    let database_url = env::var("DATABASE_URL").map_err(|_| "DATABASE_URL wajib di-set")?;
    let store = Store::connect(&database_url).await?;
    store.migrate().await?;
    if !store.jaringan_semua_ada(&network_ids).await? {
        return Err("unit tugas tidak ditemukan".into());
    }
    let hash = auth::hash_password(&password)?;
    let id = store
        .create_user_dengan_penugasan(username, &hash, role.as_str(), &rapikan_network_ids(&network_ids))
        .await?;
    println!("pengguna '{username}' dibuat (id {id}, peran {})", role.as_str());
    if role == Role::Kpspam && network_ids.is_empty() {
        println!("akun kpspam belum ditugaskan unit; tugaskan dari halaman Admin");
    }
    Ok(())
}

async fn connect_and_migrate() -> Result<Store, Box<dyn std::error::Error>> {
    let database_url = env::var("DATABASE_URL").map_err(|_| "DATABASE_URL wajib di-set")?;
    let store = Store::connect(&database_url).await?;
    store.migrate().await?;
    Ok(store)
}

/// Membuat admin awal saat startup bila belum ada. Kredensial dari env, tidak tertulis di kode:
/// `ADMIN_USERNAME` (default `admin`) dan `ADMIN_PASSWORD` (minimal 10 karakter).
/// Bila pengguna itu sudah ada, tidak ada yang diubah, termasuk kata sandinya.
async fn ensure_admin(store: &Store) -> Result<(), Box<dyn std::error::Error>> {
    let username = env::var("ADMIN_USERNAME").ok().map(|u| u.trim().to_string()).filter(|u| !u.is_empty()).unwrap_or_else(|| "admin".into());
    let Some(password) = env::var("ADMIN_PASSWORD").ok().filter(|p| !p.is_empty()) else {
        tracing::info!("ADMIN_PASSWORD kosong: admin awal tidak dibuat otomatis");
        return Ok(());
    };
    if password.chars().count() < 10 {
        return Err("ADMIN_PASSWORD minimal 10 karakter".into());
    }
    if store.find_user(&username).await?.is_some() {
        return Ok(());
    }
    let hash = auth::hash_password(&password)?;
    store.create_user(&username, &hash, "admin").await?;
    tracing::info!(username = %username, "admin awal dibuat dari ADMIN_USERNAME/ADMIN_PASSWORD");
    Ok(())
}

/// `pipa-api load-batas-desa <file.geojson>`: ganti seluruh batas desa dari GeoJSON BPS.
async fn load_batas_desa(args: &[String]) -> Result<(), Box<dyn std::error::Error>> {
    let [path] = args else {
        return Err("pemakaian: pipa-api load-batas-desa <file.geojson>".into());
    };
    let text = std::fs::read_to_string(path)?;
    let batas = pipa_sync::parse_batas_desa(&text)?;
    let rows: Vec<pipa_store::BatasInput> = batas
        .into_iter()
        .map(|b| pipa_store::BatasInput {
            kode_bps: b.kode_bps,
            kecamatan: b.kecamatan,
            desa: b.desa,
            geometry: b.geometry.to_string(),
        })
        .collect();
    let sumber = PathBuf::from(path).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let store = connect_and_migrate().await?;
    let (jumlah, tanpa) = store.replace_batas_desa(&rows, &sumber).await?;
    println!("{jumlah} poligon desa dimuat dari {sumber}; desa aktif tanpa batas: {tanpa}");
    Ok(())
}

/// `pipa-api demnas-cek <folder-tile> <lat> <lng>`: periksa tile DEMNAS dan
/// elevasi satu titik tanpa menjalankan server. Untuk verifikasi sesudah
/// mount volume di server, misalnya titik Kota Cianjur -6.82 107.14.
fn demnas_cek(args: &[String]) -> Result<(), Box<dyn std::error::Error>> {
    let [dir, lat, lng] = args else {
        return Err("pemakaian: pipa-api demnas-cek <folder-tile> <lat> <lng>".into());
    };
    let lat: f64 = lat.parse().map_err(|_| "lat bukan angka")?;
    let lng: f64 = lng.parse().map_err(|_| "lng bukan angka")?;
    let demnas = demnas::Demnas::buka(std::path::Path::new(dir));
    println!("tile DEMNAS terbaca: {}", demnas.jumlah_tile());
    match demnas.elevasi_batch(&[(lat, lng)]).into_iter().next().flatten() {
        Some(elevasi) => println!("elevasi {lat}, {lng}: {elevasi:.1} m (DEMNAS BIG)"),
        None => println!("elevasi {lat}, {lng}: tidak ada data DEMNAS (di luar cakupan/nodata)"),
    }
    Ok(())
}

/// `pipa-api demnas-hillshade <folder-tile> <z> <x> <y> <berkas.png>`:
/// render satu tile hillshade DEMNAS ke berkas PNG untuk verifikasi visual
/// tanpa menjalankan server.
fn demnas_hillshade(args: &[String]) -> Result<(), Box<dyn std::error::Error>> {
    let [dir, z, x, y, keluar] = args else {
        return Err("pemakaian: pipa-api demnas-hillshade <folder-tile> <z> <x> <y> <berkas.png>".into());
    };
    let z: u8 = z.parse().map_err(|_| "z bukan angka")?;
    let x: u32 = x.parse().map_err(|_| "x bukan angka")?;
    let y: u32 = y.parse().map_err(|_| "y bukan angka")?;
    let demnas = demnas::Demnas::buka(std::path::Path::new(dir));
    let png = demnas.hillshade_png(z, x, y);
    std::fs::write(keluar, &png)?;
    println!("hillshade z{z} {x}/{y}: {} byte ditulis ke {keluar}", png.len());
    Ok(())
}

/// `pipa-api sync`: sinkron sekali dari arumanis, lalu keluar.
async fn sync_once() -> Result<(), Box<dyn std::error::Error>> {
    let store = connect_and_migrate().await?;
    let syncer = sync::Syncer::new(store, sync::SyncConfig::from_env());
    let report = syncer.run("cli").await.map_err(|_| "sinkron lain sedang berjalan")?;
    println!("{}", serde_json::to_string_pretty(&report)?);
    if report.status == "gagal" {
        return Err("sinkron gagal".into());
    }
    Ok(())
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    // Memuat `.env` dari folder kerja. Variabel yang sudah di-set di shell tidak ditimpa.
    dotenvy::dotenv().ok();
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "pipa_api=info,tower_http=info".into()),
        )
        .init();

    let args: Vec<String> = env::args().skip(1).collect();
    match args.first().map(String::as_str) {
        Some("create-user") => return create_user(&args[1..]).await,
        Some("load-batas-desa") => return load_batas_desa(&args[1..]).await,
        Some("sync") => return sync_once().await,
        Some("demnas-cek") => return demnas_cek(&args[1..]),
        Some("demnas-hillshade") => return demnas_hillshade(&args[1..]),
        _ => {}
    }

    let database_url = env::var("DATABASE_URL").map_err(|_| "DATABASE_URL wajib di-set (lihat .env.example)")?;
    let port: u16 = env::var("PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(8080);
    let web_dist = PathBuf::from(env::var("WEB_DIST").unwrap_or_else(|_| "web/dist".into()));
    let cookie_secure = env::var("COOKIE_SECURE").map(|v| v == "true").unwrap_or(false);

    let store = Store::connect(&database_url).await?;
    store.migrate().await?;
    tracing::info!("migrasi selesai");
    ensure_admin(&store).await?;

    let closed = store.close_stale_sync_runs().await?;
    if closed > 0 {
        tracing::warn!(closed, "catatan sinkron yang terhenti ditandai gagal");
    }
    let syncer = sync::Syncer::new(store.clone(), sync::SyncConfig::from_env());
    syncer.spawn_schedule();

    let foto_dir = PathBuf::from(env::var("FOTO_DIR").unwrap_or_else(|_| "data/foto".into()));
    let dokumen_dir = PathBuf::from(env::var("DOKUMEN_DIR").unwrap_or_else(|_| "data/dokumen".into()));
    let demnas_dir = PathBuf::from(env::var("ARSGIS_DEMNAS_DIR").unwrap_or_else(|_| "/data/demnas".into()));
    let demnas = Arc::new(demnas::Demnas::buka(&demnas_dir));
    let state = AppState { store, syncer, jwt_secret: jwt_secret()?, cookie_secure, foto_dir, dokumen_dir, demnas, arumanis: arumanis_auth::KonfigArumanis::dari_env(), pembatas_login: Arc::new(arumanis_auth::Pembatas::default()), pembatas_publik: Arc::new(pipa_core::interop::PembatasLaju::default()) };
    let basemap_dir = PathBuf::from(env::var("BASEMAP_DIR").unwrap_or_else(|_| "data".into()));
    let app = router(state, web_dist, basemap_dir);
    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    let listener = tokio::net::TcpListener::bind(addr).await?;
    tracing::info!("pipa-api mendengarkan di {addr}");

    // ConnectInfo dipakai pembatas laju endpoint publik untuk IP soket
    // bila header proxy tidak ada.
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(shutdown_signal())
    .await?;
    Ok(())
}

/// Berhenti rapi saat Ctrl+C (SIGINT) atau SIGTERM. Docker dan Coolify mengirim SIGTERM saat redeploy;
/// tanpa ini proses baru dimatikan paksa setelah batas waktu berhenti habis.
async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let terminate = async {
        match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            Ok(mut s) => {
                s.recv().await;
            }
            Err(_) => std::future::pending::<()>().await,
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();
    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn batas_daftar_impor_dijaga_wajar() {
        assert_eq!(batas_daftar_impor(None), 100);
        assert_eq!(batas_daftar_impor(Some(25)), 25);
        assert_eq!(batas_daftar_impor(Some(0)), 1);
        assert_eq!(batas_daftar_impor(Some(-5)), 1);
        assert_eq!(batas_daftar_impor(Some(10_000)), 200);
    }

    /// Smoke test pendaftaran rute: membangun router yang sama persis dengan
    /// produksi (semua rute, termasuk merge pelanggan/simulasi/OM/DEMNAS)
    /// tanpa database. Rute tidak valid panic di sini, bukan saat deploy.
    /// Insiden 2026-12-19: rute hillshade "{y}.png" lolos test lama karena
    /// tidak ada test yang mendaftarkan rute, lalu crash-loop di produksi.
    #[tokio::test]
    async fn router_produksi_terdaftar_tanpa_panic() {
        let store = Store::connect_lazy("postgres://uji:uji@127.0.0.1:1/uji")
            .expect("pool lazy tidak membuka koneksi");
        let syncer = sync::Syncer::new(
            store.clone(),
            sync::SyncConfig {
                base_url: "http://127.0.0.1".into(),
                token: None,
                api_key: None,
                interval_menit: 0,
            },
        );
        let state = AppState {
            store,
            syncer,
            jwt_secret: b"rahasia-uji-smoke-test-rute-32-karakter".to_vec(),
            cookie_secure: false,
            foto_dir: PathBuf::from("data/foto"),
            dokumen_dir: PathBuf::from("data/dokumen"),
            demnas: Arc::new(demnas::Demnas::buka(std::path::Path::new(
                "folder-tile-tidak-ada",
            ))),
            arumanis: arumanis_auth::KonfigArumanis::dari_env(),
            pembatas_login: Arc::new(arumanis_auth::Pembatas::default()),
            pembatas_publik: Arc::new(pipa_core::interop::PembatasLaju::default()),
        };
        let _app = router(
            state,
            PathBuf::from("web/dist"),
            PathBuf::from("data"),
        );
    }

    /// Bukti smoke test di atas menangkap pola rute penyebab insiden:
    /// parameter + akhiran dalam satu segmen ditolak axum 0.8 saat pendaftaran.
    #[test]
    #[should_panic(expected = "Only one parameter is allowed per path segment")]
    fn pola_rute_hillshade_lama_ditolak_saat_pendaftaran() {
        let _router: Router = Router::new().route(
            "/api/v1/demnas/hillshade/{z}/{x}/{y}.png",
            get(|| async { "tile" }),
        );
    }

    #[test]
    fn riwayat_impor_hanya_untuk_editor_dan_admin() {
        // Endpoint daftar memakai extractor Editor, yang mensyaratkan izin KelolaData.
        assert!(Role::Editor.punya(Izin::KelolaData));
        assert!(Role::Admin.punya(Izin::KelolaData));
        for role in [Role::Viewer, Role::KepalaDesa, Role::Bendahara] {
            assert!(!role.punya(Izin::KelolaData), "{role:?}");
        }
    }
}
