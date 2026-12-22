//! Endpoint neraca air, potensi SR, dan dasbor target internal
//! (halaman `/dasbor-target`, penyesuaian KAK tahap 4; acuan Komponen D
//! dan Bagian 6.1 Dasbor dan Laporan): rekap sistem/SR/jiwa/
//! keberfungsian/neraca dengan pemisahan wilayah sasaran 179 desa
//! Lampiran 1 KAK dari seluruh kabupaten, rekonsiliasi capaian
//! terhadap target terkonfigurasi (Jakstrada, SPM RPJMD, RISPAM),
//! rincian neraca per sistem, dan ekspor tabel csv/xlsx.
//!
//! Izin (matriks di pipa-core): membaca untuk editor, admin, bendahara
//! (baca-saja), dan kpspam (hanya rincian dan rekap unit tugasnya);
//! mengatur asumsi dan target hanya admin. Viewer dan kepala desa
//! tidak punya akses dasbor internal, sama seperti SIMAMAD; dasbor
//! publik agregat adalah tahap 6. Agregat resmi (`resmi=1`) hanya
//! memasukkan data terverifikasi tahap 2; tampilan internal
//! memasukkan semua sistem dengan jumlah belum terverifikasi tertulis
//! terpisah dan penanda per sistem. Tidak ada data pelanggan
//! perorangan di endpoint ini.

use axum::{
    extract::{Path, Query, State},
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post, put},
    Json, Router,
};
use pipa_core::neraca::{
    ekspor_csv, ekspor_xlsx, rekap_per_kecamatan, rekap_wilayah, rekonsiliasi, AsumsiNeraca,
    BarisSistem, Rekap, TargetMasukan,
};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::otorisasi::{Diizinkan, NeracaBaca, TargetNeracaKelola};
use crate::{bad_request, ApiError, AppState};

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/v1/neraca/dasbor", get(dasbor))
        .route("/api/v1/neraca/sistem", get(daftar_sistem))
        .route("/api/v1/neraca/sistem/{network_id}", get(rincian_sistem))
        .route("/api/v1/neraca/ekspor", get(ekspor))
        .route(
            "/api/v1/neraca/pengaturan",
            get(ambil_pengaturan).put(simpan_pengaturan),
        )
        .route(
            "/api/v1/neraca/target",
            get(daftar_target).post(tambah_target),
        )
        .route("/api/v1/neraca/target/{id}", put(ubah_target))
        .route("/api/v1/neraca/target/{id}/hapus", post(hapus_target))
}

#[derive(Deserialize, Default)]
struct NeracaParams {
    /// "1"/"true": agregat resmi, hanya data terverifikasi tahap 2.
    resmi: Option<String>,
    /// Penggantian sementara asumsi untuk perhitungan ini saja;
    /// tidak disimpan. Kosong berarti asumsi tersimpan/bawaan.
    standar: Option<f64>,
    kehilangan: Option<f64>,
    jiwa_per_sr: Option<f64>,
}

impl NeracaParams {
    fn hanya_resmi(&self) -> bool {
        matches!(self.resmi.as_deref(), Some("1") | Some("true"))
    }

    /// Asumsi efektif: tersimpan/bawaan ditimpa parameter yang terisi.
    fn asumsi_efektif(&self, dasar: AsumsiNeraca) -> Result<(AsumsiNeraca, bool), ApiError> {
        let diubah_sementara =
            self.standar.is_some() || self.kehilangan.is_some() || self.jiwa_per_sr.is_some();
        let asumsi = AsumsiNeraca {
            standar_liter_per_orang_hari: self
                .standar
                .unwrap_or(dasar.standar_liter_per_orang_hari),
            kehilangan_persen: self.kehilangan.unwrap_or(dasar.kehilangan_persen),
            jiwa_per_sr: self.jiwa_per_sr.unwrap_or(dasar.jiwa_per_sr),
        };
        let asumsi = asumsi.validasi().map_err(|m| bad_request(&m))?;
        Ok((asumsi, diubah_sementara))
    }
}

async fn asumsi_dari_params(
    state: &AppState,
    params: &NeracaParams,
) -> Result<(AsumsiNeraca, Value), ApiError> {
    let pengaturan = state.store.neraca_pengaturan().await?;
    let (asumsi, diubah_sementara) = params.asumsi_efektif(pengaturan.asumsi)?;
    let meta = json!({
        "asumsi": asumsi,
        "asumsi_tersimpan": pengaturan.tersimpan,
        "asumsi_diubah_sementara": diubah_sementara,
        "standar_di_bawah_spm": asumsi.di_bawah_spm(),
        "rumus": "kebutuhan bersih = jiwa terlayani x standar; \
                  kebutuhan total = kebutuhan bersih / (1 - kehilangan/100); \
                  ketersediaan = debit andal musim kemarau x 86.400; \
                  sisa = ketersediaan - kebutuhan total; \
                  potensi SR = pembulatan ke bawah sisa / (standar x jiwa per SR / (1 - kehilangan/100))",
    });
    Ok((asumsi, meta))
}

async fn dasbor(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<NeracaBaca>,
    Query(params): Query<NeracaParams>,
) -> Result<Json<Value>, ApiError> {
    let hanya_resmi = params.hanya_resmi();
    let (asumsi, meta_asumsi) = asumsi_dari_params(&state, &params).await?;
    let sistem = state
        .store
        .neraca_sistem_daftar(scope.network_scope(), &asumsi)
        .await?;
    let baris: Vec<BarisSistem> = sistem.iter().map(|s| s.baris_sistem()).collect();

    let wilayah_resmi = rekap_wilayah(&baris, true);
    let wilayah_internal = rekap_wilayah(&baris, false);
    let per_kecamatan = rekap_per_kecamatan(&baris, hanya_resmi);
    let per_desa = rekap_per_desa(&sistem, hanya_resmi);

    let target = state.store.neraca_target_daftar().await?;
    let wilayah_mode = if hanya_resmi {
        &wilayah_resmi
    } else {
        &wilayah_internal
    };
    let mut daftar_rekonsiliasi: Vec<Value> = target
        .iter()
        .map(|t| {
            let capaian = capaian_untuk_target(t, &sistem, wilayah_mode, &per_kecamatan, hanya_resmi);
            json!({
                "target": t,
                "sumber": t.sumber,
                "tahun": t.tahun,
                "cakupan_wilayah": t.cakupan_wilayah,
                "hasil": rekonsiliasi(capaian.jiwa_terlayani, capaian.sr_mengalir, Some(&t.isian())),
            })
        })
        .collect();
    // Sumber target utama KAK yang belum punya target cakupan sasaran
    // ditampilkan belum diatur, bukan disembunyikan atau dikarang.
    for sumber in ["jakstrada", "spm_rpjmd", "rispam"] {
        let ada = target
            .iter()
            .any(|t| t.sumber == sumber && t.cakupan_wilayah == "sasaran");
        if !ada {
            daftar_rekonsiliasi.push(json!({
                "target": null,
                "sumber": sumber,
                "tahun": null,
                "cakupan_wilayah": "sasaran",
                "hasil": rekonsiliasi(
                    wilayah_mode.sasaran.jiwa_terlayani,
                    wilayah_mode.sasaran.sr_mengalir,
                    None,
                ),
            }));
        }
    }

    let (sasaran_total, sasaran_utara, sasaran_tengah) =
        state.store.neraca_sasaran_jumlah().await?;
    let spm_sinkron = state.store.neraca_spm_sinkron(scope.desa_scope()).await?;

    Ok(Json(json!({
        "data": {
            "hanya_resmi": hanya_resmi,
            "scope_terbatas_unit": scope.terbatas(),
            "wilayah_resmi": wilayah_resmi,
            "wilayah_internal": wilayah_internal,
            "per_kecamatan": per_kecamatan,
            "per_desa": per_desa,
            "rekonsiliasi": daftar_rekonsiliasi,
            "sasaran_kak": {
                "jumlah_desa": sasaran_total,
                "cianjur_utara": sasaran_utara,
                "cianjur_tengah": sasaran_tengah,
                "sumber": "Lampiran 1 KAK Database SPAM Perdesaan 2027 Revisi 7",
            },
            "spm_sinkron": spm_sinkron,
        },
        "meta": meta_asumsi,
    })))
}

/// Rekap per desa dari sistem yang terdaftar; desa tanpa sistem tidak
/// muncul di sini (cakupan desa SPM sinkron ada di `spm_sinkron`).
fn rekap_per_desa(sistem: &[pipa_store::SistemNeracaRow], hanya_resmi: bool) -> Vec<Value> {
    use std::collections::BTreeMap;
    let mut kelompok: BTreeMap<(String, String), Vec<BarisSistem>> = BTreeMap::new();
    let mut wilayah: BTreeMap<(String, String), String> = BTreeMap::new();
    for s in sistem {
        let kunci = (
            s.kecamatan
                .clone()
                .unwrap_or_else(|| "Belum tercatat".into()),
            s.desa.clone().unwrap_or_else(|| "Belum tercatat".into()),
        );
        wilayah
            .entry(kunci.clone())
            .or_insert_with(|| s.wilayah_sasaran.clone());
        kelompok.entry(kunci).or_default().push(s.baris_sistem());
    }
    kelompok
        .into_iter()
        .map(|((kecamatan, desa), isi)| {
            json!({
                "kecamatan": kecamatan,
                "desa": desa,
                "wilayah_sasaran": wilayah.get(&(kecamatan.clone(), desa.clone())),
                "rekap": pipa_core::neraca::rekap(isi.iter(), hanya_resmi),
            })
        })
        .collect()
}

/// Capaian (jiwa, SR mengalir) yang dibandingkan dengan satu target,
/// mengikuti cakupan wilayah target dan mode resmi/internal.
fn capaian_untuk_target(
    target: &pipa_store::TargetRow,
    sistem: &[pipa_store::SistemNeracaRow],
    wilayah_mode: &pipa_core::neraca::RekapWilayah,
    per_kecamatan: &[pipa_core::neraca::RekapKecamatan],
    hanya_resmi: bool,
) -> Rekap {
    match target.cakupan_wilayah.as_str() {
        "sasaran" => wilayah_mode.sasaran.clone(),
        "kabupaten" => wilayah_mode.seluruh_kabupaten.clone(),
        "kecamatan" => {
            let nama = target.kecamatan.as_deref().unwrap_or_default();
            per_kecamatan
                .iter()
                .find(|k| norm_nama(&k.kecamatan) == norm_nama(nama))
                .map(|k| k.rekap.clone())
                .unwrap_or_default()
        }
        "desa" => {
            let kode = target.kode_kemendagri_desa.as_deref().unwrap_or_default();
            let baris: Vec<BarisSistem> = sistem
                .iter()
                .filter(|s| s.kode_kemendagri_desa.as_deref() == Some(kode))
                .map(|s| s.baris_sistem())
                .collect();
            pipa_core::neraca::rekap(baris.iter(), hanya_resmi)
        }
        _ => Rekap::default(),
    }
}

/// Normalisasi nama wilayah sama seperti `norm_wilayah` di database:
/// huruf kecil, hanya huruf dan angka.
fn norm_nama(teks: &str) -> String {
    teks.to_lowercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect()
}

async fn daftar_sistem(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<NeracaBaca>,
    Query(params): Query<NeracaParams>,
) -> Result<Json<Value>, ApiError> {
    let hanya_resmi = params.hanya_resmi();
    let (asumsi, meta_asumsi) = asumsi_dari_params(&state, &params).await?;
    let sistem = state
        .store
        .neraca_sistem_daftar(scope.network_scope(), &asumsi)
        .await?;
    let jumlah_semua = sistem.len();
    let jumlah_belum_terverifikasi = sistem.iter().filter(|s| !s.masuk_agregat_resmi).count();
    let data: Vec<_> = sistem
        .into_iter()
        .filter(|s| !hanya_resmi || s.masuk_agregat_resmi)
        .collect();
    Ok(Json(json!({
        "data": data,
        "meta": {
            "hanya_resmi": hanya_resmi,
            "jumlah_semua_sistem": jumlah_semua,
            "jumlah_belum_terverifikasi": jumlah_belum_terverifikasi,
            "asumsi": meta_asumsi,
        },
    })))
}

async fn rincian_sistem(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<NeracaBaca>,
    Path(network_id): Path<i64>,
    Query(params): Query<NeracaParams>,
) -> Result<Json<Value>, ApiError> {
    // Unit eksplisit di luar tugas kpspam: 403, pola endpoint lain.
    scope.wajib_network(network_id)?;
    let (asumsi, meta_asumsi) = asumsi_dari_params(&state, &params).await?;
    let sistem = state
        .store
        .neraca_sistem_daftar(Some(&[network_id]), &asumsi)
        .await?;
    let data = sistem
        .into_iter()
        .next()
        .ok_or_else(|| ApiError(StatusCode::NOT_FOUND, "jaringan tidak ditemukan".into()))?;
    Ok(Json(
        json!({ "data": data, "meta": { "asumsi": meta_asumsi } }),
    ))
}

#[derive(Deserialize, Default)]
struct EksporParams {
    #[serde(flatten)]
    neraca: NeracaParams,
    /// csv (bawaan) atau xlsx.
    format: Option<String>,
}

async fn ekspor(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<NeracaBaca>,
    Query(params): Query<EksporParams>,
) -> Result<Response, ApiError> {
    let format = params
        .format
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("csv");
    if !matches!(format, "csv" | "xlsx") {
        return Err(bad_request(&format!(
            "format ekspor tidak dikenal: {format}; gunakan csv atau xlsx"
        )));
    }
    let hanya_resmi = params.neraca.hanya_resmi();
    let (asumsi, _) = asumsi_dari_params(&state, &params.neraca).await?;
    let sistem = state
        .store
        .neraca_sistem_daftar(scope.network_scope(), &asumsi)
        .await?;
    let baris: Vec<BarisSistem> = sistem
        .iter()
        .filter(|s| !hanya_resmi || s.masuk_agregat_resmi)
        .map(|s| s.baris_sistem())
        .collect();
    let penanda = if hanya_resmi { "resmi" } else { "internal" };
    if format == "xlsx" {
        let isi = ekspor_xlsx(&baris);
        Ok((
            [
                (
                    header::CONTENT_TYPE,
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet".to_string(),
                ),
                (
                    header::CONTENT_DISPOSITION,
                    format!("attachment; filename=\"neraca-air-{penanda}.xlsx\""),
                ),
            ],
            isi,
        )
            .into_response())
    } else {
        let isi = ekspor_csv(&baris);
        Ok((
            [
                (header::CONTENT_TYPE, "text/csv; charset=utf-8".to_string()),
                (
                    header::CONTENT_DISPOSITION,
                    format!("attachment; filename=\"neraca-air-{penanda}.csv\""),
                ),
            ],
            isi,
        )
            .into_response())
    }
}

async fn ambil_pengaturan(
    State(state): State<AppState>,
    Diizinkan { .. }: Diizinkan<NeracaBaca>,
) -> Result<Json<Value>, ApiError> {
    let data = state.store.neraca_pengaturan().await?;
    Ok(Json(json!({ "data": data })))
}

#[derive(Deserialize)]
struct PengaturanBody {
    standar_liter_per_orang_hari: Option<f64>,
    kehilangan_persen: Option<f64>,
    jiwa_per_sr: Option<f64>,
}

async fn simpan_pengaturan(
    State(state): State<AppState>,
    Diizinkan { user, .. }: Diizinkan<TargetNeracaKelola>,
    Json(body): Json<PengaturanBody>,
) -> Result<Json<Value>, ApiError> {
    let asumsi = AsumsiNeraca {
        standar_liter_per_orang_hari: body
            .standar_liter_per_orang_hari
            .ok_or_else(|| bad_request("standar liter/orang/hari wajib diisi"))?,
        kehilangan_persen: body
            .kehilangan_persen
            .ok_or_else(|| bad_request("kehilangan air persen wajib diisi"))?,
        jiwa_per_sr: body
            .jiwa_per_sr
            .ok_or_else(|| bad_request("asumsi jiwa per SR wajib diisi"))?,
    }
    .validasi()
    .map_err(|m| bad_request(&m))?;
    let data = state
        .store
        .neraca_pengaturan_simpan(&asumsi, &user.username)
        .await?;
    Ok(Json(json!({ "data": data })))
}

async fn daftar_target(
    State(state): State<AppState>,
    Diizinkan { .. }: Diizinkan<NeracaBaca>,
) -> Result<Json<Value>, ApiError> {
    let data = state.store.neraca_target_daftar().await?;
    Ok(Json(json!({ "data": data })))
}

async fn tambah_target(
    State(state): State<AppState>,
    Diizinkan { user, .. }: Diizinkan<TargetNeracaKelola>,
    Json(body): Json<TargetMasukan>,
) -> Result<Json<Value>, ApiError> {
    let isian = body.validasi().map_err(|m| bad_request(&m))?;
    let data = state
        .store
        .neraca_target_tambah(&isian, &user.username)
        .await?;
    Ok(Json(json!({ "data": data })))
}

async fn ubah_target(
    State(state): State<AppState>,
    Diizinkan { user, .. }: Diizinkan<TargetNeracaKelola>,
    Path(id): Path<i64>,
    Json(body): Json<TargetMasukan>,
) -> Result<Json<Value>, ApiError> {
    let isian = body.validasi().map_err(|m| bad_request(&m))?;
    let data = state
        .store
        .neraca_target_ubah(id, &isian, &user.username)
        .await?
        .ok_or_else(|| ApiError(StatusCode::NOT_FOUND, "target tidak ditemukan".into()))?;
    Ok(Json(json!({ "data": data })))
}

#[derive(Deserialize)]
struct HapusTargetBody {
    alasan: Option<String>,
}

async fn hapus_target(
    State(state): State<AppState>,
    Diizinkan { user, .. }: Diizinkan<TargetNeracaKelola>,
    Path(id): Path<i64>,
    Json(body): Json<HapusTargetBody>,
) -> Result<Json<Value>, ApiError> {
    let alasan = body.alasan.as_deref().map(str::trim).unwrap_or_default();
    if alasan.is_empty() {
        return Err(bad_request("alasan menghapus target wajib diisi"));
    }
    let terhapus = state
        .store
        .neraca_target_hapus(id, alasan, &user.username)
        .await?;
    if !terhapus {
        return Err(ApiError(
            StatusCode::NOT_FOUND,
            "target tidak ditemukan".into(),
        ));
    }
    Ok(Json(json!({ "data": { "id": id, "terhapus": true } })))
}

#[cfg(test)]
mod tests {
    use super::*;
    use pipa_core::{Izin, Role};

    #[test]
    fn izin_neraca_dan_target_sesuai_matriks() {
        for role in [Role::Admin, Role::Editor, Role::Bendahara, Role::Kpspam] {
            assert!(role.punya(Izin::BacaNeraca), "{role:?}");
        }
        for role in [Role::Viewer, Role::KepalaDesa] {
            assert!(!role.punya(Izin::BacaNeraca), "{role:?}");
        }
        // Asumsi dan target hanya admin.
        assert!(Role::Admin.punya(Izin::KelolaTargetNeraca));
        for role in [
            Role::Editor,
            Role::Bendahara,
            Role::Kpspam,
            Role::Viewer,
            Role::KepalaDesa,
        ] {
            assert!(!role.punya(Izin::KelolaTargetNeraca), "{role:?}");
        }
    }

    #[test]
    fn asumsi_parameter_menimpa_sementara_dan_divalidasi() {
        let dasar = AsumsiNeraca::default();
        let tanpa = NeracaParams::default();
        let (asumsi, diubah) = tanpa.asumsi_efektif(dasar).unwrap();
        assert_eq!(asumsi, dasar);
        assert!(!diubah);

        let sebagian = NeracaParams {
            standar: Some(90.0),
            ..Default::default()
        };
        let (asumsi, diubah) = sebagian.asumsi_efektif(dasar).unwrap();
        assert!(diubah);
        assert_eq!(asumsi.standar_liter_per_orang_hari, 90.0);
        assert_eq!(asumsi.kehilangan_persen, dasar.kehilangan_persen);

        let tidak_wajar = NeracaParams {
            kehilangan: Some(95.0),
            ..Default::default()
        };
        assert!(tidak_wajar.asumsi_efektif(dasar).is_err());
    }

    #[test]
    fn norm_nama_sama_dengan_norm_wilayah() {
        assert_eq!(norm_nama("Sukaluyu"), "sukaluyu");
        assert_eq!(norm_nama("Karang Tengah"), norm_nama("Karangtengah"));
        assert_eq!(norm_nama("Cianjur"), "cianjur");
    }
}
