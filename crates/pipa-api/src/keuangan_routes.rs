//! Endpoint keuangan KPSPAM per unit SPAM (tab Keuangan di `/kpspam`):
//! tarif berversi, baca meter, tagihan, pembayaran + kwitansi, buku kas,
//! tunggakan, dan laporan bulanan.
//!
//! Izin (matriks di pipa-core): membaca untuk kpspam (unit tugas), admin,
//! editor, dan bendahara; mengubah hanya kpspam (unit tugas) dan admin.
//! Editor dan bendahara baca-saja untuk keuangan walaupun editor mengelola
//! data lain. Viewer dan kepala desa tidak punya akses. Unit eksplisit di
//! luar tugas kpspam: 403; objek per id milik unit lain: 404.

use axum::{
    extract::{Path, Query, State},
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use pipa_core::keuangan::{buat_csv, validasi_periode, Tarif, KOLOM_CSV_BACAAN};
use pipa_core::tanggal::Tanggal;
use serde::Deserialize;
use serde_json::{json, Value};

use crate::kpspam_routes::pilih_unit;
use crate::otorisasi::{Diizinkan, KeuanganBaca, KeuanganKelola, Scope};
use crate::{bad_request, ApiError, AppState};

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/v1/kpspam/keuangan/ringkasan", get(ringkasan))
        .route(
            "/api/v1/kpspam/keuangan/tarif",
            get(daftar_tarif).post(tambah_tarif),
        )
        .route(
            "/api/v1/kpspam/keuangan/bacaan",
            get(daftar_bacaan).post(simpan_bacaan),
        )
        .route(
            "/api/v1/kpspam/keuangan/bacaan/massal",
            post(simpan_bacaan_massal),
        )
        .route("/api/v1/kpspam/keuangan/bacaan/ekspor", get(ekspor_bacaan))
        .route(
            "/api/v1/kpspam/keuangan/bacaan/impor/pratinjau",
            post(pratinjau_impor_bacaan),
        )
        .route("/api/v1/kpspam/keuangan/bacaan/impor", post(impor_bacaan))
        .route("/api/v1/kpspam/keuangan/tagihan", get(daftar_tagihan))
        .route(
            "/api/v1/kpspam/keuangan/tagihan/pratinjau",
            post(pratinjau_tagihan),
        )
        .route(
            "/api/v1/kpspam/keuangan/tagihan/terbit",
            post(terbit_tagihan),
        )
        .route("/api/v1/kpspam/keuangan/tagihan/{id}", get(detail_tagihan))
        .route(
            "/api/v1/kpspam/keuangan/tagihan/{id}/batal",
            post(batal_tagihan),
        )
        .route(
            "/api/v1/kpspam/keuangan/pelanggan",
            get(daftar_pelanggan_keuangan),
        )
        .route(
            "/api/v1/kpspam/keuangan/pembayaran",
            get(daftar_pembayaran).post(tambah_pembayaran),
        )
        .route(
            "/api/v1/kpspam/keuangan/pembayaran/{id}",
            get(detail_pembayaran),
        )
        .route(
            "/api/v1/kpspam/keuangan/pembayaran/{id}/void",
            post(void_pembayaran),
        )
        .route(
            "/api/v1/kpspam/keuangan/kas",
            get(daftar_kas).post(tambah_kas),
        )
        .route("/api/v1/kpspam/keuangan/kas/{id}/void", post(void_kas))
        .route("/api/v1/kpspam/keuangan/tunggakan", get(daftar_tunggakan))
        .route(
            "/api/v1/kpspam/keuangan/tunggakan/ekspor",
            get(ekspor_tunggakan),
        )
        .route("/api/v1/kpspam/keuangan/laporan", get(laporan))
        .route(
            "/api/v1/kpspam/keuangan/laporan/ekspor",
            get(ekspor_laporan),
        )
}

/// Periode berjalan menurut WIB, untuk bawaan bila periode tidak disebut.
fn periode_berjalan() -> String {
    let detik = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    Tanggal::dari_unix(detik, 420).format()[0..7].to_string()
}

fn periode_dari(p: Option<String>) -> Result<String, ApiError> {
    match p.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        None => Ok(periode_berjalan()),
        Some(s) => validasi_periode(s).map_err(|m| bad_request(&m)),
    }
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
    let network_id = state.store.keuangan_objek_network(jenis, id).await?;
    scope.wajib_objek_network(network_id, pesan)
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

#[derive(Deserialize)]
struct UnitPeriodeParams {
    network_id: Option<i64>,
    periode: Option<String>,
}

async fn ringkasan(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<KeuanganBaca>,
    Query(p): Query<UnitPeriodeParams>,
) -> Result<Json<Value>, ApiError> {
    let network_id = unit_ada(&state, &scope, p.network_id).await?;
    let periode = periode_dari(p.periode)?;
    let data = state.store.keuangan_ringkasan(network_id, &periode).await?;
    Ok(Json(
        json!({ "data": data, "meta": { "network_id": network_id, "periode": periode } }),
    ))
}

async fn daftar_tarif(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<KeuanganBaca>,
    Query(p): Query<UnitPeriodeParams>,
) -> Result<Json<Value>, ApiError> {
    let network_id = unit_ada(&state, &scope, p.network_id).await?;
    let periode = periode_dari(p.periode)?;
    let (riwayat, berlaku) = state.store.keuangan_tarif(network_id, &periode).await?;
    Ok(Json(json!({
        "data": { "berlaku": berlaku, "riwayat": riwayat, "golongan": pipa_store::golongan_semua() },
        "meta": { "network_id": network_id, "periode": periode },
    })))
}

#[derive(Deserialize)]
struct TarifBody {
    network_id: Option<i64>,
    #[serde(flatten)]
    tarif: Tarif,
}

async fn tambah_tarif(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<KeuanganKelola>,
    Json(body): Json<TarifBody>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    let network_id = unit_ada(&state, &scope, body.network_id).await?;
    let tarif = state
        .store
        .keuangan_tarif_tambah(network_id, &body.tarif, &user.username)
        .await?;
    Ok((StatusCode::CREATED, Json(json!({ "data": tarif }))))
}

async fn daftar_bacaan(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<KeuanganBaca>,
    Query(p): Query<UnitPeriodeParams>,
) -> Result<Json<Value>, ApiError> {
    let network_id = unit_ada(&state, &scope, p.network_id).await?;
    let periode = periode_dari(p.periode)?;
    let data = state
        .store
        .keuangan_bacaan_daftar(network_id, &periode)
        .await?;
    Ok(Json(
        json!({ "data": data, "meta": { "network_id": network_id, "periode": periode } }),
    ))
}

#[derive(Deserialize)]
struct BacaanBody {
    network_id: Option<i64>,
    pelanggan_id: i64,
    periode: String,
    stand_awal: Option<i64>,
    stand_akhir: i64,
    catatan: Option<String>,
    petugas: Option<String>,
    koreksi_alasan: Option<String>,
}

async fn simpan_bacaan(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<KeuanganKelola>,
    Json(body): Json<BacaanBody>,
) -> Result<Json<Value>, ApiError> {
    let network_id = unit_ada(&state, &scope, body.network_id).await?;
    let data = state
        .store
        .keuangan_bacaan_simpan(
            network_id,
            body.pelanggan_id,
            &body.periode,
            body.stand_awal,
            body.stand_akhir,
            body.catatan.as_deref(),
            body.petugas.as_deref(),
            body.koreksi_alasan.as_deref(),
            &user.username,
        )
        .await?;
    Ok(Json(json!({ "data": data })))
}

#[derive(Deserialize)]
struct BacaanMassalBody {
    network_id: Option<i64>,
    periode: String,
    baris: Vec<BacaanMassalBaris>,
}

#[derive(Deserialize)]
struct BacaanMassalBaris {
    pelanggan_id: i64,
    stand_awal: Option<i64>,
    stand_akhir: i64,
    catatan: Option<String>,
    koreksi_alasan: Option<String>,
}

/// Simpan banyak bacaan sekaligus; hasil per baris dilaporkan, baris gagal
/// tidak membatalkan baris lain.
async fn simpan_bacaan_massal(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<KeuanganKelola>,
    Json(body): Json<BacaanMassalBody>,
) -> Result<Json<Value>, ApiError> {
    let network_id = unit_ada(&state, &scope, body.network_id).await?;
    let periode = periode_dari(Some(body.periode.clone()))?;
    if body.baris.len() > 1000 {
        return Err(bad_request("paling banyak 1000 bacaan per simpan massal"));
    }
    let mut hasil = Vec::new();
    let mut tersimpan = 0i64;
    for baris in &body.baris {
        match state
            .store
            .keuangan_bacaan_simpan(
                network_id,
                baris.pelanggan_id,
                &periode,
                baris.stand_awal,
                baris.stand_akhir,
                baris.catatan.as_deref(),
                None,
                baris.koreksi_alasan.as_deref(),
                &user.username,
            )
            .await
        {
            Ok(_) => {
                tersimpan += 1;
                hasil.push(
                    json!({ "pelanggan_id": baris.pelanggan_id, "valid": true, "alasan": [] }),
                );
            }
            Err(e) => {
                hasil.push(json!({
                    "pelanggan_id": baris.pelanggan_id,
                    "valid": false,
                    "alasan": [e.to_string()],
                }));
            }
        }
    }
    Ok(Json(
        json!({ "data": hasil, "meta": { "tersimpan": tersimpan, "periode": periode } }),
    ))
}

async fn ekspor_bacaan(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<KeuanganBaca>,
    Query(p): Query<UnitPeriodeParams>,
) -> Result<Response, ApiError> {
    let network_id = unit_ada(&state, &scope, p.network_id).await?;
    let periode = periode_dari(p.periode)?;
    let daftar = state
        .store
        .keuangan_bacaan_daftar(network_id, &periode)
        .await?;
    let baris: Vec<Vec<String>> = daftar
        .iter()
        .map(|b| {
            vec![
                b.nomor_meter.clone().unwrap_or_default(),
                b.nama.clone(),
                b.stand_awal.to_string(),
                b.stand_akhir.map(|v| v.to_string()).unwrap_or_default(),
                b.pemakaian_m3.map(|v| v.to_string()).unwrap_or_default(),
                b.status.clone(),
                b.catatan.clone().unwrap_or_default(),
            ]
        })
        .collect();
    Ok(respons_csv(
        &format!("bacaan-meter-unit-{network_id}-{periode}.csv"),
        buat_csv(&KOLOM_CSV_BACAAN, &baris),
    ))
}

#[derive(Deserialize)]
struct ImporBacaanBody {
    network_id: Option<i64>,
    periode: String,
    csv: String,
}

async fn pratinjau_impor_bacaan(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<KeuanganKelola>,
    Json(body): Json<ImporBacaanBody>,
) -> Result<Json<Value>, ApiError> {
    let network_id = unit_ada(&state, &scope, body.network_id).await?;
    let periode = periode_dari(Some(body.periode.clone()))?;
    let data = state
        .store
        .keuangan_bacaan_impor_pratinjau(network_id, &periode, &body.csv)
        .await?;
    let valid = data.iter().filter(|b| b.valid).count();
    Ok(Json(
        json!({ "data": data, "meta": { "valid": valid, "periode": periode } }),
    ))
}

async fn impor_bacaan(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<KeuanganKelola>,
    Json(body): Json<ImporBacaanBody>,
) -> Result<Json<Value>, ApiError> {
    let network_id = unit_ada(&state, &scope, body.network_id).await?;
    let periode = periode_dari(Some(body.periode.clone()))?;
    let (data, tersimpan) = state
        .store
        .keuangan_bacaan_impor(network_id, &periode, &body.csv, &user.username)
        .await?;
    Ok(Json(
        json!({ "data": data, "meta": { "tersimpan": tersimpan, "periode": periode } }),
    ))
}

async fn daftar_tagihan(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<KeuanganBaca>,
    Query(p): Query<UnitPeriodeParams>,
) -> Result<Json<Value>, ApiError> {
    let network_id = unit_ada(&state, &scope, p.network_id).await?;
    let periode = periode_dari(p.periode)?;
    state.store.keuangan_kenai_denda(network_id).await?;
    let data = state
        .store
        .keuangan_tagihan_daftar(network_id, Some(&periode))
        .await?;
    let total: i64 = data
        .iter()
        .filter(|t| t.status != "batal")
        .map(|t| t.total_rp)
        .sum();
    let sisa: i64 = data
        .iter()
        .filter(|t| t.status != "batal")
        .map(|t| t.sisa_rp)
        .sum();
    Ok(Json(json!({
        "data": data,
        "meta": { "network_id": network_id, "periode": periode, "total_rp": total, "sisa_rp": sisa },
    })))
}

#[derive(Deserialize)]
struct PeriodeBody {
    network_id: Option<i64>,
    periode: String,
}

async fn pratinjau_tagihan(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<KeuanganKelola>,
    Json(body): Json<PeriodeBody>,
) -> Result<Json<Value>, ApiError> {
    let network_id = unit_ada(&state, &scope, body.network_id).await?;
    let periode = periode_dari(Some(body.periode.clone()))?;
    let data = state
        .store
        .keuangan_tagihan_pratinjau(network_id, &periode)
        .await?;
    let siap = data.iter().filter(|b| b.status == "siap").count();
    let total: i64 = data.iter().filter_map(|b| b.total_rp).sum();
    Ok(Json(json!({
        "data": data,
        "meta": { "periode": periode, "siap": siap, "dilewati": data.len() - siap, "total_rp": total },
    })))
}

async fn terbit_tagihan(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<KeuanganKelola>,
    Json(body): Json<PeriodeBody>,
) -> Result<Json<Value>, ApiError> {
    let network_id = unit_ada(&state, &scope, body.network_id).await?;
    let periode = periode_dari(Some(body.periode.clone()))?;
    let hasil = state
        .store
        .keuangan_tagihan_terbit(network_id, &periode, &user.username)
        .await?;
    Ok(Json(
        json!({ "data": hasil, "meta": { "periode": periode } }),
    ))
}

async fn detail_tagihan(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<KeuanganBaca>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, ApiError> {
    let network_id = wajib_objek(&state, &scope, "tagihan", id, "tagihan tidak ditemukan").await?;
    state.store.keuangan_kenai_denda(network_id).await?;
    let data = state
        .store
        .keuangan_tagihan_detail(id)
        .await?
        .ok_or_else(|| ApiError(StatusCode::NOT_FOUND, "tagihan tidak ditemukan".into()))?;
    Ok(Json(json!({ "data": data })))
}

#[derive(Deserialize)]
struct AlasanBody {
    alasan: String,
}

async fn batal_tagihan(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<KeuanganKelola>,
    Path(id): Path<i64>,
    Json(body): Json<AlasanBody>,
) -> Result<Json<Value>, ApiError> {
    wajib_objek(&state, &scope, "tagihan", id, "tagihan tidak ditemukan").await?;
    let data = state
        .store
        .keuangan_tagihan_batal(id, &body.alasan, &user.username)
        .await?;
    Ok(Json(json!({ "data": data })))
}

#[derive(Deserialize)]
struct UnitParams {
    network_id: Option<i64>,
}

async fn daftar_pelanggan_keuangan(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<KeuanganBaca>,
    Query(p): Query<UnitParams>,
) -> Result<Json<Value>, ApiError> {
    let network_id = unit_ada(&state, &scope, p.network_id).await?;
    state.store.keuangan_kenai_denda(network_id).await?;
    let data = state.store.keuangan_pelanggan(network_id).await?;
    Ok(Json(
        json!({ "data": data, "meta": { "network_id": network_id } }),
    ))
}

#[derive(Deserialize)]
struct PembayaranParams {
    network_id: Option<i64>,
    periode: Option<String>,
    pelanggan_id: Option<i64>,
}

async fn daftar_pembayaran(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<KeuanganBaca>,
    Query(p): Query<PembayaranParams>,
) -> Result<Json<Value>, ApiError> {
    let network_id = unit_ada(&state, &scope, p.network_id).await?;
    let data = state
        .store
        .keuangan_pembayaran_daftar(network_id, p.periode.as_deref(), p.pelanggan_id)
        .await?;
    Ok(Json(
        json!({ "data": data, "meta": { "network_id": network_id } }),
    ))
}

#[derive(Deserialize)]
struct PembayaranBody {
    network_id: Option<i64>,
    pelanggan_id: i64,
    tanggal: String,
    jumlah_rp: i64,
    metode: String,
    penerima: Option<String>,
}

async fn tambah_pembayaran(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<KeuanganKelola>,
    Json(body): Json<PembayaranBody>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    let network_id = unit_ada(&state, &scope, body.network_id).await?;
    let data = state
        .store
        .keuangan_pembayaran_tambah(
            network_id,
            body.pelanggan_id,
            &body.tanggal,
            body.jumlah_rp,
            &body.metode,
            body.penerima.as_deref(),
            &user.username,
        )
        .await?;
    Ok((StatusCode::CREATED, Json(json!({ "data": data }))))
}

async fn detail_pembayaran(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<KeuanganBaca>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, ApiError> {
    wajib_objek(
        &state,
        &scope,
        "pembayaran",
        id,
        "pembayaran tidak ditemukan",
    )
    .await?;
    let data = state
        .store
        .keuangan_pembayaran_detail(id)
        .await?
        .ok_or_else(|| ApiError(StatusCode::NOT_FOUND, "pembayaran tidak ditemukan".into()))?;
    Ok(Json(json!({ "data": data })))
}

async fn void_pembayaran(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<KeuanganKelola>,
    Path(id): Path<i64>,
    Json(body): Json<AlasanBody>,
) -> Result<Json<Value>, ApiError> {
    wajib_objek(
        &state,
        &scope,
        "pembayaran",
        id,
        "pembayaran tidak ditemukan",
    )
    .await?;
    let data = state
        .store
        .keuangan_pembayaran_void(id, &body.alasan, &user.username)
        .await?;
    Ok(Json(json!({ "data": data })))
}

#[derive(Deserialize)]
struct KasParams {
    network_id: Option<i64>,
    periode: Option<String>,
    kategori: Option<String>,
}

async fn daftar_kas(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<KeuanganBaca>,
    Query(p): Query<KasParams>,
) -> Result<Json<Value>, ApiError> {
    let network_id = unit_ada(&state, &scope, p.network_id).await?;
    let kategori = p
        .kategori
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let (data, saldo_rp) = state
        .store
        .keuangan_kas_daftar(network_id, p.periode.as_deref(), kategori)
        .await?;
    Ok(Json(
        json!({ "data": data, "meta": { "network_id": network_id, "saldo_rp": saldo_rp } }),
    ))
}

#[derive(Deserialize)]
struct KasBody {
    network_id: Option<i64>,
    tanggal: String,
    jenis: String,
    kategori: String,
    jumlah_rp: i64,
    keterangan: String,
}

async fn tambah_kas(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<KeuanganKelola>,
    Json(body): Json<KasBody>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    let network_id = unit_ada(&state, &scope, body.network_id).await?;
    let data = state
        .store
        .keuangan_kas_tambah(
            network_id,
            &body.tanggal,
            &body.jenis,
            &body.kategori,
            body.jumlah_rp,
            &body.keterangan,
            &user.username,
        )
        .await?;
    Ok((StatusCode::CREATED, Json(json!({ "data": data }))))
}

async fn void_kas(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<KeuanganKelola>,
    Path(id): Path<i64>,
    Json(body): Json<AlasanBody>,
) -> Result<Json<Value>, ApiError> {
    wajib_objek(&state, &scope, "kas", id, "baris kas tidak ditemukan").await?;
    let data = state
        .store
        .keuangan_kas_void(id, &body.alasan, &user.username)
        .await?;
    Ok(Json(json!({ "data": data })))
}

async fn daftar_tunggakan(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<KeuanganBaca>,
    Query(p): Query<UnitPeriodeParams>,
) -> Result<Json<Value>, ApiError> {
    let network_id = unit_ada(&state, &scope, p.network_id).await?;
    let periode = periode_dari(p.periode)?;
    let (tunggakan, per_dusun) = state.store.keuangan_tunggakan(network_id, &periode).await?;
    let total: i64 = tunggakan.iter().map(|t| t.jumlah_rp).sum();
    Ok(Json(json!({
        "data": { "tunggakan": tunggakan, "per_dusun": per_dusun },
        "meta": { "network_id": network_id, "periode": periode, "total_rp": total },
    })))
}

async fn ekspor_tunggakan(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<KeuanganBaca>,
    Query(p): Query<UnitPeriodeParams>,
) -> Result<Response, ApiError> {
    let network_id = unit_ada(&state, &scope, p.network_id).await?;
    let periode = periode_dari(p.periode)?;
    let (tunggakan, _) = state.store.keuangan_tunggakan(network_id, &periode).await?;
    let baris: Vec<Vec<String>> = tunggakan
        .iter()
        .map(|t| {
            vec![
                t.nama.clone(),
                t.dusun.clone().unwrap_or_default(),
                t.periode_tertertua.clone(),
                t.bulan_menunggak.to_string(),
                t.jumlah_rp.to_string(),
            ]
        })
        .collect();
    Ok(respons_csv(
        &format!("tunggakan-unit-{network_id}-{periode}.csv"),
        buat_csv(
            &[
                "nama",
                "dusun",
                "periode_tertertua",
                "bulan_menunggak",
                "jumlah_rp",
            ],
            &baris,
        ),
    ))
}

async fn laporan(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<KeuanganBaca>,
    Query(p): Query<UnitPeriodeParams>,
) -> Result<Json<Value>, ApiError> {
    let network_id = unit_ada(&state, &scope, p.network_id).await?;
    let periode = periode_dari(p.periode)?;
    let data = state
        .store
        .keuangan_laporan_daftar(network_id, &periode, 12)
        .await?;
    Ok(Json(
        json!({ "data": data, "meta": { "network_id": network_id, "periode": periode } }),
    ))
}

async fn ekspor_laporan(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<KeuanganBaca>,
    Query(p): Query<UnitPeriodeParams>,
) -> Result<Response, ApiError> {
    let network_id = unit_ada(&state, &scope, p.network_id).await?;
    let periode = periode_dari(p.periode)?;
    let daftar = state
        .store
        .keuangan_laporan_daftar(network_id, &periode, 12)
        .await?;
    let baris: Vec<Vec<String>> = daftar
        .iter()
        .map(|l| {
            vec![
                l.periode.clone(),
                l.diterbitkan_rp.to_string(),
                l.terbayar_rp.to_string(),
                l.pembayaran_diterima_rp.to_string(),
                l.kolektibilitas_persen_x10
                    .map(|v| format!("{},{}", v / 10, (v % 10).abs()))
                    .unwrap_or_default(),
                l.tunggakan_akhir_rp.to_string(),
                l.kas_masuk_rp.to_string(),
                l.kas_keluar_rp.to_string(),
                l.saldo_kas_akhir_rp.to_string(),
                l.total_pemakaian_m3.to_string(),
                l.pelanggan_tertagih.to_string(),
            ]
        })
        .collect();
    Ok(respons_csv(
        &format!("laporan-keuangan-unit-{network_id}-{periode}.csv"),
        buat_csv(
            &[
                "periode",
                "diterbitkan_rp",
                "terbayar_rp",
                "pembayaran_diterima_rp",
                "kolektibilitas_persen",
                "tunggakan_akhir_rp",
                "kas_masuk_rp",
                "kas_keluar_rp",
                "saldo_kas_akhir_rp",
                "total_pemakaian_m3",
                "pelanggan_tertagih",
            ],
            &baris,
        ),
    ))
}

#[cfg(test)]
mod tests {
    use pipa_core::{Izin, Role};

    #[test]
    fn izin_keuangan_editor_bendahara_baca_saja() {
        for role in [Role::Kpspam, Role::Admin] {
            assert!(role.punya(Izin::BacaKeuangan), "{role:?}");
            assert!(role.punya(Izin::KelolaKeuangan), "{role:?}");
        }
        for role in [Role::Editor, Role::Bendahara] {
            assert!(role.punya(Izin::BacaKeuangan), "{role:?}");
            assert!(!role.punya(Izin::KelolaKeuangan), "{role:?}");
        }
        for role in [Role::Viewer, Role::KepalaDesa] {
            assert!(!role.punya(Izin::BacaKeuangan), "{role:?}");
            assert!(!role.punya(Izin::KelolaKeuangan), "{role:?}");
        }
    }

    #[test]
    fn periode_berjalan_berbentuk_yyyy_mm() {
        let p = super::periode_berjalan();
        assert_eq!(p.len(), 7);
        assert!(pipa_core::keuangan::validasi_periode(&p).is_ok());
        assert_eq!(
            super::periode_dari(Some("2026-12".into())).unwrap(),
            "2026-12"
        );
        assert!(super::periode_dari(Some("2026-13".into())).is_err());
    }
}
