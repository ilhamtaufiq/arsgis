//! Endpoint pengaturan profil KPSPAM per unit SPAM (tab Profil di
//! `/kpspam`): Edit Profil, Dokumen (khusus dan kelembagaan), RPAM dan
//! audit, Alokasi Biaya OP, dan Informasi SDM.
//!
//! Izin (matriks di pipa-core): membaca untuk kpspam (unit tugas), admin,
//! dan editor (baca-saja semua unit); mengubah hanya kpspam (unit tugas)
//! dan admin. Bendahara, viewer, dan kepala desa tidak punya akses profil
//! maupun dokumen. Unit eksplisit di luar tugas kpspam: 403; objek per id
//! milik unit lain: 404.
//!
//! Berkas dokumen disimpan di volume `DOKUMEN_DIR` (bawaan `data/dokumen`,
//! pola sama dengan foto gangguan `FOTO_DIR`) dengan nama acak buatan
//! server. Berkas tidak pernah disajikan statis publik: unduhan lewat
//! endpoint terautentikasi ter-scope unit di bawah ini.

use argon2::password_hash::rand_core::{OsRng, RngCore};
use axum::{
    body::Bytes,
    extract::{DefaultBodyLimit, Path, Query, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post, put},
    Json, Router,
};
use pipa_core::profil::{
    ekstensi_dokumen, nama_unduhan_aman, periksa_berkas_dokumen, validasi_dokumen_khusus,
    AlokasiOpMasukan, DokumenKelembagaanMasukan, DokumenKhususMasukan, ProfilMasukan, RpamMasukan,
    SdmMasukan, MAKS_DOKUMEN_BYTES,
};
use pipa_core::tanggal::Tanggal;
use pipa_store::BerkasBaru;
use serde::Deserialize;
use serde_json::{json, Value};

use crate::kpspam_routes::pilih_unit;
use crate::otorisasi::{Diizinkan, ProfilBaca, ProfilKelola, Scope};
use crate::{bad_request, ApiError, AppState};

/// Tubuh unggahan: berkas maksimal ditambah sedikit ruang pemeriksaan.
const BATAS_TUBUH_DOKUMEN: usize = MAKS_DOKUMEN_BYTES + 1024;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route(
            "/api/v1/kpspam/profil",
            get(ambil_profil).put(simpan_profil),
        )
        .route("/api/v1/kpspam/profil/ringkas", get(ringkas_kelengkapan))
        .route("/api/v1/kpspam/profil/rpam", put(simpan_rpam))
        .route(
            "/api/v1/kpspam/profil/dokumen-khusus/{jenis}",
            put(simpan_dokumen_khusus)
                .post(unggah_dokumen_khusus)
                .layer(DefaultBodyLimit::max(BATAS_TUBUH_DOKUMEN)),
        )
        .route(
            "/api/v1/kpspam/profil/dokumen-kelembagaan",
            post(unggah_dokumen_kelembagaan).layer(DefaultBodyLimit::max(BATAS_TUBUH_DOKUMEN)),
        )
        .route(
            "/api/v1/kpspam/profil/dokumen-kelembagaan/{id}/hapus",
            post(hapus_dokumen_kelembagaan),
        )
        .route(
            "/api/v1/kpspam/profil/berkas/{sumber}/{id}",
            get(unduh_berkas),
        )
        .route("/api/v1/kpspam/profil/alokasi-op", post(tambah_alokasi_op))
        .route(
            "/api/v1/kpspam/profil/alokasi-op/{id}",
            put(ubah_alokasi_op),
        )
        .route(
            "/api/v1/kpspam/profil/alokasi-op/{id}/hapus",
            post(hapus_alokasi_op),
        )
        .route("/api/v1/kpspam/profil/sdm", post(tambah_sdm))
        .route("/api/v1/kpspam/profil/sdm/{id}", put(ubah_sdm))
        .route("/api/v1/kpspam/profil/sdm/{id}/hapus", post(hapus_sdm))
}

/// Tanggal berjalan menurut WIB, untuk tahun dan periode berjalan.
fn hari_ini_wib() -> Tanggal {
    let detik = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    Tanggal::dari_unix(detik, 420)
}

fn tahun_berjalan() -> i64 {
    hari_ini_wib().format()[0..4].parse().unwrap_or(2026)
}

fn periode_berjalan() -> String {
    hari_ini_wib().format()[0..7].to_string()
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

/// Objek per id: milik unit lain atau tidak ada sama-sama 404. Mengembalikan
/// network_id objek untuk pemeriksaan lanjutan di store.
async fn wajib_objek(
    state: &AppState,
    scope: &Scope,
    jenis: &str,
    id: i64,
    pesan: &str,
) -> Result<i64, ApiError> {
    let network_id = state.store.profil_objek_network(jenis, id).await?;
    scope.wajib_objek_network(network_id, pesan)
}

#[derive(Deserialize)]
struct UnitParams {
    network_id: Option<i64>,
}

async fn ambil_profil(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<ProfilBaca>,
    Query(p): Query<UnitParams>,
) -> Result<Json<Value>, ApiError> {
    let network_id = unit_ada(&state, &scope, p.network_id).await?;
    let data = state
        .store
        .profil_unit(network_id, &periode_berjalan(), tahun_berjalan())
        .await?
        .ok_or_else(|| ApiError(StatusCode::NOT_FOUND, "jaringan tidak ditemukan".into()))?;
    Ok(Json(
        json!({ "data": data, "meta": { "network_id": network_id } }),
    ))
}

/// Kelengkapan profil saja, untuk panel Perlu dilengkapi di beranda /kpspam.
async fn ringkas_kelengkapan(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<ProfilBaca>,
    Query(p): Query<UnitParams>,
) -> Result<Json<Value>, ApiError> {
    let network_id = unit_ada(&state, &scope, p.network_id).await?;
    let data = state
        .store
        .profil_kelengkapan(network_id, tahun_berjalan())
        .await?
        .ok_or_else(|| ApiError(StatusCode::NOT_FOUND, "jaringan tidak ditemukan".into()))?;
    Ok(Json(
        json!({ "data": data, "meta": { "network_id": network_id } }),
    ))
}

#[derive(Deserialize)]
struct SimpanProfilBody {
    network_id: Option<i64>,
    #[serde(flatten)]
    isian: ProfilMasukan,
}

async fn simpan_profil(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<ProfilKelola>,
    Json(body): Json<SimpanProfilBody>,
) -> Result<Json<Value>, ApiError> {
    let network_id = unit_ada(&state, &scope, body.network_id).await?;
    let isian = body.isian.validasi().map_err(|m| bad_request(&m))?;
    // Desa tujuan eksplisit di luar desa unit tugas kpspam ditolak 403,
    // pola yang sama dengan endpoint lain. Editor/admin global bebas.
    if let Some(desa_id) = isian.desa_id {
        scope.wajib_desa(desa_id)?;
    }
    let data = state
        .store
        .profil_simpan(network_id, &isian, &user.username)
        .await?;
    Ok(Json(json!({ "data": data })))
}

#[derive(Deserialize)]
struct SimpanRpamBody {
    network_id: Option<i64>,
    #[serde(flatten)]
    isian: RpamMasukan,
}

async fn simpan_rpam(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<ProfilKelola>,
    Json(body): Json<SimpanRpamBody>,
) -> Result<Json<Value>, ApiError> {
    let network_id = unit_ada(&state, &scope, body.network_id).await?;
    let isian = body.isian.validasi().map_err(|m| bad_request(&m))?;
    let data = state
        .store
        .profil_rpam_simpan(network_id, &isian, &user.username)
        .await?;
    Ok(Json(json!({ "data": data })))
}

#[derive(Deserialize)]
struct SimpanDokumenKhususBody {
    network_id: Option<i64>,
    #[serde(flatten)]
    isian: DokumenKhususMasukan,
}

/// Simpan metadata dokumen khusus tanpa berkas baru. Ada=true wajib berkas
/// aktif yang sudah terunggah; unggahan berkas memakai POST pada rute sama.
async fn simpan_dokumen_khusus(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<ProfilKelola>,
    Path(jenis): Path<String>,
    Json(body): Json<SimpanDokumenKhususBody>,
) -> Result<Json<Value>, ApiError> {
    let network_id = unit_ada(&state, &scope, body.network_id).await?;
    let punya_berkas = state
        .store
        .dokumen_khusus_aktif(network_id, &jenis)
        .await?
        .is_some_and(|d| d.punya_berkas);
    let isian =
        validasi_dokumen_khusus(&jenis, &body.isian, punya_berkas).map_err(|m| bad_request(&m))?;
    let data = state
        .store
        .dokumen_khusus_simpan_metadata(network_id, &isian, &user.username)
        .await?;
    Ok(Json(json!({ "data": data })))
}

#[derive(Deserialize)]
struct UnggahDokumenKhususParams {
    network_id: Option<i64>,
    nama_file: Option<String>,
    legalitas: Option<String>,
    periode_awal: Option<i64>,
    periode_akhir: Option<i64>,
    tanggal_dokumen: Option<String>,
}

/// Unggah berkas dokumen khusus (body mentah pola foto gangguan) beserta
/// metadatanya di query. Berkas lama dihapus lunak tercatat sebagai diganti.
async fn unggah_dokumen_khusus(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<ProfilKelola>,
    Path(jenis): Path<String>,
    Query(p): Query<UnggahDokumenKhususParams>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Response, ApiError> {
    let network_id = unit_ada(&state, &scope, p.network_id).await?;
    let masukan = DokumenKhususMasukan {
        ada: true,
        legalitas: p.legalitas,
        periode_awal: p.periode_awal,
        periode_akhir: p.periode_akhir,
        tanggal_dokumen: p.tanggal_dokumen,
    };
    let isian = validasi_dokumen_khusus(&jenis, &masukan, true).map_err(|m| bad_request(&m))?;
    let berkas = tulis_berkas(&state, &body, p.nama_file.as_deref(), &headers).await?;
    match state
        .store
        .dokumen_khusus_unggah(network_id, &isian, &berkas, &user.username)
        .await
    {
        Ok(data) => Ok((StatusCode::CREATED, Json(json!({ "data": data }))).into_response()),
        Err(e) => {
            hapus_berkas_fisik(&state, &berkas.berkas).await;
            Err(e.into())
        }
    }
}

#[derive(Deserialize)]
struct UnggahKelembagaanParams {
    network_id: Option<i64>,
    nama_file: Option<String>,
    jenis_dokumen: Option<String>,
    keterangan: Option<String>,
    tanggal: Option<String>,
}

async fn unggah_dokumen_kelembagaan(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<ProfilKelola>,
    Query(p): Query<UnggahKelembagaanParams>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Response, ApiError> {
    let network_id = unit_ada(&state, &scope, p.network_id).await?;
    let isian = DokumenKelembagaanMasukan {
        jenis_dokumen: p.jenis_dokumen,
        keterangan: p.keterangan,
        tanggal: p.tanggal,
    }
    .validasi()
    .map_err(|m| bad_request(&m))?;
    let berkas = tulis_berkas(&state, &body, p.nama_file.as_deref(), &headers).await?;
    match state
        .store
        .dokumen_kelembagaan_tambah(network_id, &isian, &berkas, &user.username)
        .await
    {
        Ok(data) => Ok((StatusCode::CREATED, Json(json!({ "data": data }))).into_response()),
        Err(e) => {
            hapus_berkas_fisik(&state, &berkas.berkas).await;
            Err(e.into())
        }
    }
}

#[derive(Deserialize)]
struct HapusBody {
    alasan: Option<String>,
}

fn alasan_wajib(body: &HapusBody) -> Result<String, ApiError> {
    let alasan = body
        .alasan
        .as_deref()
        .map(str::trim)
        .filter(|a| !a.is_empty());
    match alasan {
        Some(a) if a.chars().count() <= 500 => Ok(a.to_string()),
        Some(_) => Err(bad_request("alasan maksimal 500 karakter")),
        None => Err(bad_request("alasan penghapusan wajib diisi")),
    }
}

async fn hapus_dokumen_kelembagaan(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<ProfilKelola>,
    Path(id): Path<i64>,
    Json(body): Json<HapusBody>,
) -> Result<Json<Value>, ApiError> {
    wajib_objek(
        &state,
        &scope,
        "dokumen_kelembagaan",
        id,
        "dokumen tidak ditemukan",
    )
    .await?;
    let alasan = alasan_wajib(&body)?;
    if !state
        .store
        .dokumen_kelembagaan_hapus(id, &alasan, &user.username)
        .await?
    {
        return Err(ApiError(
            StatusCode::NOT_FOUND,
            "dokumen tidak ditemukan".into(),
        ));
    }
    Ok(Json(json!({ "data": { "id": id, "dihapus": true } })))
}

/// Berkas hanya nama acak buatan server dengan ekstensi pdf/jpg/png.
/// Dipakai sebelum membuka berkas dari disk.
fn berkas_aman(nama: &str) -> bool {
    let Some((stem, ext)) = nama.rsplit_once('.') else {
        return false;
    };
    stem.len() == 32
        && stem
            .bytes()
            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
        && matches!(ext, "pdf" | "jpg" | "png")
}

fn nama_berkas_acak(ext: &str) -> String {
    let mut bytes = [0u8; 16];
    OsRng.fill_bytes(&mut bytes);
    let hex: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
    format!("{hex}.{ext}")
}

/// Periksa isi berkas (magic bytes, ekstensi, content-type, ukuran) lalu
/// tulis ke DOKUMEN_DIR dengan nama acak. Nama asli hanya metadata.
async fn tulis_berkas(
    state: &AppState,
    body: &Bytes,
    nama_file: Option<&str>,
    headers: &HeaderMap,
) -> Result<BerkasBaru, ApiError> {
    let content_type = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok());
    let mime =
        periksa_berkas_dokumen(body, nama_file, content_type).map_err(|m| bad_request(&m))?;
    let ext = ekstensi_dokumen(mime).ok_or_else(|| bad_request("tipe berkas tidak didukung"))?;
    tokio::fs::create_dir_all(&state.dokumen_dir)
        .await
        .map_err(|e| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("folder dokumen tidak bisa dibuat: {e}"),
            )
        })?;
    let berkas = nama_berkas_acak(ext);
    tokio::fs::write(state.dokumen_dir.join(&berkas), body)
        .await
        .map_err(|e| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("berkas dokumen tidak bisa disimpan: {e}"),
            )
        })?;
    Ok(BerkasBaru {
        berkas,
        nama_asli: nama_file
            .map(str::trim)
            .filter(|n| !n.is_empty())
            .map(str::to_string),
        mime: mime.to_string(),
        ukuran_bytes: body.len() as i64,
    })
}

async fn hapus_berkas_fisik(state: &AppState, berkas: &str) {
    // Metadata gagal disimpan, berkasnya dibuang agar tidak ada berkas yatim.
    if berkas_aman(berkas) {
        let _ = tokio::fs::remove_file(state.dokumen_dir.join(berkas)).await;
    }
}

/// Unduh berkas dokumen. Terautentikasi dan ter-scope unit: kpspam unit
/// tugas, admin, dan editor baca; berkas unit lain menjawab 404.
async fn unduh_berkas(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<ProfilBaca>,
    Path((sumber, id)): Path<(String, i64)>,
) -> Result<Response, ApiError> {
    let berkas = state.store.profil_berkas_unduhan(&sumber, id).await?;
    let berkas = match berkas {
        Some(b) if scope.boleh_network(b.network_id) => b,
        _ => {
            return Err(ApiError(
                StatusCode::NOT_FOUND,
                "berkas dokumen tidak ditemukan".into(),
            ))
        }
    };
    if !berkas_aman(&berkas.berkas) {
        return Err(ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "nama berkas dokumen tidak valid".into(),
        ));
    }
    let bytes = tokio::fs::read(state.dokumen_dir.join(&berkas.berkas))
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::NOT_FOUND,
                "berkas dokumen tidak ditemukan".into(),
            )
        })?;
    let nama_unduhan = nama_unduhan_aman(berkas.nama_asli.as_deref(), &berkas.mime);
    let mut response = bytes.into_response();
    let headers = response.headers_mut();
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_str(&berkas.mime)
            .unwrap_or(HeaderValue::from_static("application/octet-stream")),
    );
    headers.insert(
        header::CONTENT_DISPOSITION,
        HeaderValue::from_str(&format!("attachment; filename=\"{nama_unduhan}\""))
            .unwrap_or(HeaderValue::from_static("attachment")),
    );
    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-cache"),
    );
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    Ok(response)
}

#[derive(Deserialize)]
struct AlokasiOpBody {
    network_id: Option<i64>,
    #[serde(flatten)]
    isian: AlokasiOpMasukan,
}

async fn tambah_alokasi_op(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<ProfilKelola>,
    Json(body): Json<AlokasiOpBody>,
) -> Result<Response, ApiError> {
    let network_id = unit_ada(&state, &scope, body.network_id).await?;
    let isian = body.isian.validasi().map_err(|m| bad_request(&m))?;
    let data = state
        .store
        .alokasi_op_tambah(network_id, &isian, &user.username)
        .await?;
    Ok((StatusCode::CREATED, Json(json!({ "data": data }))).into_response())
}

async fn ubah_alokasi_op(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<ProfilKelola>,
    Path(id): Path<i64>,
    Json(body): Json<AlokasiOpMasukan>,
) -> Result<Json<Value>, ApiError> {
    wajib_objek(
        &state,
        &scope,
        "alokasi_op",
        id,
        "alokasi biaya OP tidak ditemukan",
    )
    .await?;
    let isian = body.validasi().map_err(|m| bad_request(&m))?;
    let data = state
        .store
        .alokasi_op_ubah(id, &isian, &user.username)
        .await?
        .ok_or_else(|| {
            ApiError(
                StatusCode::NOT_FOUND,
                "alokasi biaya OP tidak ditemukan".into(),
            )
        })?;
    Ok(Json(json!({ "data": data })))
}

async fn hapus_alokasi_op(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<ProfilKelola>,
    Path(id): Path<i64>,
    Json(body): Json<HapusBody>,
) -> Result<Json<Value>, ApiError> {
    wajib_objek(
        &state,
        &scope,
        "alokasi_op",
        id,
        "alokasi biaya OP tidak ditemukan",
    )
    .await?;
    let alasan = alasan_wajib(&body)?;
    if !state
        .store
        .alokasi_op_hapus(id, &alasan, &user.username)
        .await?
    {
        return Err(ApiError(
            StatusCode::NOT_FOUND,
            "alokasi biaya OP tidak ditemukan".into(),
        ));
    }
    Ok(Json(json!({ "data": { "id": id, "dihapus": true } })))
}

#[derive(Deserialize)]
struct SdmBody {
    network_id: Option<i64>,
    #[serde(flatten)]
    isian: SdmMasukan,
}

async fn tambah_sdm(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<ProfilKelola>,
    Json(body): Json<SdmBody>,
) -> Result<Response, ApiError> {
    let network_id = unit_ada(&state, &scope, body.network_id).await?;
    let isian = body.isian.validasi().map_err(|m| bad_request(&m))?;
    let data = state
        .store
        .sdm_tambah(network_id, &isian, &user.username)
        .await?;
    Ok((StatusCode::CREATED, Json(json!({ "data": data }))).into_response())
}

async fn ubah_sdm(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<ProfilKelola>,
    Path(id): Path<i64>,
    Json(body): Json<SdmMasukan>,
) -> Result<Json<Value>, ApiError> {
    let network_id = wajib_objek(&state, &scope, "sdm", id, "jabatan tidak ditemukan").await?;
    let isian = body.validasi().map_err(|m| bad_request(&m))?;
    let data = state
        .store
        .sdm_ubah(network_id, id, &isian, &user.username)
        .await?
        .ok_or_else(|| ApiError(StatusCode::NOT_FOUND, "jabatan tidak ditemukan".into()))?;
    Ok(Json(json!({ "data": data })))
}

async fn hapus_sdm(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<ProfilKelola>,
    Path(id): Path<i64>,
    Json(body): Json<HapusBody>,
) -> Result<Json<Value>, ApiError> {
    wajib_objek(&state, &scope, "sdm", id, "jabatan tidak ditemukan").await?;
    let alasan = alasan_wajib(&body)?;
    if !state.store.sdm_hapus(id, &alasan, &user.username).await? {
        return Err(ApiError(
            StatusCode::NOT_FOUND,
            "jabatan tidak ditemukan".into(),
        ));
    }
    Ok(Json(json!({ "data": { "id": id, "dihapus": true } })))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::CurrentUser;
    use pipa_core::{Izin, Role};

    fn pengguna(role: Role) -> CurrentUser {
        CurrentUser {
            username: "uji".into(),
            role,
        }
    }

    #[test]
    fn izin_profil_editor_baca_saja_bendahara_tanpa_akses() {
        // Extractor ProfilBaca/ProfilKelola memeriksa izin ini di matriks.
        assert!(Role::Editor.punya(Izin::BacaProfil));
        assert!(!Role::Editor.punya(Izin::KelolaProfil));
        assert!(Role::Kpspam.punya(Izin::KelolaProfil));
        assert!(Role::Admin.punya(Izin::KelolaProfil));
        for role in [Role::Bendahara, Role::Viewer, Role::KepalaDesa] {
            assert!(!role.punya(Izin::BacaProfil), "{role:?}");
            assert!(!role.punya(Izin::KelolaProfil), "{role:?}");
        }
    }

    #[test]
    fn unduh_lintas_unit_ditolak_sebagai_tidak_ditemukan() {
        // Logika scope unduhan: berkas hanya dikirim bila unitnya boleh;
        // selain itu handler menjawab 404 yang sama dengan berkas tidak ada.
        let scope = Scope::kpspam(pengguna(Role::Kpspam), vec![(3, Some(10))]);
        assert!(scope.boleh_network(3));
        assert!(!scope.boleh_network(4));
        let editor = Scope::global(pengguna(Role::Editor));
        assert!(editor.boleh_network(4));
    }

    #[test]
    fn nama_berkas_server_hanya_acak_pdf_jpg_png() {
        assert!(berkas_aman("0123456789abcdef0123456789abcdef.pdf"));
        assert!(berkas_aman("0123456789abcdef0123456789abcdef.jpg"));
        assert!(berkas_aman("0123456789abcdef0123456789abcdef.png"));
        assert!(!berkas_aman("../../etc/passwd"));
        assert!(!berkas_aman("renbis.pdf"));
        assert!(!berkas_aman("0123456789abcdef0123456789abcdef.exe"));
        let acak = nama_berkas_acak("pdf");
        assert!(berkas_aman(&acak));
        assert_ne!(acak, nama_berkas_acak("pdf"));
    }

    #[test]
    fn alasan_hapus_wajib_dan_dibatasi() {
        assert!(alasan_wajib(&HapusBody { alasan: None }).is_err());
        assert!(alasan_wajib(&HapusBody {
            alasan: Some("  ".into())
        })
        .is_err());
        assert_eq!(
            alasan_wajib(&HapusBody {
                alasan: Some("  salah catat ".into())
            })
            .unwrap(),
            "salah catat"
        );
    }
}
