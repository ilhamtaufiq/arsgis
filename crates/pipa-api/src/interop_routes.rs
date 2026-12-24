//! Endpoint interoperabilitas (penyesuaian KAK tahap 5; acuan Bagian
//! 6.1 Interoperabilitas, 6.2, 6.3).
//!
//! Internal (login):
//! - Ekspor variabel SIMSPAM/SIMAMAD csv/xlsx mengikuti izin
//!   BacaSimamad dan scope unit kpspam; `resmi=1` hanya data
//!   terverifikasi, tanpa itu semua sistem dalam scope dengan kolom
//!   status verifikasi.
//! - Ekspor GeoPackage layer terverifikasi (aset non-SR, pipa, hidran
//!   umum, batas desa) untuk editor/admin semua unit dan kpspam unit
//!   tugas; bendahara/viewer/kepala desa tanpa akses. Shapefile tidak
//!   disediakan; GeoPackage adalah format geospasialnya.
//! - Metadata layer dibaca internal, diubah admin saja.
//!
//! Publik (tanpa login, dibatasi laju per IP):
//! - Agregat per kabupaten/kecamatan/desa/sistem hanya dari data
//!   terverifikasi, tanpa titik SR, nama pelanggan, nomor HP, atau
//!   nama pengurus.
//! - Metadata layer publik.
//! - OGC API Features (landing page, collections, items GeoJSON
//!   dengan bbox/limit/offset) dan WFS GetCapabilities/GetFeature
//!   keluaran GeoJSON untuk layer publik terverifikasi yang sama.
//!   WMS GetMap (gambar peta) tidak disediakan dan dinyatakan jujur
//!   di dokumen capabilities serta README.
//!
//! Pembatasan laju in-memory per proses (lihat
//! `pipa_core::interop::PembatasLaju`): 120 permintaan per menit per
//! IP, jawaban 429 dengan Retry-After. IP klien diambil dari header
//! proxy (CF-Connecting-IP, lalu X-Forwarded-For) dan terakhir alamat
//! soket; header itu hanya dapat dipercaya di belakang proxy yang
//! menimpanya, jadi pembatas ini penahan penyalahgunaan, bukan batas
//! keamanan.

use std::collections::HashMap;
use std::net::SocketAddr;
use std::time::Instant;

use axum::{
    extract::{ConnectInfo, Path, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, put},
    Json, Router,
};
use pipa_core::interop::{
    agregat_publik, ekspor_simamad_csv, ekspor_simamad_xlsx, judul_layer, layer_publik_valid,
    parse_bbox, parse_limit, parse_offset, wfs_exception, wfs_get_capabilities, MetadataLayer,
    MetadataMasukan, LAYER_PUBLIK,
};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::otorisasi::{Diizinkan, EksporGeospasialBaca, MetadataLayerKelola, SimamadBaca};
use crate::{bad_request, ApiError, AppState};

pub fn routes() -> Router<AppState> {
    Router::new()
        // Internal, di balik login dan izin per peran.
        .route("/api/v1/interop/ekspor-simamad", get(ekspor_simamad))
        .route("/api/v1/interop/ekspor-geopackage", get(ekspor_geopackage))
        .route("/api/v1/interop/metadata", get(metadata_internal))
        .route("/api/v1/interop/metadata/{kode}", put(ubah_metadata))
        // Publik agregat dan metadata, tanpa login, dibatasi laju.
        .route("/api/v1/publik/agregat", get(agregat))
        .route("/api/v1/publik/metadata", get(metadata_publik))
        // OGC API Features untuk layer publik terverifikasi.
        .route("/api/v1/ogc", get(ogc_landing))
        .route("/api/v1/ogc/collections", get(ogc_collections))
        .route("/api/v1/ogc/collections/{layer}", get(ogc_collection))
        .route("/api/v1/ogc/collections/{layer}/items", get(ogc_items))
        // WFS GetCapabilities/GetFeature keluaran GeoJSON.
        .route("/api/v1/wfs", get(wfs))
}

// ---------------------------------------------------------------------------
// Pembatasan laju endpoint publik
// ---------------------------------------------------------------------------

/// IP klien untuk kunci pembatas laju: CF-Connecting-IP (Cloudflare),
/// entri pertama X-Forwarded-For, lalu alamat soket. Tanpa ketiganya
/// (mis. pengujian tanpa soket) memakai kunci bersama "tanpa-ip".
fn ip_klien(headers: &HeaderMap, soket: Option<SocketAddr>) -> String {
    let dari_header = |nama: &str| {
        headers
            .get(nama)
            .and_then(|v| v.to_str().ok())
            .map(|v| v.split(',').next().unwrap_or_default().trim().to_string())
            .filter(|v| !v.is_empty())
    };
    dari_header("cf-connecting-ip")
        .or_else(|| dari_header("x-forwarded-for"))
        .or_else(|| soket.map(|a| a.ip().to_string()))
        .unwrap_or_else(|| "tanpa-ip".to_string())
}

/// Periksa pembatas laju publik; Err adalah respons 429 siap kirim.
pub(crate) fn cek_batas_publik(
    state: &AppState,
    headers: &HeaderMap,
    soket: Option<SocketAddr>,
) -> Result<(), Response> {
    let ip = ip_klien(headers, soket);
    match state.pembatas_publik.periksa(&ip, Instant::now()) {
        Ok(()) => Ok(()),
        Err(tunggu) => Err((
            StatusCode::TOO_MANY_REQUESTS,
            [(header::RETRY_AFTER, tunggu.as_secs().max(1).to_string())],
            Json(json!({
                "error": "terlalu banyak permintaan ke endpoint publik; coba lagi sesaat lagi",
            })),
        )
            .into_response()),
    }
}

macro_rules! batas_publik {
    ($state:expr, $headers:expr, $soket:expr) => {
        if let Err(respons) = cek_batas_publik($state, $headers, $soket) {
            return Ok(respons);
        }
    };
}

pub(crate) fn soket_dari(connect: ConnectInfo<SocketAddr>) -> Option<SocketAddr> {
    let ConnectInfo(alamat) = connect;
    Some(alamat)
}

// ---------------------------------------------------------------------------
// Internal: ekspor SIMAMAD dan GeoPackage, metadata
// ---------------------------------------------------------------------------

#[derive(Deserialize, Default)]
struct EksporSimamadParams {
    /// csv (bawaan) atau xlsx.
    format: Option<String>,
    /// "1"/"true": hanya data terverifikasi (parameter resmi).
    resmi: Option<String>,
}

async fn ekspor_simamad(
    State(state): State<AppState>,
    Diizinkan { scope, .. }: Diizinkan<SimamadBaca>,
    Query(params): Query<EksporSimamadParams>,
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
    let hanya_resmi = matches!(params.resmi.as_deref(), Some("1") | Some("true"));
    let baris = state
        .store
        .ekspor_simamad(scope.network_scope(), hanya_resmi)
        .await?;
    let penanda = if hanya_resmi { "resmi" } else { "internal" };
    if format == "xlsx" {
        Ok((
            [
                (
                    header::CONTENT_TYPE,
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet".to_string(),
                ),
                (
                    header::CONTENT_DISPOSITION,
                    format!("attachment; filename=\"simamad-per-sistem-{penanda}.xlsx\""),
                ),
            ],
            ekspor_simamad_xlsx(&baris),
        )
            .into_response())
    } else {
        Ok((
            [
                (header::CONTENT_TYPE, "text/csv; charset=utf-8".to_string()),
                (
                    header::CONTENT_DISPOSITION,
                    format!("attachment; filename=\"simamad-per-sistem-{penanda}.csv\""),
                ),
            ],
            ekspor_simamad_csv(&baris),
        )
            .into_response())
    }
}

async fn ekspor_geopackage(
    State(state): State<AppState>,
    Diizinkan { user, scope, .. }: Diizinkan<EksporGeospasialBaca>,
) -> Result<Response, ApiError> {
    let ekspor = state
        .store
        .ekspor_geopackage_terverifikasi(scope.network_scope(), &user.username)
        .await?;
    Ok((
        [
            (
                header::CONTENT_TYPE,
                "application/geopackage+sqlite3".to_string(),
            ),
            (
                header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"{}\"", ekspor.nama_file),
            ),
        ],
        ekspor.bytes,
    )
        .into_response())
}

async fn metadata_internal(
    State(state): State<AppState>,
    Diizinkan { .. }: Diizinkan<SimamadBaca>,
) -> Result<Json<Value>, ApiError> {
    let data = state.store.metadata_layer_daftar(false).await?;
    Ok(Json(json!({ "data": data })))
}

async fn ubah_metadata(
    State(state): State<AppState>,
    Diizinkan { user, .. }: Diizinkan<MetadataLayerKelola>,
    Path(kode): Path<String>,
    Json(body): Json<MetadataMasukan>,
) -> Result<Json<Value>, ApiError> {
    let isian = body.validasi().map_err(|m| bad_request(&m))?;
    let data = state
        .store
        .metadata_layer_ubah(&kode, &isian, &user.username)
        .await?
        .ok_or_else(|| {
            ApiError(
                StatusCode::NOT_FOUND,
                "metadata layer tidak ditemukan".into(),
            )
        })?;
    Ok(Json(json!({ "data": data })))
}

// ---------------------------------------------------------------------------
// Publik: agregat dan metadata
// ---------------------------------------------------------------------------

async fn agregat(
    State(state): State<AppState>,
    headers: HeaderMap,
    connect: ConnectInfo<SocketAddr>,
) -> Result<Response, ApiError> {
    batas_publik!(&state, &headers, soket_dari(connect));
    let sistem = state.store.sistem_agregat_publik().await?;
    let data = agregat_publik(&sistem);
    Ok(Json(json!({
        "data": data,
        "meta": {
            "sumber": "Data SPAM perdesaan berstatus terverifikasi di arsgis",
            "catatan": "Agregat per kabupaten, kecamatan, desa, dan sistem. \
                        Titik SR, nama pelanggan, nomor HP, dan nama pengurus \
                        tidak termasuk. Sistem yang belum terverifikasi tidak \
                        masuk agregat; jumlahnya tertulis sebagai penanda.",
        },
    }))
    .into_response())
}

async fn metadata_publik(
    State(state): State<AppState>,
    headers: HeaderMap,
    connect: ConnectInfo<SocketAddr>,
) -> Result<Response, ApiError> {
    batas_publik!(&state, &headers, soket_dari(connect));
    let data = state.store.metadata_layer_daftar(true).await?;
    Ok(Json(json!({ "data": data })).into_response())
}

// ---------------------------------------------------------------------------
// OGC API Features
// ---------------------------------------------------------------------------

fn tautan(rel: &str, href: String, tipe: &str, judul: &str) -> Value {
    json!({ "rel": rel, "href": href, "type": tipe, "title": judul })
}

async fn ogc_landing(
    State(state): State<AppState>,
    headers: HeaderMap,
    connect: ConnectInfo<SocketAddr>,
) -> Result<Response, ApiError> {
    batas_publik!(&state, &headers, soket_dari(connect));
    Ok(Json(json!({
        "title": "arsgis — OGC API Features layer SPAM terverifikasi",
        "description": "Layer publik terverifikasi (aset non-SR, pipa, hidran umum, batas desa) \
                        dari arsgis, arumanis Geographic Information System. Titik SR dan data \
                        pelanggan perorangan tidak dilayani. WMS GetMap tidak disediakan; \
                        gunakan items GeoJSON di sini atau WFS GetFeature.",
        "links": [
            tautan("self", "/api/v1/ogc".into(), "application/json", "Landing page"),
            tautan("data", "/api/v1/ogc/collections".into(), "application/json", "Daftar koleksi layer"),
            tautan("service-desc", "/api/v1/wfs?service=WFS&request=GetCapabilities".into(), "application/xml", "WFS GetCapabilities"),
            tautan("alternate", "/api/v1/publik/agregat".into(), "application/json", "API publik agregat"),
            tautan("alternate", "/api/v1/publik/metadata".into(), "application/json", "Metadata layer publik"),
        ],
    }))
    .into_response())
}

fn koleksi_json(meta: Option<&MetadataLayer>, layer: &str) -> Value {
    let judul = meta
        .map(|m| m.judul.clone())
        .unwrap_or_else(|| judul_layer(layer).unwrap_or(layer).to_string());
    let keterangan = meta.and_then(|m| m.keterangan.clone());
    json!({
        "id": layer,
        "title": judul,
        "description": keterangan,
        "itemType": "feature",
        "crs": ["http://www.opengis.net/def/crs/OGC/1.3/CRS84"],
        "metadata": meta,
        "links": [
            tautan("self", format!("/api/v1/ogc/collections/{layer}"), "application/json", "Koleksi layer"),
            tautan("items", format!("/api/v1/ogc/collections/{layer}/items"), "application/geo+json", "Fitur GeoJSON layer"),
        ],
    })
}

async fn ogc_collections(
    State(state): State<AppState>,
    headers: HeaderMap,
    connect: ConnectInfo<SocketAddr>,
) -> Result<Response, ApiError> {
    batas_publik!(&state, &headers, soket_dari(connect));
    let metadata = state.store.metadata_layer_daftar(true).await?;
    let collections: Vec<Value> = LAYER_PUBLIK
        .iter()
        .map(|layer| koleksi_json(metadata.iter().find(|m| m.kode == *layer), layer))
        .collect();
    Ok(Json(json!({
        "links": [tautan("self", "/api/v1/ogc/collections".into(), "application/json", "Daftar koleksi layer")],
        "collections": collections,
    }))
    .into_response())
}

fn koleksi_tidak_ada(layer: &str) -> Response {
    (
        StatusCode::NOT_FOUND,
        Json(json!({
            "code": "NotFound",
            "description": format!(
                "koleksi layer '{layer}' tidak dilayani; layer publik yang tersedia: {}",
                LAYER_PUBLIK.join(", ")
            ),
        })),
    )
        .into_response()
}

async fn ogc_collection(
    State(state): State<AppState>,
    headers: HeaderMap,
    connect: ConnectInfo<SocketAddr>,
    Path(layer): Path<String>,
) -> Result<Response, ApiError> {
    batas_publik!(&state, &headers, soket_dari(connect));
    let Some(layer) = layer_publik_valid(&layer) else {
        return Ok(koleksi_tidak_ada(&layer));
    };
    let metadata = state.store.metadata_layer_daftar(true).await?;
    Ok(Json(koleksi_json(
        metadata.iter().find(|m| m.kode == layer),
        layer,
    ))
    .into_response())
}

#[derive(Deserialize, Default)]
struct ItemsParams {
    bbox: Option<String>,
    limit: Option<String>,
    offset: Option<String>,
}

fn fitur_collection_json(
    fitur: Vec<pipa_store::FiturPublik>,
    tautan_diri: String,
    tautan_berikut: Option<String>,
) -> Value {
    let jumlah = fitur.len();
    let features: Vec<Value> = fitur
        .into_iter()
        .map(|f| {
            json!({
                "type": "Feature",
                "id": f.id,
                "geometry": f.geometry,
                "properties": f.properties,
            })
        })
        .collect();
    let mut links = vec![tautan(
        "self",
        tautan_diri,
        "application/geo+json",
        "Fitur layer",
    )];
    if let Some(berikut) = tautan_berikut {
        links.push(tautan(
            "next",
            berikut,
            "application/geo+json",
            "Halaman berikutnya",
        ));
    }
    json!({
        "type": "FeatureCollection",
        "features": features,
        "numberReturned": jumlah,
        "links": links,
    })
}

async fn ogc_items(
    State(state): State<AppState>,
    headers: HeaderMap,
    connect: ConnectInfo<SocketAddr>,
    Path(layer): Path<String>,
    Query(params): Query<ItemsParams>,
) -> Result<Response, ApiError> {
    batas_publik!(&state, &headers, soket_dari(connect));
    let Some(layer) = layer_publik_valid(&layer) else {
        return Ok(koleksi_tidak_ada(&layer));
    };
    let bbox = parse_bbox(params.bbox.as_deref()).map_err(|m| bad_request(&m))?;
    let limit = parse_limit(params.limit.as_deref()).map_err(|m| bad_request(&m))?;
    let offset = parse_offset(params.offset.as_deref()).map_err(|m| bad_request(&m))?;
    let (fitur, ada_lagi) = state
        .store
        .fitur_layer_publik(layer, bbox, limit, offset)
        .await?;
    let query_bbox = params
        .bbox
        .as_deref()
        .map(|b| format!("&bbox={b}"))
        .unwrap_or_default();
    let diri =
        format!("/api/v1/ogc/collections/{layer}/items?limit={limit}&offset={offset}{query_bbox}");
    let berikut = ada_lagi.then(|| {
        format!(
            "/api/v1/ogc/collections/{layer}/items?limit={limit}&offset={}{query_bbox}",
            offset + limit
        )
    });
    Ok((
        [(header::CONTENT_TYPE, "application/geo+json".to_string())],
        Json(fitur_collection_json(fitur, diri, berikut)),
    )
        .into_response())
}

// ---------------------------------------------------------------------------
// WFS GetCapabilities / GetFeature (GeoJSON)
// ---------------------------------------------------------------------------

/// Parameter GetFeature yang sudah divalidasi.
#[derive(Debug, PartialEq)]
struct WfsGetFeature {
    layer: &'static str,
    bbox: Option<pipa_core::Bbox>,
    limit: i64,
    offset: i64,
}

/// Validasi parameter WFS GetFeature. Layer di luar layer publik
/// (termasuk `sr`) ditolak; keluaran selain GeoJSON ditolak jujur.
fn validasi_wfs_get_feature(params: &HashMap<String, String>) -> Result<WfsGetFeature, String> {
    let ambil = |nama: &str| {
        params
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(nama))
            .map(|(_, v)| v.as_str())
    };
    if let Some(format) = ambil("outputFormat") {
        let format = format.trim().to_ascii_lowercase();
        if !format.contains("json") {
            return Err(format!(
                "outputFormat '{format}' tidak dilayani; keluaran WFS yang tersedia application/json (GeoJSON)"
            ));
        }
    }
    let type_name = ambil("typeName")
        .or_else(|| ambil("typeNames"))
        .ok_or_else(|| "parameter typeName wajib diisi".to_string())?;
    // Satu layer per permintaan; daftar berkoma ditolak supaya jelas.
    if type_name.contains(',') {
        return Err("typeName hanya satu layer per permintaan".into());
    }
    let layer = layer_publik_valid(type_name).ok_or_else(|| {
        format!(
            "layer '{type_name}' tidak dilayani; layer publik yang tersedia: {}",
            LAYER_PUBLIK.join(", ")
        )
    })?;
    Ok(WfsGetFeature {
        layer,
        bbox: parse_bbox(ambil("bbox"))?,
        limit: parse_limit(ambil("count").or_else(|| ambil("maxFeatures")))?,
        offset: parse_offset(ambil("startIndex"))?,
    })
}

fn respons_xml(status: StatusCode, isi: String) -> Response {
    (
        status,
        [(
            header::CONTENT_TYPE,
            "application/xml; charset=utf-8".to_string(),
        )],
        isi,
    )
        .into_response()
}

async fn wfs(
    State(state): State<AppState>,
    headers: HeaderMap,
    connect: ConnectInfo<SocketAddr>,
    Query(params): Query<HashMap<String, String>>,
) -> Result<Response, ApiError> {
    batas_publik!(&state, &headers, soket_dari(connect));
    let request = params
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case("request"))
        .map(|(_, v)| v.trim().to_ascii_lowercase())
        .unwrap_or_default();
    match request.as_str() {
        "getcapabilities" => {
            let metadata = state.store.metadata_layer_daftar(true).await?;
            // Tautan relatif: tidak memercayai header Host untuk URL layanan.
            Ok(respons_xml(
                StatusCode::OK,
                wfs_get_capabilities("", &metadata),
            ))
        }
        "getfeature" => {
            let valid = match validasi_wfs_get_feature(&params) {
                Ok(valid) => valid,
                Err(pesan) => {
                    return Ok(respons_xml(
                        StatusCode::BAD_REQUEST,
                        wfs_exception("InvalidParameterValue", &pesan),
                    ))
                }
            };
            let (fitur, ada_lagi) = state
                .store
                .fitur_layer_publik(valid.layer, valid.bbox, valid.limit, valid.offset)
                .await?;
            let diri = format!(
                "/api/v1/wfs?service=WFS&request=GetFeature&typeName=arsgis:{}&outputFormat=application/json&count={}&startIndex={}",
                valid.layer, valid.limit, valid.offset
            );
            let berikut = ada_lagi.then(|| {
                format!(
                    "/api/v1/wfs?service=WFS&request=GetFeature&typeName=arsgis:{}&outputFormat=application/json&count={}&startIndex={}",
                    valid.layer,
                    valid.limit,
                    valid.offset + valid.limit
                )
            });
            Ok((
                [(header::CONTENT_TYPE, "application/geo+json".to_string())],
                Json(fitur_collection_json(fitur, diri, berikut)),
            )
                .into_response())
        }
        _ => Ok(respons_xml(
            StatusCode::BAD_REQUEST,
            wfs_exception(
                "OperationNotSupported",
                "operasi WFS yang dilayani hanya GetCapabilities dan GetFeature keluaran GeoJSON; WMS GetMap tidak disediakan",
            ),
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;
    use pipa_core::{Izin, Role};

    #[test]
    fn izin_ekspor_geospasial_dan_metadata_sesuai_matriks() {
        for role in [Role::Admin, Role::Editor, Role::Kpspam] {
            assert!(role.punya(Izin::EksporGeospasial), "{role:?}");
        }
        for role in [Role::Bendahara, Role::Viewer, Role::KepalaDesa] {
            assert!(!role.punya(Izin::EksporGeospasial), "{role:?}");
        }
        // Metadata hanya diubah admin.
        assert!(Role::Admin.punya(Izin::KelolaMetadataLayer));
        for role in [
            Role::Editor,
            Role::Bendahara,
            Role::Kpspam,
            Role::Viewer,
            Role::KepalaDesa,
        ] {
            assert!(!role.punya(Izin::KelolaMetadataLayer), "{role:?}");
        }
        // Ekspor SIMAMAD mengikuti BacaSimamad (bendahara ikut membaca).
        assert!(Role::Bendahara.punya(Izin::BacaSimamad));
        assert!(!Role::Viewer.punya(Izin::BacaSimamad));
    }

    #[test]
    fn ip_klien_header_proxy_didahulukan() {
        let mut headers = HeaderMap::new();
        headers.insert(
            "x-forwarded-for",
            HeaderValue::from_static("9.9.9.9, 10.0.0.1"),
        );
        assert_eq!(ip_klien(&headers, None), "9.9.9.9");
        headers.insert("cf-connecting-ip", HeaderValue::from_static("8.8.8.8"));
        assert_eq!(ip_klien(&headers, None), "8.8.8.8");
        let kosong = HeaderMap::new();
        let soket: SocketAddr = "127.0.0.1:1234".parse().unwrap();
        assert_eq!(ip_klien(&kosong, Some(soket)), "127.0.0.1");
        assert_eq!(ip_klien(&kosong, None), "tanpa-ip");
    }

    #[test]
    fn wfs_get_feature_menolak_sr_dan_format_lain() {
        let params = |pasangan: &[(&str, &str)]| -> HashMap<String, String> {
            pasangan
                .iter()
                .map(|(k, v)| (k.to_string(), v.to_string()))
                .collect()
        };
        let sah = validasi_wfs_get_feature(&params(&[
            ("service", "WFS"),
            ("request", "GetFeature"),
            ("typeName", "arsgis:pipa"),
            ("outputFormat", "application/json"),
            ("count", "10"),
        ]))
        .unwrap();
        assert_eq!(sah.layer, "pipa");
        assert_eq!(sah.limit, 10);

        for tolak in [
            params(&[("typeName", "arsgis:sr")]),
            params(&[("typeName", "sr")]),
            params(&[("typeName", "pelanggan")]),
            params(&[("typeName", "pipa,aset")]),
            params(&[
                ("typeName", "pipa"),
                ("outputFormat", "text/xml; subtype=gml/3.2"),
            ]),
            params(&[("outputFormat", "application/json")]),
        ] {
            assert!(validasi_wfs_get_feature(&tolak).is_err(), "{tolak:?}");
        }
    }
}
