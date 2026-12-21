//! Endpoint pelanggan, dusun, cakupan layanan, dan riwayat koreksi Pokmas.
//! Setiap handler memakai `Diizinkan<...>` untuk izinnya. Matriks izinnya ada di pipa-core.

use std::collections::HashSet;

use axum::{
    body::Bytes,
    extract::{DefaultBodyLimit, Path, Query, State},
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post, put},
    Json, Router,
};
use pipa_core::pelanggan_csv::{
    buat_csv_pelanggan, parse_csv_pelanggan, templat_csv_pelanggan, validasi_baris_impor, HasilBarisImpor,
    SumberSrImpor, MAKS_UKURAN_IMPOR_PELANGGAN,
};
use pipa_core::tanggal::Tanggal;
use pipa_core::{
    cakupan_json, hitung_cakupan, validasi_dusun, validasi_pelanggan, validasi_pelanggan_baru, DusunMasukan,
    PelangganBaruMasukan, PelangganMasukan, StatusPelanggan,
};
use pipa_store::{
    BarisCommitImpor, CakupanDesa, DenganSrHasil, DusunCakupan, DusunTulis, FilterPelanggan, PelangganTulis,
    SetDusunHasil, UnitPelanggan,
};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::kpspam_routes::pilih_unit;
use crate::otorisasi::{CakupanBaca, DataKelola, Diizinkan, NamaPokmasBaca, PelangganBaca, PelangganKelola, Scope};
use crate::{bad_request, desa_tidak_ditemukan, parse_body, ApiError, AppState};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/v1/pelanggan", get(daftar_pelanggan).post(tambah_pelanggan))
        .route("/api/v1/pelanggan/dengan-sr", post(tambah_pelanggan_dengan_sr))
        .route(
            "/api/v1/pelanggan/impor/pratinjau",
            post(pratinjau_impor_pelanggan).layer(DefaultBodyLimit::max(MAKS_UKURAN_IMPOR_PELANGGAN)),
        )
        .route(
            "/api/v1/pelanggan/impor",
            post(commit_impor_pelanggan).layer(DefaultBodyLimit::max(MAKS_UKURAN_IMPOR_PELANGGAN)),
        )
        .route("/api/v1/pelanggan/impor/templat", get(templat_impor_pelanggan))
        .route("/api/v1/pelanggan/ekspor", get(ekspor_pelanggan))
        .route("/api/v1/pelanggan/{id}", get(detail_pelanggan).put(ubah_pelanggan))
        .route("/api/v1/pelanggan/{id}/riwayat", get(riwayat_pelanggan))
        .route("/api/v1/sr", get(daftar_sr))
        .route("/api/v1/sr/{id}/pelanggan", get(pelanggan_dari_sr))
        .route("/api/v1/desa/{id}/dusun", get(daftar_dusun).post(tambah_dusun))
        .route("/api/v1/dusun/{id}", put(ubah_dusun))
        .route("/api/v1/desa/{id}/cakupan", get(cakupan_desa))
        .route("/api/v1/features/{id}/dusun", put(set_dusun_sr))
        .route("/api/v1/desa/{id}/pokmas/riwayat", get(riwayat_pokmas))
}

#[derive(Deserialize)]
struct DaftarParams {
    q: Option<String>,
    desa_id: Option<i64>,
    dusun_id: Option<i64>,
    status: Option<String>,
    limit: Option<i64>,
}

/// Daftar pelanggan dengan pencarian nama atau nomor meter, dan filter dusun, status, dan desa.
async fn daftar_pelanggan(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<PelangganBaca>,
    Query(p): Query<DaftarParams>,
) -> Result<Json<Value>, ApiError> {
    let status = match p.status.as_deref().filter(|s| !s.is_empty()) {
        None => None,
        Some(s) => Some(StatusPelanggan::parse(s).map_err(|m| bad_request(&m))?),
    };
    let filter = FilterPelanggan {
        q: p.q,
        desa_id: p.desa_id,
        dusun_id: p.dusun_id,
        status,
        limit: p.limit.unwrap_or(200),
        network_ids: scope.network_ids.clone(),
    };
    let rows = state.store.list_pelanggan(&filter).await?;
    Ok(Json(json!({ "data": rows })))
}

#[derive(Deserialize)]
struct SrParams {
    desa_id: Option<i64>,
    dusun_id: Option<i64>,
    q: Option<String>,
}

/// Titik SR untuk dipilih saat menambah pelanggan.
async fn daftar_sr(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<PelangganBaca>,
    Query(p): Query<SrParams>,
) -> Result<Json<Value>, ApiError> {
    let rows = state
        .store
        .list_sr(p.desa_id, p.dusun_id, p.q.as_deref(), scope.network_scope())
        .await?;
    Ok(Json(json!({ "data": rows })))
}

async fn detail_pelanggan(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<PelangganBaca>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, ApiError> {
    scope.wajib_objek_network(state.store.jaringan_pelanggan(id).await?, "pelanggan tidak ditemukan")?;
    let row = state
        .store
        .get_pelanggan(id)
        .await?
        .ok_or_else(pelanggan_tidak_ditemukan)?;
    Ok(Json(json!({ "data": row })))
}

fn pelanggan_tidak_ditemukan() -> ApiError {
    ApiError(StatusCode::NOT_FOUND, "pelanggan tidak ditemukan".into())
}

/// Hasil tulis pelanggan ke respons. Penolakan dipetakan ke status yang sesuai.
fn respons_pelanggan(h: PelangganTulis, sukses: StatusCode) -> Result<Response, ApiError> {
    match h {
        PelangganTulis::Berhasil(row) => Ok((sukses, Json(json!({ "data": row }))).into_response()),
        PelangganTulis::TidakAda => Err(pelanggan_tidak_ditemukan()),
        PelangganTulis::SrTidakValid => Err(ApiError(
            StatusCode::UNPROCESSABLE_ENTITY,
            "titik SR tidak ditemukan atau sudah dihapus".into(),
        )),
        PelangganTulis::NomorMeterDipakai => Err(ApiError(
            StatusCode::CONFLICT,
            "nomor meter sudah dipakai pelanggan lain".into(),
        )),
    }
}

fn isian_pelanggan(body: &[u8]) -> Result<pipa_core::PelangganIsian, ApiError> {
    let m: PelangganMasukan = parse_body(body)?;
    validasi_pelanggan(&m).map_err(|m| bad_request(&m))
}

/// SR tujuan isian harus berada di unit tugas akun kpspam. SR unit lain
/// diperlakukan sama seperti SR tidak valid (422), supaya keberadaannya
/// tidak bocor; peran global tidak dibatasi.
async fn periksa_sr_scope(
    state: &AppState,
    scope: &crate::otorisasi::Scope,
    sr_feature_id: i64,
) -> Result<(), ApiError> {
    if scope.terbatas() {
        let network_id = state.store.jaringan_fitur(sr_feature_id).await?;
        if !network_id.is_some_and(|id| scope.boleh_network(id)) {
            return Err(ApiError(
                StatusCode::UNPROCESSABLE_ENTITY,
                "titik SR tidak ditemukan atau sudah dihapus".into(),
            ));
        }
    }
    Ok(())
}

async fn tambah_pelanggan(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<PelangganKelola>,
    body: Bytes,
) -> Result<Response, ApiError> {
    let isian = isian_pelanggan(&body)?;
    if let Some(desa_id) = isian.desa_id {
        scope.wajib_desa(desa_id)?;
    }
    periksa_sr_scope(&state, &scope, isian.sr_feature_id).await?;
    let hasil = state.store.tambah_pelanggan(&isian, &user.username).await?;
    if let PelangganTulis::Berhasil(row) = &hasil {
        tracing::info!(user = %user.username, pelanggan = row.id, "pelanggan ditambah");
    }
    respons_pelanggan(hasil, StatusCode::CREATED)
}

async fn ubah_pelanggan(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<PelangganKelola>,
    Path(id): Path<i64>,
    body: Bytes,
) -> Result<Response, ApiError> {
    scope.wajib_objek_network(state.store.jaringan_pelanggan(id).await?, "pelanggan tidak ditemukan")?;
    let isian = isian_pelanggan(&body)?;
    if let Some(desa_id) = isian.desa_id {
        scope.wajib_desa(desa_id)?;
    }
    periksa_sr_scope(&state, &scope, isian.sr_feature_id).await?;
    let hasil = state.store.ubah_pelanggan(id, &isian, &user.username).await?;
    if let PelangganTulis::Berhasil(_) = &hasil {
        tracing::info!(user = %user.username, pelanggan = id, "pelanggan diubah");
    }
    respons_pelanggan(hasil, StatusCode::OK)
}

async fn riwayat_pelanggan(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<PelangganBaca>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, ApiError> {
    scope.wajib_objek_network(state.store.jaringan_pelanggan(id).await?, "pelanggan tidak ditemukan")?;
    let riwayat = state
        .store
        .riwayat_pelanggan(id)
        .await?
        .ok_or_else(pelanggan_tidak_ditemukan)?;
    Ok(Json(json!({ "data": riwayat })))
}

/// Dusun satu desa. Kepala desa dan peran lain yang punya `BacaCakupan` ikut melihat daftarnya.
async fn daftar_dusun(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<CakupanBaca>,
    Path(desa_id): Path<i64>,
) -> Result<Json<Value>, ApiError> {
    scope.wajib_desa(desa_id)?;
    if !state.store.desa_aktif(desa_id).await? {
        return Err(desa_tidak_ditemukan());
    }
    let rows = state.store.list_dusun(desa_id).await?;
    Ok(Json(json!({ "data": rows })))
}

fn respons_dusun(h: DusunTulis, sukses: StatusCode) -> Result<Response, ApiError> {
    match h {
        DusunTulis::Berhasil(row) => Ok((sukses, Json(json!({ "data": row }))).into_response()),
        DusunTulis::TidakAda => Err(ApiError(StatusCode::NOT_FOUND, "dusun tidak ditemukan".into())),
        DusunTulis::DesaTidakAda => Err(desa_tidak_ditemukan()),
        DusunTulis::NamaDipakai => Err(ApiError(
            StatusCode::CONFLICT,
            "nama dusun sudah ada di desa ini".into(),
        )),
    }
}

fn isian_dusun(body: &[u8]) -> Result<pipa_core::DusunIsian, ApiError> {
    let m: DusunMasukan = parse_body(body)?;
    validasi_dusun(&m).map_err(|m| bad_request(&m))
}

async fn tambah_dusun(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<DataKelola>,
    Path(desa_id): Path<i64>,
    body: Bytes,
) -> Result<Response, ApiError> {
    scope.wajib_desa(desa_id)?;
    let isian = isian_dusun(&body)?;
    let hasil = state.store.tambah_dusun(desa_id, &isian, &user.username).await?;
    respons_dusun(hasil, StatusCode::CREATED)
}

async fn ubah_dusun(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<DataKelola>,
    Path(id): Path<i64>,
    body: Bytes,
) -> Result<Response, ApiError> {
    // Dusun desa lain menjawab 404, sama seperti dusun tidak ada.
    match state.store.desa_dusun(id).await? {
        Some(desa_id) if scope.boleh_desa(desa_id) => {}
        _ => return Err(ApiError(StatusCode::NOT_FOUND, "dusun tidak ditemukan".into())),
    }
    let isian = isian_dusun(&body)?;
    let hasil = state.store.ubah_dusun(id, &isian, &user.username).await?;
    respons_dusun(hasil, StatusCode::OK)
}

#[derive(Deserialize)]
struct SetDusunBody {
    /// None melepas SR dari dusun.
    dusun_id: Option<i64>,
}

async fn set_dusun_sr(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<PelangganKelola>,
    Path(feature_id): Path<i64>,
    body: Bytes,
) -> Result<Json<Value>, ApiError> {
    scope.wajib_objek_network(
        state.store.jaringan_fitur(feature_id).await?,
        "titik SR tidak ditemukan",
    )?;
    let b: SetDusunBody = parse_body(&body)?;
    match state.store.set_dusun_sr(feature_id, b.dusun_id).await? {
        SetDusunHasil::Berhasil => Ok(Json(
            json!({ "ok": true, "feature_id": feature_id, "dusun_id": b.dusun_id }),
        )),
        SetDusunHasil::SrTidakAda => Err(ApiError(StatusCode::NOT_FOUND, "titik SR tidak ditemukan".into())),
        SetDusunHasil::DusunBedaDesa => Err(ApiError(
            StatusCode::UNPROCESSABLE_ENTITY,
            "dusun tidak ditemukan atau bukan dusun dari desa tempat SR berada".into(),
        )),
    }
}

/// Bentuk satu baris cakupan untuk API: angka mentah plus hasil hitung.
fn baris_cakupan(d: &DusunCakupan) -> Value {
    let c = hitung_cakupan(d.jumlah_sr, d.sr_terlayani, d.jumlah_rumah, d.jumlah_jiwa);
    json!({
        "dusun_id": d.dusun_id,
        "nama": d.nama,
        "jumlah_rumah": d.jumlah_rumah,
        "jumlah_jiwa": d.jumlah_jiwa,
        "cakupan": cakupan_json(&c),
    })
}

/// Ringkasan cakupan satu desa: per dusun, SR tanpa dusun, dan total desa.
/// Hanya angka agregat. Nama dan nomor meter pelanggan tidak ikut.
async fn cakupan_desa(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<CakupanBaca>,
    Path(desa_id): Path<i64>,
) -> Result<Json<Value>, ApiError> {
    scope.wajib_desa(desa_id)?;
    if !state.store.desa_aktif(desa_id).await? {
        return Err(desa_tidak_ditemukan());
    }
    let CakupanDesa { per_dusun, tanpa_dusun } = state.store.cakupan_desa(desa_id).await?;
    let semua: Vec<&DusunCakupan> = per_dusun.iter().chain(std::iter::once(&tanpa_dusun)).collect();
    let total = DusunCakupan {
        dusun_id: None,
        nama: "Total desa".into(),
        jumlah_rumah: per_dusun.iter().map(|d| d.jumlah_rumah).sum(),
        jumlah_jiwa: per_dusun.iter().map(|d| d.jumlah_jiwa).sum(),
        jumlah_sr: semua.iter().map(|d| d.jumlah_sr).sum(),
        sr_terlayani: semua.iter().map(|d| d.sr_terlayani).sum(),
    };
    Ok(Json(json!({
        "data": {
            "desa_id": desa_id,
            "per_dusun": per_dusun.iter().map(baris_cakupan).collect::<Vec<Value>>(),
            "tanpa_dusun": baris_cakupan(&tanpa_dusun),
            "total": baris_cakupan(&total),
        }
    })))
}

/// Riwayat koreksi Pokmas satu desa. Berisi nama pengurus, jadi hanya untuk operator dan admin.
async fn riwayat_pokmas(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<NamaPokmasBaca>,
    Path(desa_id): Path<i64>,
) -> Result<Json<Value>, ApiError> {
    scope.wajib_desa(desa_id)?;
    let riwayat = state
        .store
        .riwayat_pokmas(desa_id)
        .await?
        .ok_or_else(desa_tidak_ditemukan)?;
    Ok(Json(json!({ "data": riwayat })))
}

/* ---------- Pelanggan terhubung peta ---------- */

/// Pelanggan yang terhubung ke satu titik SR, untuk panel detail SR di peta.
/// SR unit lain menjawab 404, sama seperti objek unit lain.
async fn pelanggan_dari_sr(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<PelangganBaca>,
    Path(sr_id): Path<i64>,
) -> Result<Json<Value>, ApiError> {
    scope.wajib_objek_network(state.store.jaringan_fitur(sr_id).await?, "titik SR tidak ditemukan")?;
    let (sr, pelanggan) = state
        .store
        .pelanggan_dari_sr(sr_id)
        .await?
        .ok_or_else(|| ApiError(StatusCode::NOT_FOUND, "titik SR tidak ditemukan".into()))?;
    Ok(Json(json!({ "data": { "sr": sr, "pelanggan": pelanggan } })))
}

#[derive(Deserialize)]
struct DenganSrBody {
    network_id: i64,
    lat: f64,
    lng: f64,
    #[serde(flatten)]
    pelanggan: PelangganBaruMasukan,
}

/// Tambah pelanggan sekaligus titik SR barunya dalam satu transaksi
/// (mode tambah SR di peta). Unit eksplisit bukan unit tugas kpspam: 403.
/// Titik di luar batas desa unit: 422, dan tidak ada yang tersimpan.
async fn tambah_pelanggan_dengan_sr(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<PelangganKelola>,
    body: Bytes,
) -> Result<Response, ApiError> {
    let b: DenganSrBody = parse_body(&body)?;
    scope.wajib_network(b.network_id)?;
    if !(-90.0..=90.0).contains(&b.lat) || !(-180.0..=180.0).contains(&b.lng) || (b.lat == 0.0 && b.lng == 0.0) {
        return Err(bad_request("koordinat titik SR tidak valid"));
    }
    let isian = validasi_pelanggan_baru(&b.pelanggan).map_err(|m| bad_request(&m))?;
    if let Some(desa_id) = isian.desa_id {
        scope.wajib_desa(desa_id)?;
    }
    match state
        .store
        .tambah_pelanggan_dengan_sr(b.network_id, b.lat, b.lng, isian, &user.username)
        .await?
    {
        DenganSrHasil::Berhasil(row) => {
            tracing::info!(user = %user.username, pelanggan = row.id, sr = row.sr_feature_id, "pelanggan dan titik SR ditambah");
            Ok((StatusCode::CREATED, Json(json!({ "data": row }))).into_response())
        }
        DenganSrHasil::UnitTidakAda => Err(ApiError(StatusCode::NOT_FOUND, "unit SPAM tidak ditemukan".into())),
        DenganSrHasil::Ditolak(pesan) => Err(ApiError(StatusCode::UNPROCESSABLE_ENTITY, pesan)),
        DenganSrHasil::NomorMeterDipakai => Err(ApiError(
            StatusCode::CONFLICT,
            "nomor meter sudah dipakai pelanggan lain".into(),
        )),
    }
}

/* ---------- Impor dan ekspor CSV pelanggan per unit ---------- */

#[derive(Deserialize)]
struct UnitParams {
    network_id: Option<i64>,
}

/// Hasil persiapan impor: baris tervalidasi bentuk + pemeriksaan database.
struct SiapanImpor {
    unit: UnitPelanggan,
    delimiter: char,
    hasil: Vec<HasilBarisImpor>,
    /// Kode aset SR yang benar-benar ada di unit tujuan.
    kode_di_unit: HashSet<String>,
}

fn baca_berkas_csv(body: &[u8]) -> Result<String, ApiError> {
    if body.is_empty() {
        return Err(bad_request("berkas CSV kosong"));
    }
    if body.len() > MAKS_UKURAN_IMPOR_PELANGGAN {
        return Err(ApiError(
            StatusCode::PAYLOAD_TOO_LARGE,
            format!(
                "berkas melebihi batas {} MiB per impor",
                MAKS_UKURAN_IMPOR_PELANGGAN / (1024 * 1024)
            ),
        ));
    }
    String::from_utf8(body.to_vec()).map_err(|_| bad_request("berkas harus teks CSV berenkode UTF-8"))
}

/// Validasi berkas impor untuk satu unit: bentuk CSV dan isian per baris
/// (pipa-core), lalu pemeriksaan database — nomor meter existing, kode SR
/// ada di unit ini, dan koordinat titik baru dalam batas desa unit.
/// Dipakai pratinjau dan commit supaya keduanya menilai dengan aturan sama;
/// commit tetap memeriksa ulang di dalam transaksi per baris.
async fn siapkan_impor(
    state: &AppState,
    scope: &Scope,
    network_id: Option<i64>,
    body: &[u8],
) -> Result<SiapanImpor, ApiError> {
    let network_id = pilih_unit(scope, network_id)?;
    let unit = state
        .store
        .unit_pelanggan(network_id)
        .await?
        .ok_or_else(|| ApiError(StatusCode::NOT_FOUND, "unit SPAM tidak ditemukan".into()))?;
    let teks = baca_berkas_csv(body)?;
    let berkas = parse_csv_pelanggan(&teks).map_err(|m| bad_request(&m))?;
    let mut hasil = validasi_baris_impor(&berkas);

    // Nomor meter yang sudah dipakai pelanggan existing (indeks unik global).
    let meter: Vec<String> = hasil.iter().filter_map(|h| h.nomor_meter.clone()).collect();
    let terpakai = state.store.meter_terpakai(&meter).await?;
    for h in &mut hasil {
        if let Some(m) = &h.nomor_meter {
            if terpakai.contains(m) {
                h.alasan
                    .push(format!("nomor meter {m} sudah dipakai pelanggan existing"));
                h.valid = None;
            }
        }
    }

    // Kode SR existing harus ada di unit tujuan.
    let kode: Vec<String> = hasil
        .iter()
        .filter_map(|h| h.valid.as_ref())
        .filter_map(|v| match &v.sumber_sr {
            SumberSrImpor::KodeAset(k) => Some(k.clone()),
            SumberSrImpor::KodeAtauKoordinat { kode, .. } => Some(kode.clone()),
            SumberSrImpor::Koordinat { .. } => None,
        })
        .collect();
    let kode_di_unit: HashSet<String> = state
        .store
        .sr_kode_di_unit(network_id, &kode)
        .await?
        .into_keys()
        .collect();
    for h in &mut hasil {
        let Some(v) = &h.valid else { continue };
        if let SumberSrImpor::KodeAset(k) = &v.sumber_sr {
            if !kode_di_unit.contains(k) {
                h.alasan
                    .push(format!("kode_aset_sr {k} tidak ditemukan sebagai titik SR unit ini"));
                h.valid = None;
            }
        }
    }

    // Koordinat titik SR baru harus dalam batas desa unit. Baris
    // kode-atau-koordinat yang kodenya ada di unit tidak membuat titik baru,
    // jadi koordinatnya tidak diperiksa.
    let mut titik: Vec<(usize, f64, f64)> = Vec::new();
    for (i, h) in hasil.iter().enumerate() {
        let Some(v) = &h.valid else { continue };
        match &v.sumber_sr {
            SumberSrImpor::Koordinat { lat, lng } => titik.push((i, *lat, *lng)),
            SumberSrImpor::KodeAtauKoordinat { kode, lat, lng } if !kode_di_unit.contains(kode) => {
                titik.push((i, *lat, *lng))
            }
            _ => {}
        }
    }
    let koordinat: Vec<(f64, f64)> = titik.iter().map(|&(_, lat, lng)| (lat, lng)).collect();
    let (dalam, alasan_batas) = state.store.koordinat_dalam_batas(network_id, &koordinat).await?;
    for (j, &(i, _, _)) in titik.iter().enumerate() {
        if !dalam.get(j).copied().unwrap_or(false) {
            hasil[i].alasan.push(
                alasan_batas
                    .clone()
                    .unwrap_or_else(|| "koordinat berada di luar batas desa unit".into()),
            );
            hasil[i].valid = None;
        }
    }

    Ok(SiapanImpor {
        unit,
        delimiter: berkas.delimiter,
        hasil,
        kode_di_unit,
    })
}

/// Catatan sumber SR satu baris valid, untuk ditampilkan di pratinjau.
fn catatan_baris(h: &HasilBarisImpor, kode_di_unit: &HashSet<String>) -> Vec<String> {
    let Some(v) = &h.valid else { return Vec::new() };
    match &v.sumber_sr {
        SumberSrImpor::Koordinat { .. } => vec!["titik SR baru dibuat dari koordinat".into()],
        SumberSrImpor::KodeAset(k) => vec![format!("memakai titik SR existing {k}")],
        SumberSrImpor::KodeAtauKoordinat { kode, .. } => {
            if kode_di_unit.contains(kode) {
                vec![format!("memakai titik SR existing {kode}")]
            } else {
                vec![format!(
                    "kode {kode} tidak ada di unit ini, titik SR baru dibuat dari koordinat"
                )]
            }
        }
    }
}

fn ringkasan_pratinjau(hasil: &[HasilBarisImpor]) -> Value {
    let valid = hasil.iter().filter(|h| h.valid.is_some()).count();
    let duplikat = hasil
        .iter()
        .filter(|h| {
            h.alasan
                .iter()
                .any(|a| a.contains("duplikat") || a.contains("sudah dipakai"))
        })
        .count();
    json!({
        "total": hasil.len(),
        "valid": valid,
        "invalid": hasil.len() - valid,
        "duplikat_meter": duplikat,
    })
}

/// Pratinjau impor: validasi semua baris tanpa menyimpan apa pun.
async fn pratinjau_impor_pelanggan(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<PelangganKelola>,
    Query(p): Query<UnitParams>,
    body: Bytes,
) -> Result<Json<Value>, ApiError> {
    let siapan = siapkan_impor(&state, &scope, p.network_id, &body).await?;
    let baris: Vec<Value> = siapan
        .hasil
        .iter()
        .map(|h| {
            json!({
                "nomor_baris": h.nomor_baris,
                "nama": h.nama,
                "nomor_meter": h.nomor_meter,
                "valid": h.valid.is_some(),
                "alasan": h.alasan,
                "catatan": catatan_baris(h, &siapan.kode_di_unit),
            })
        })
        .collect();
    Ok(Json(json!({
        "data": {
            "unit": siapan.unit,
            "delimiter": siapan.delimiter.to_string(),
            "ringkasan": ringkasan_pratinjau(&siapan.hasil),
            "baris": baris,
        }
    })))
}

/// Commit impor: hanya baris valid yang disimpan, satu transaksi per baris.
/// Baris invalid dan baris yang gagal saat commit dilaporkan, tidak dibuang
/// diam-diam.
async fn commit_impor_pelanggan(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<PelangganKelola>,
    Query(p): Query<UnitParams>,
    body: Bytes,
) -> Result<Json<Value>, ApiError> {
    let siapan = siapkan_impor(&state, &scope, p.network_id, &body).await?;
    let siap: Vec<BarisCommitImpor> = siapan
        .hasil
        .iter()
        .filter_map(|h| h.valid.as_ref())
        .map(|v| BarisCommitImpor {
            nomor_baris: v.nomor_baris,
            isian: v.isian.clone(),
            sumber_sr: v.sumber_sr.clone(),
        })
        .collect();
    let hasil_commit = state
        .store
        .commit_impor_pelanggan(siapan.unit.network_id, &siap, &user.username)
        .await?;
    let per_baris: std::collections::HashMap<usize, &pipa_store::HasilCommitBaris> =
        hasil_commit.iter().map(|h| (h.nomor_baris, h)).collect();
    let mut berhasil = 0usize;
    let baris: Vec<Value> = siapan
        .hasil
        .iter()
        .map(|h| {
            if h.valid.is_none() {
                return json!({
                    "nomor_baris": h.nomor_baris,
                    "nama": h.nama,
                    "nomor_meter": h.nomor_meter,
                    "berhasil": false,
                    "pelanggan_id": Value::Null,
                    "kode_aset_sr": Value::Null,
                    "alasan": h.alasan,
                });
            }
            let c = per_baris[&h.nomor_baris];
            let ok = c.galat.is_none();
            if ok {
                berhasil += 1;
            }
            json!({
                "nomor_baris": h.nomor_baris,
                "nama": h.nama,
                "nomor_meter": h.nomor_meter,
                "berhasil": ok,
                "pelanggan_id": c.pelanggan_id,
                "kode_aset_sr": c.kode_aset_sr,
                "alasan": c.galat.as_ref().map(|g| vec![g.clone()]).unwrap_or_default(),
            })
        })
        .collect();
    tracing::info!(
        user = %user.username,
        unit = siapan.unit.network_id,
        berhasil,
        total = siapan.hasil.len(),
        "impor pelanggan CSV selesai"
    );
    Ok(Json(json!({
        "data": {
            "unit": siapan.unit,
            "ringkasan": {
                "total": siapan.hasil.len(),
                "berhasil": berhasil,
                "gagal": siapan.hasil.len() - berhasil,
            },
            "baris": baris,
        }
    })))
}

fn respons_csv(nama_berkas: &str, isi: String) -> Response {
    (
        [
            (header::CONTENT_TYPE, "text/csv; charset=utf-8".to_string()),
            (
                header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"{nama_berkas}\""),
            ),
        ],
        isi,
    )
        .into_response()
}

/// Templat CSV impor pelanggan (header + baris contoh yang sengaja ditolak
/// pratinjau bila lupa dihapus).
async fn templat_impor_pelanggan(_: Diizinkan<PelangganKelola>) -> Response {
    respons_csv("templat-impor-pelanggan.csv", templat_csv_pelanggan())
}

/// Nama berkas ekspor: unit dan tanggal (WIB), hanya karakter aman nama berkas.
fn nama_berkas_ekspor(nama_unit: &str, tanggal: &str) -> String {
    let mut slug = String::new();
    let mut terakhir_strip = true;
    for c in nama_unit.chars() {
        if c.is_ascii_alphanumeric() {
            slug.push(c.to_ascii_lowercase());
            terakhir_strip = false;
        } else if !terakhir_strip {
            slug.push('-');
            terakhir_strip = true;
        }
    }
    let slug = slug.trim_matches('-');
    let slug = if slug.is_empty() { "unit" } else { slug };
    format!("pelanggan-{slug}-{tanggal}.csv")
}

/// Ekspor CSV pelanggan satu unit. Izin baca pelanggan: bendahara boleh,
/// viewer dan kepala desa tidak. Unit eksplisit bukan unit tugas kpspam: 403.
async fn ekspor_pelanggan(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<PelangganBaca>,
    Query(p): Query<UnitParams>,
) -> Result<Response, ApiError> {
    let network_id = pilih_unit(&scope, p.network_id)?;
    let unit = state
        .store
        .unit_pelanggan(network_id)
        .await?
        .ok_or_else(|| ApiError(StatusCode::NOT_FOUND, "unit SPAM tidak ditemukan".into()))?;
    let rows = state.store.ekspor_pelanggan_unit(network_id).await?;
    let baris: Vec<Vec<String>> = rows
        .iter()
        .map(|r| {
            vec![
                r.nama.clone(),
                r.alamat.clone().unwrap_or_default(),
                r.dusun.clone().unwrap_or_default(),
                r.rt.clone().unwrap_or_default(),
                r.rw.clone().unwrap_or_default(),
                r.no_hp.clone().unwrap_or_default(),
                r.nomor_meter.clone().unwrap_or_default(),
                r.golongan_tarif.clone(),
                r.status.clone(),
                r.kode_aset_sr.clone(),
                format!("{:.6}", r.lat),
                format!("{:.6}", r.lng),
            ]
        })
        .collect();
    let detik = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let tanggal = Tanggal::dari_unix(detik, 420).format();
    Ok(respons_csv(
        &nama_berkas_ekspor(&unit.nama, &tanggal),
        buat_csv_pelanggan(&baris),
    ))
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
    fn nama_berkas_ekspor_memuat_unit_dan_tanggal() {
        assert_eq!(
            nama_berkas_ekspor("SPAM Desa Sukamaju (Unit 1)", "2026-12-20"),
            "pelanggan-spam-desa-sukamaju-unit-1-2026-12-20.csv"
        );
        assert_eq!(nama_berkas_ekspor("!!!", "2026-12-20"), "pelanggan-unit-2026-12-20.csv");
    }

    #[test]
    fn berkas_impor_kosong_dan_bukan_utf8_ditolak() {
        assert!(baca_berkas_csv(b"").is_err());
        assert!(baca_berkas_csv(&[0xff, 0xfe, 0x00]).is_err());
        assert!(baca_berkas_csv("nama;golongan_tarif\n".as_bytes()).is_ok());
    }

    #[test]
    fn izin_impor_dan_ekspor_mengikuti_matriks_pelanggan() {
        // Impor dan pelanggan-dengan-SR memakai KelolaPelanggan; ekspor dan
        // pelanggan-dari-SR memakai BacaDataPelanggan (bendahara boleh ekspor,
        // viewer/kepala desa tidak).
        for role in [Role::Editor, Role::Kpspam, Role::Admin] {
            assert!(role.punya(Izin::KelolaPelanggan), "{role:?}");
            assert!(role.punya(Izin::BacaDataPelanggan), "{role:?}");
        }
        assert!(Role::Bendahara.punya(Izin::BacaDataPelanggan));
        assert!(!Role::Bendahara.punya(Izin::KelolaPelanggan));
        for role in [Role::Viewer, Role::KepalaDesa] {
            assert!(!role.punya(Izin::BacaDataPelanggan), "{role:?}");
            assert!(!role.punya(Izin::KelolaPelanggan), "{role:?}");
        }
    }

    #[test]
    fn unit_impor_ekspor_kpspam_hanya_unit_tugas() {
        let scope = Scope::kpspam(pengguna(Role::Kpspam), vec![(3, Some(10))]);
        assert_eq!(pilih_unit(&scope, Some(3)).unwrap(), 3);
        assert_eq!(pilih_unit(&scope, Some(4)).unwrap_err().0, StatusCode::FORBIDDEN);
        assert_eq!(pilih_unit(&scope, None).unwrap(), 3);
        let bendahara = Scope::global(pengguna(Role::Bendahara));
        assert_eq!(pilih_unit(&bendahara, None).unwrap_err().0, StatusCode::BAD_REQUEST);
        assert_eq!(pilih_unit(&bendahara, Some(9)).unwrap(), 9);
    }
}
