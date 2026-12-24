//! Interoperabilitas (penyesuaian KAK Database SPAM Perdesaan 2027
//! tahap 5; acuan Bagian 6.1 Interoperabilitas, 6.2, 6.3): ekspor
//! variabel SIMSPAM/SIMAMAD per sistem, agregat publik tanpa data
//! pribadi, layer geospasial publik terverifikasi untuk OGC API
//! Features dan WFS, metadata per layer, dan pembatasan laju endpoint
//! publik.
//!
//! Batasan yang ditegakkan di modul ini:
//! - Titik SR dan data pelanggan perorangan tidak pernah masuk ekspor
//!   SIMAMAD, agregat publik, maupun layer publik. Kolom ekspor adalah
//!   daftar tetap di bawah dan diuji tidak memuat kolom pribadi.
//! - Agregat publik dan layer publik hanya dari sistem berstatus
//!   terverifikasi tahap 2.
//! - Layer publik hanya aset non-SR, pipa, hidran umum, dan batas desa.
//!   Permintaan layer `sr` (atau layer lain di luar daftar) ditolak.
//!
//! Format geospasial ekspor adalah GeoPackage (ditulis pipa-store
//! memakai sqlite sqlx yang sudah ada, pola tahap 3). Shapefile tidak
//! disediakan: stack ini tidak punya penulis SHP dan formatnya
//! berkas-majemuk (.shp/.shx/.dbf/.prj); GeoPackage adalah format
//! geospasial yang didukung dan dinyatakan jujur di README. Layanan
//! gambar WMS GetMap juga tidak disediakan; yang disediakan adalah
//! OGC API Features dan WFS GetCapabilities/GetFeature keluaran
//! GeoJSON untuk layer publik terverifikasi yang sama.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::neraca::{buat_xlsx, SelXlsx};
use crate::simamad::StatusKeberfungsian;
use crate::verifikasi::masuk_agregat_resmi;
use crate::Bbox;

// ---------------------------------------------------------------------------
// Layer publik terverifikasi
// ---------------------------------------------------------------------------

/// Layer geospasial yang boleh tampil ke publik dan masuk ekspor
/// GeoPackage terverifikasi. `sr` sengaja tidak ada: titik SR adalah
/// data pelanggan perorangan.
pub const LAYER_PUBLIK: [&str; 4] = ["aset", "pipa", "hidran_umum", "batas_desa"];

/// Judul tampilan layer publik.
pub fn judul_layer(layer: &str) -> Option<&'static str> {
    match layer {
        "aset" => Some("Aset SPAM non-SR"),
        "pipa" => Some("Jaringan pipa SPAM"),
        "hidran_umum" => Some("Hidran umum"),
        "batas_desa" => Some("Batas desa"),
        _ => None,
    }
}

/// True bila nama layer adalah layer publik yang dilayani OGC/WFS dan
/// ekspor GeoPackage. Nama dinormalisasi huruf kecil dan awalan ruang
/// nama WFS (`arsgis:aset`) diterima; selain itu ditolak, termasuk
/// `sr`, `pelanggan`, dan `info_paket`.
pub fn layer_publik_valid(nama: &str) -> Option<&'static str> {
    let bersih = nama.trim().to_ascii_lowercase();
    let tanpa_awalan = bersih.rsplit(':').next().unwrap_or(&bersih);
    LAYER_PUBLIK.iter().copied().find(|l| *l == tanpa_awalan)
}

/// Jenis fitur (`features.feature_type`) yang masuk satu layer publik.
/// `aset` adalah seluruh aset titik non-SR selain hidran umum; pipa dan
/// hidran umum layer sendiri. `batas_desa` bukan fitur jaringan.
pub fn jenis_untuk_layer(layer: &str) -> &'static [&'static str] {
    match layer {
        "pipa" => &["pipa"],
        "hidran_umum" => &["hidran_umum"],
        "aset" => &[
            "valve",
            "reservoir",
            "bronkaptering",
            "bak_penahan_tekanan",
            "menara_air",
            "intake",
            "pompa",
            "meter_induk",
            "tapping",
            "mata_air",
            "sumur_bor",
        ],
        _ => &[],
    }
}

/// Batas jumlah fitur per permintaan OGC/WFS.
pub const LIMIT_FITUR_MAKS: i64 = 1000;
pub const LIMIT_FITUR_BAWAAN: i64 = 100;

/// Parse parameter `limit`/`count` OGC/WFS: kosong berarti bawaan,
/// nilai di luar 1..=1000 dijepit, bukan angka ditolak.
pub fn parse_limit(nilai: Option<&str>) -> Result<i64, String> {
    match nilai.map(str::trim).filter(|s| !s.is_empty()) {
        None => Ok(LIMIT_FITUR_BAWAAN),
        Some(teks) => teks
            .parse::<i64>()
            .map(|n| n.clamp(1, LIMIT_FITUR_MAKS))
            .map_err(|_| format!("limit tidak valid: {teks}")),
    }
}

/// Parse parameter `offset`/`startIndex`: kosong berarti 0, negatif
/// dijepit ke 0, bukan angka ditolak.
pub fn parse_offset(nilai: Option<&str>) -> Result<i64, String> {
    match nilai.map(str::trim).filter(|s| !s.is_empty()) {
        None => Ok(0),
        Some(teks) => teks
            .parse::<i64>()
            .map(|n| n.max(0))
            .map_err(|_| format!("offset tidak valid: {teks}")),
    }
}

/// Parse parameter `bbox=w,s,e,n` OGC/WFS. Batas luas sama dengan
/// endpoint GeoJSON existing (maksimal 2 derajat per sisi, lihat
/// `Bbox::MAX_SPAN_DEG`) supaya satu permintaan tidak memuat seluruh
/// kabupaten tanpa batas.
pub fn parse_bbox(nilai: Option<&str>) -> Result<Option<Bbox>, String> {
    match nilai.map(str::trim).filter(|s| !s.is_empty()) {
        None => Ok(None),
        Some(teks) => Bbox::parse(teks).map(Some).map_err(|e| e.to_string()),
    }
}

fn xml_escape(teks: &str) -> String {
    teks.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

/// Dokumen WFS GetCapabilities (WFS 2.0.0) untuk layer publik
/// terverifikasi. Hanya operasi GetCapabilities dan GetFeature
/// keluaran GeoJSON yang diiklankan, sesuai yang benar-benar
/// dilayani; tidak ada WMS GetMap dan tidak ada layer SR.
pub fn wfs_get_capabilities(base_url: &str, metadata: &[MetadataLayer]) -> String {
    let mut layer_xml = String::new();
    for layer in LAYER_PUBLIK {
        let meta = metadata.iter().find(|m| m.kode == layer);
        let judul = meta
            .map(|m| m.judul.as_str())
            .unwrap_or_else(|| judul_layer(layer).unwrap_or(layer));
        let keterangan = meta
            .and_then(|m| m.keterangan.as_deref())
            .unwrap_or("Layer publik terverifikasi arsgis.");
        layer_xml.push_str(&format!(
            "    <FeatureType>\n      <Name>arsgis:{layer}</Name>\n      <Title>{}</Title>\n      <Abstract>{}</Abstract>\n      <DefaultCRS>urn:ogc:def:crs:EPSG::4326</DefaultCRS>\n      <OutputFormats><Format>application/json</Format></OutputFormats>\n    </FeatureType>\n",
            xml_escape(judul),
            xml_escape(keterangan),
        ));
    }
    let base = xml_escape(base_url.trim_end_matches('/'));
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
         <WFS_Capabilities xmlns=\"http://www.opengis.net/wfs/2.0\" xmlns:ows=\"http://www.opengis.net/ows/1.1\" xmlns:xlink=\"http://www.w3.org/1999/xlink\" version=\"2.0.0\">\n\
         \x20 <ows:ServiceIdentification>\n\
         \x20   <ows:Title>arsgis — Layanan fitur SPAM terverifikasi</ows:Title>\n\
         \x20   <ows:Abstract>Layer publik terverifikasi (aset non-SR, pipa, hidran umum, batas desa) dari arsgis, Arumanis Geographic Information System. Titik SR dan data pelanggan perorangan tidak dilayani. Keluaran GetFeature adalah GeoJSON; WMS GetMap tidak disediakan.</ows:Abstract>\n\
         \x20   <ows:ServiceType>WFS</ows:ServiceType>\n\
         \x20   <ows:ServiceTypeVersion>2.0.0</ows:ServiceTypeVersion>\n\
         \x20 </ows:ServiceIdentification>\n\
         \x20 <ows:OperationsMetadata>\n\
         \x20   <ows:Operation name=\"GetCapabilities\">\n\
         \x20     <ows:DCP><ows:HTTP><ows:Get xlink:href=\"{base}/api/v1/wfs\"/></ows:HTTP></ows:DCP>\n\
         \x20   </ows:Operation>\n\
         \x20   <ows:Operation name=\"GetFeature\">\n\
         \x20     <ows:DCP><ows:HTTP><ows:Get xlink:href=\"{base}/api/v1/wfs\"/></ows:HTTP></ows:DCP>\n\
         \x20     <ows:Parameter name=\"outputFormat\"><ows:AllowedValues><ows:Value>application/json</ows:Value></ows:AllowedValues></ows:Parameter>\n\
         \x20   </ows:Operation>\n\
         \x20 </ows:OperationsMetadata>\n\
         \x20 <FeatureTypeList>\n{layer_xml}  </FeatureTypeList>\n\
         </WFS_Capabilities>\n"
    )
}

/// Dokumen pengecualian OWS untuk permintaan WFS yang ditolak,
/// misalnya layer SR atau operasi yang tidak dilayani.
pub fn wfs_exception(kode: &str, pesan: &str) -> String {
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
         <ows:ExceptionReport xmlns:ows=\"http://www.opengis.net/ows/1.1\" version=\"2.0.0\">\n\
         \x20 <ows:Exception exceptionCode=\"{}\">\n\
         \x20   <ows:ExceptionText>{}</ows:ExceptionText>\n\
         \x20 </ows:Exception>\n\
         </ows:ExceptionReport>\n",
        xml_escape(kode),
        xml_escape(pesan),
    )
}

// ---------------------------------------------------------------------------
// Ekspor variabel SIMSPAM/SIMAMAD per sistem
// ---------------------------------------------------------------------------

/// Satu baris ekspor SIMSPAM/SIMAMAD: identitas sistem tahap 1, kinerja
/// triwulan terakhir, kualitas air terakhir, dan debit sumber.
/// Seluruhnya agregat per sistem; tidak ada kolom pelanggan perorangan.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct BarisEksporSimamad {
    pub network_id: i64,
    pub nama_sistem: String,
    pub kode_simspam: Option<String>,
    pub kode_kemendagri_desa: Option<String>,
    pub desa: Option<String>,
    pub kecamatan: Option<String>,
    pub bentuk_pengelola: Option<String>,
    pub dasar_pembentukan: Option<String>,
    pub tahun_pembentukan: Option<i64>,
    pub status_keaktifan: Option<String>,
    pub status_verifikasi: String,
    pub kinerja_tahun: Option<i64>,
    pub kinerja_triwulan: Option<i64>,
    pub sr_terpasang: Option<i64>,
    pub sr_mengalir: Option<i64>,
    pub hu_terpasang: Option<i64>,
    pub hu_mengalir: Option<i64>,
    pub ku_terpasang: Option<i64>,
    pub ku_mengalir: Option<i64>,
    pub kk_sr: Option<i64>,
    pub jiwa_sr: Option<i64>,
    pub kk_non_sr: Option<i64>,
    pub jiwa_non_sr: Option<i64>,
    pub kontinuitas_jam_per_hari: Option<f64>,
    pub status_keberfungsian: String,
    pub persen_keberfungsian: Option<f64>,
    pub jumlah_pembayar: Option<i64>,
    /// Agregat manual triwulan (data historis) dari kinerja terakhir.
    pub iuran_manual_rp: Option<i64>,
    pub biaya_om_manual_rp: Option<i64>,
    /// Periode turunan transaksional yang dipakai: periode kinerja
    /// terakhir bila ada transaksinya, selain itu periode transaksional
    /// terakhir. Kosong bila belum ada data transaksional.
    pub turunan_tahun: Option<i64>,
    pub turunan_triwulan: Option<i64>,
    pub iuran_transaksional_rp: Option<i64>,
    pub biaya_om_transaksional_rp: Option<i64>,
    pub pembayar_transaksional: Option<i64>,
    pub kualitas_tanggal: Option<String>,
    pub kualitas_hasil: Option<String>,
    pub kualitas_parameter_tidak_memenuhi: Option<String>,
    pub jumlah_sumber: i64,
    pub debit_hujan_total_lps: Option<f64>,
    pub debit_kemarau_total_lps: Option<f64>,
}

impl BarisEksporSimamad {
    /// Sumber angka iuran/biaya O/M pada baris ini, supaya pembaca
    /// ekspor tidak mencampur agregat manual historis dengan turunan
    /// keuangan transaksional.
    pub fn sumber_keuangan(&self) -> &'static str {
        let manual = self.iuran_manual_rp.is_some() || self.biaya_om_manual_rp.is_some();
        let transaksional =
            self.iuran_transaksional_rp.is_some() || self.biaya_om_transaksional_rp.is_some();
        match (manual, transaksional) {
            (true, true) => "manual_dan_transaksional",
            (true, false) => "manual",
            (false, true) => "transaksional",
            (false, false) => "belum_ada_data",
        }
    }
}

/// Kolom ekspor SIMAMAD, urutan sama untuk csv dan xlsx. Daftar tetap
/// ini yang menjamin tidak ada kolom pribadi (nama pelanggan, nomor
/// HP, NIK, alamat, RT/RW, nama pengurus) yang ikut terekspor.
pub const KOLOM_EKSPOR_SIMAMAD: [&str; 41] = [
    "network_id",
    "nama_sistem",
    "kode_simspam",
    "kode_kemendagri_desa",
    "desa",
    "kecamatan",
    "bentuk_pengelola",
    "dasar_pembentukan",
    "tahun_pembentukan",
    "status_keaktifan",
    "status_verifikasi",
    "kinerja_tahun",
    "kinerja_triwulan",
    "sr_terpasang",
    "sr_mengalir",
    "hu_terpasang",
    "hu_mengalir",
    "ku_terpasang",
    "ku_mengalir",
    "kk_sr",
    "jiwa_sr",
    "kk_non_sr",
    "jiwa_non_sr",
    "kontinuitas_jam_per_hari",
    "status_keberfungsian",
    "persen_keberfungsian",
    "jumlah_pembayar",
    "iuran_manual_rp",
    "biaya_om_manual_rp",
    "turunan_tahun",
    "turunan_triwulan",
    "iuran_transaksional_rp",
    "biaya_om_transaksional_rp",
    "pembayar_transaksional",
    "sumber_keuangan",
    "kualitas_air_tanggal",
    "kualitas_air_hasil",
    "kualitas_air_parameter_tidak_memenuhi",
    "jumlah_sumber_air",
    "debit_hujan_total_lps",
    "debit_kemarau_total_lps",
];

/// Indeks kolom numerik pada KOLOM_EKSPOR_SIMAMAD (ditulis sebagai
/// angka di xlsx, bukan teks).
const KOLOM_NUMERIK_SIMAMAD: [usize; 26] = [
    0, 8, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 25, 26, 27, 28, 29, 30, 31, 32, 33,
    38, 39,
];
// Catatan: indeks 40 (debit kemarau) ditangani terpisah di bawah agar
// daftar di atas tetap terbaca; lihat ekspor_simamad_xlsx.

fn teks(nilai: &Option<String>) -> String {
    nilai.clone().unwrap_or_default()
}

fn bilangan(nilai: Option<i64>) -> String {
    nilai.map(|n| n.to_string()).unwrap_or_default()
}

fn desimal(nilai: Option<f64>) -> String {
    match nilai {
        Some(v) => {
            let teks = format!("{v:.2}");
            teks.trim_end_matches('0').trim_end_matches('.').to_string()
        }
        None => String::new(),
    }
}

fn baris_ekspor_simamad(b: &BarisEksporSimamad) -> Vec<String> {
    vec![
        b.network_id.to_string(),
        b.nama_sistem.clone(),
        teks(&b.kode_simspam),
        teks(&b.kode_kemendagri_desa),
        teks(&b.desa),
        teks(&b.kecamatan),
        teks(&b.bentuk_pengelola),
        teks(&b.dasar_pembentukan),
        bilangan(b.tahun_pembentukan),
        teks(&b.status_keaktifan),
        b.status_verifikasi.clone(),
        bilangan(b.kinerja_tahun),
        bilangan(b.kinerja_triwulan),
        bilangan(b.sr_terpasang),
        bilangan(b.sr_mengalir),
        bilangan(b.hu_terpasang),
        bilangan(b.hu_mengalir),
        bilangan(b.ku_terpasang),
        bilangan(b.ku_mengalir),
        bilangan(b.kk_sr),
        bilangan(b.jiwa_sr),
        bilangan(b.kk_non_sr),
        bilangan(b.jiwa_non_sr),
        desimal(b.kontinuitas_jam_per_hari),
        b.status_keberfungsian.clone(),
        desimal(b.persen_keberfungsian),
        bilangan(b.jumlah_pembayar),
        bilangan(b.iuran_manual_rp),
        bilangan(b.biaya_om_manual_rp),
        bilangan(b.turunan_tahun),
        bilangan(b.turunan_triwulan),
        bilangan(b.iuran_transaksional_rp),
        bilangan(b.biaya_om_transaksional_rp),
        bilangan(b.pembayar_transaksional),
        b.sumber_keuangan().to_string(),
        teks(&b.kualitas_tanggal),
        teks(&b.kualitas_hasil),
        teks(&b.kualitas_parameter_tidak_memenuhi),
        b.jumlah_sumber.to_string(),
        desimal(b.debit_hujan_total_lps),
        desimal(b.debit_kemarau_total_lps),
    ]
}

/// Ekspor csv titik koma pola existing (BOM, kutip, anti-rumus dari
/// `keuangan::buat_csv`).
pub fn ekspor_simamad_csv(baris: &[BarisEksporSimamad]) -> String {
    let isi: Vec<Vec<String>> = baris.iter().map(baris_ekspor_simamad).collect();
    crate::keuangan::buat_csv(&KOLOM_EKSPOR_SIMAMAD, &isi)
}

/// Ekspor xlsx sungguhan satu lembar; kolom angka ditulis numerik.
pub fn ekspor_simamad_xlsx(baris: &[BarisEksporSimamad]) -> Vec<u8> {
    let isi: Vec<Vec<SelXlsx>> = baris
        .iter()
        .map(|b| {
            baris_ekspor_simamad(b)
                .into_iter()
                .enumerate()
                .map(|(i, nilai)| {
                    if KOLOM_NUMERIK_SIMAMAD.contains(&i) || i == 40 {
                        nilai
                            .parse::<f64>()
                            .map(SelXlsx::Angka)
                            .unwrap_or(SelXlsx::Kosong)
                    } else if nilai.is_empty() {
                        SelXlsx::Kosong
                    } else {
                        SelXlsx::Teks(nilai)
                    }
                })
                .collect()
        })
        .collect();
    buat_xlsx("SIMAMAD per sistem", &KOLOM_EKSPOR_SIMAMAD, &isi)
}

// ---------------------------------------------------------------------------
// Agregat publik (hanya terverifikasi, tanpa data pribadi)
// ---------------------------------------------------------------------------

/// Masukan agregat publik per sistem, dibaca pipa-store dari data
/// tahap 1-2. Agregat per sistem; tidak ada titik SR, nama pelanggan,
/// nomor HP, atau nama pengurus di struktur ini.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SistemAgregat {
    pub network_id: i64,
    pub nama_sistem: String,
    pub kode_simspam: Option<String>,
    pub kode_kemendagri_desa: Option<String>,
    pub desa: Option<String>,
    pub kecamatan: Option<String>,
    pub status_verifikasi: String,
    pub sr_terpasang: Option<i64>,
    pub sr_mengalir: Option<i64>,
    /// Jiwa SR + non-SR dari kinerja terakhir; kosong bila keduanya
    /// belum diisi (bukan nol karangan).
    pub jiwa_terlayani: Option<i64>,
    pub status_keberfungsian: String,
}

/// Rekap agregat satu cakupan wilayah dari sistem terverifikasi saja.
/// Sistem tanpa data SR/jiwa dihitung terpisah supaya total tidak
/// dibaca sebagai capaian penuh.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct RekapPublik {
    pub jumlah_sistem: i64,
    pub sr_terpasang: i64,
    pub sr_mengalir: i64,
    pub sistem_tanpa_data_sr: i64,
    pub jiwa_terlayani: i64,
    pub sistem_tanpa_data_jiwa: i64,
    pub berfungsi_baik: i64,
    pub berfungsi_sebagian: i64,
    pub tidak_berfungsi: i64,
    pub keberfungsian_belum_dinilai: i64,
}

fn rekap_publik<'a>(sistem: impl Iterator<Item = &'a SistemAgregat>) -> RekapPublik {
    let mut rekap = RekapPublik::default();
    for s in sistem {
        rekap.jumlah_sistem += 1;
        match (s.sr_terpasang, s.sr_mengalir) {
            (None, None) => rekap.sistem_tanpa_data_sr += 1,
            (terpasang, mengalir) => {
                rekap.sr_terpasang += terpasang.unwrap_or(0);
                rekap.sr_mengalir += mengalir.unwrap_or(0);
            }
        }
        match s.jiwa_terlayani {
            None => rekap.sistem_tanpa_data_jiwa += 1,
            Some(jiwa) => rekap.jiwa_terlayani += jiwa,
        }
        match s.status_keberfungsian.as_str() {
            "berfungsi_baik" => rekap.berfungsi_baik += 1,
            "berfungsi_sebagian" => rekap.berfungsi_sebagian += 1,
            "tidak_berfungsi" => rekap.tidak_berfungsi += 1,
            _ => rekap.keberfungsian_belum_dinilai += 1,
        }
    }
    rekap
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct AgregatKecamatan {
    pub kecamatan: String,
    pub rekap: RekapPublik,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct AgregatDesa {
    pub kecamatan: String,
    pub desa: String,
    pub kode_kemendagri_desa: Option<String>,
    pub rekap: RekapPublik,
}

/// Agregat publik lengkap: kabupaten, per kecamatan, per desa, dan per
/// sistem. Hanya sistem terverifikasi yang masuk; jumlah sistem yang
/// belum terverifikasi dilaporkan sebagai angka penanda saja, tanpa
/// rincian datanya.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct AgregatPublik {
    pub kabupaten: RekapPublik,
    pub per_kecamatan: Vec<AgregatKecamatan>,
    pub per_desa: Vec<AgregatDesa>,
    pub per_sistem: Vec<SistemAgregat>,
    pub jumlah_sistem_belum_terverifikasi: i64,
}

pub fn agregat_publik(sistem: &[SistemAgregat]) -> AgregatPublik {
    use std::collections::BTreeMap;
    let terverifikasi: Vec<&SistemAgregat> = sistem
        .iter()
        .filter(|s| masuk_agregat_resmi(&s.status_verifikasi))
        .collect();
    let belum = sistem.len() as i64 - terverifikasi.len() as i64;

    let mut per_kecamatan: BTreeMap<String, Vec<&SistemAgregat>> = BTreeMap::new();
    let mut per_desa: BTreeMap<(String, String), (Option<String>, Vec<&SistemAgregat>)> =
        BTreeMap::new();
    for s in &terverifikasi {
        let kecamatan = s
            .kecamatan
            .clone()
            .unwrap_or_else(|| "Belum tercatat".into());
        let desa = s.desa.clone().unwrap_or_else(|| "Belum tercatat".into());
        per_kecamatan.entry(kecamatan.clone()).or_default().push(s);
        let entri = per_desa
            .entry((kecamatan, desa))
            .or_insert_with(|| (s.kode_kemendagri_desa.clone(), Vec::new()));
        if entri.0.is_none() {
            entri.0 = s.kode_kemendagri_desa.clone();
        }
        entri.1.push(s);
    }

    AgregatPublik {
        kabupaten: rekap_publik(terverifikasi.iter().copied()),
        per_kecamatan: per_kecamatan
            .into_iter()
            .map(|(kecamatan, isi)| AgregatKecamatan {
                kecamatan,
                rekap: rekap_publik(isi.into_iter()),
            })
            .collect(),
        per_desa: per_desa
            .into_iter()
            .map(|((kecamatan, desa), (kode, isi))| AgregatDesa {
                kecamatan,
                desa,
                kode_kemendagri_desa: kode,
                rekap: rekap_publik(isi.into_iter()),
            })
            .collect(),
        per_sistem: terverifikasi.into_iter().cloned().collect(),
        jumlah_sistem_belum_terverifikasi: belum,
    }
}

/// Status keberfungsian dari kinerja terakhir, untuk dipakai pipa-store
/// saat menyusun baris ekspor dan agregat (ambang KAK tahap 1).
pub fn keberfungsian_dari_kinerja(
    sr_terpasang: Option<i64>,
    sr_mengalir: Option<i64>,
    hu_terpasang: Option<i64>,
    hu_mengalir: Option<i64>,
    ku_terpasang: Option<i64>,
    ku_mengalir: Option<i64>,
) -> (StatusKeberfungsian, Option<f64>) {
    match crate::simamad::dasar_keberfungsian(
        sr_terpasang,
        sr_mengalir,
        hu_terpasang,
        hu_mengalir,
        ku_terpasang,
        ku_mengalir,
    ) {
        Some((mengalir, terpasang, _)) => (
            crate::simamad::status_keberfungsian(mengalir, terpasang),
            crate::simamad::persen_keberfungsian(mengalir, terpasang),
        ),
        None => (StatusKeberfungsian::BelumDinilai, None),
    }
}

// ---------------------------------------------------------------------------
// Metadata per layer
// ---------------------------------------------------------------------------

/// Metadata satu layer/ekspor: sumber, tanggal pemutakhiran
/// (`diperbarui_pada`), penanggung jawab, lisensi, dan atribusi.
/// Disimpan di tabel `metadata_layer` (migrasi 0038) dengan seed layer
/// publik dan ekspor; layer publik dapat dibaca tanpa login, perubahan
/// hanya admin.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct MetadataLayer {
    pub kode: String,
    pub judul: String,
    pub keterangan: Option<String>,
    pub sumber: String,
    pub penanggung_jawab: String,
    pub lisensi: String,
    pub atribusi: String,
    pub publik: bool,
    pub diperbarui_oleh: String,
    pub diperbarui_pada: String,
}

/// Isian perubahan metadata oleh admin.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct MetadataMasukan {
    pub judul: Option<String>,
    pub keterangan: Option<String>,
    pub sumber: Option<String>,
    pub penanggung_jawab: Option<String>,
    pub lisensi: Option<String>,
    pub atribusi: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct MetadataIsian {
    pub judul: String,
    pub keterangan: Option<String>,
    pub sumber: String,
    pub penanggung_jawab: String,
    pub lisensi: String,
    pub atribusi: String,
}

fn wajib(nama: &str, nilai: &Option<String>, maks: usize) -> Result<String, String> {
    let teks = nilai.as_deref().map(str::trim).unwrap_or_default();
    if teks.is_empty() {
        return Err(format!("{nama} wajib diisi"));
    }
    if teks.chars().count() > maks {
        return Err(format!("{nama} maksimal {maks} karakter"));
    }
    Ok(teks.to_string())
}

impl MetadataMasukan {
    pub fn validasi(&self) -> Result<MetadataIsian, String> {
        let keterangan = self
            .keterangan
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        if let Some(k) = &keterangan {
            if k.chars().count() > 2000 {
                return Err("keterangan maksimal 2000 karakter".into());
            }
        }
        Ok(MetadataIsian {
            judul: wajib("judul", &self.judul, 200)?,
            keterangan,
            sumber: wajib("sumber", &self.sumber, 500)?,
            penanggung_jawab: wajib("penanggung jawab", &self.penanggung_jawab, 500)?,
            lisensi: wajib("lisensi", &self.lisensi, 500)?,
            atribusi: wajib("atribusi", &self.atribusi, 500)?,
        })
    }
}

/// Seed metadata layer (migrasi 0038 menulis baris yang sama):
/// (kode, judul, publik). Empat layer publik sama persis dengan
/// LAYER_PUBLIK; dua baris ekspor tidak publik. Tidak ada baris `sr`.
pub const SEED_METADATA: [(&str, &str, bool); 6] = [
    ("aset", "Aset SPAM non-SR", true),
    ("pipa", "Jaringan pipa SPAM", true),
    ("hidran_umum", "Hidran umum", true),
    ("batas_desa", "Batas desa", true),
    (
        "ekspor_simamad",
        "Ekspor variabel SIMSPAM/SIMAMAD per sistem",
        false,
    ),
    (
        "ekspor_geopackage",
        "Ekspor GeoPackage layer terverifikasi",
        false,
    ),
];

// ---------------------------------------------------------------------------
// Pembatasan laju endpoint publik
// ---------------------------------------------------------------------------

/// Bawaan pembatasan laju endpoint publik: 120 permintaan per menit
/// per IP. Cukup longgar untuk pemakaian wajar (termasuk klien GIS
/// yang memuat beberapa layer), menahan penyalahgunaan kasar.
pub const BATAS_PUBLIK_PER_MENIT: usize = 120;
pub const JENDELA_PUBLIK: Duration = Duration::from_secs(60);

/// Pembatas laju in-memory per kunci (IP klien), jendela geser.
/// Batasnya jujur: per proses server, hilang saat restart, dan tidak
/// terbagi antar replika; cukup sebagai penahan penyalahgunaan
/// endpoint publik, bukan batas keamanan. Kunci IP ditentukan
/// pipa-api (header proxy tepercaya lalu alamat soket).
#[derive(Debug)]
pub struct PembatasLaju {
    maks: usize,
    jendela: Duration,
    catatan: Mutex<HashMap<String, Vec<Instant>>>,
}

impl Default for PembatasLaju {
    fn default() -> Self {
        Self::baru(BATAS_PUBLIK_PER_MENIT, JENDELA_PUBLIK)
    }
}

impl PembatasLaju {
    pub fn baru(maks: usize, jendela: Duration) -> Self {
        Self {
            maks: maks.max(1),
            jendela,
            catatan: Mutex::new(HashMap::new()),
        }
    }

    /// Catat satu permintaan pada waktu `kini`. Ok bila di bawah batas;
    /// Err berisi lama tunggu sampai permintaan tertua keluar jendela
    /// (untuk header Retry-After).
    pub fn periksa(&self, kunci: &str, kini: Instant) -> Result<(), Duration> {
        let mut peta = self.catatan.lock().unwrap_or_else(|e| e.into_inner());
        // Jaga peta tidak tumbuh tanpa batas oleh IP sekali lewat.
        if peta.len() > 10_000 {
            peta.retain(|_, daftar| {
                daftar.retain(|t| kini.duration_since(*t) < self.jendela);
                !daftar.is_empty()
            });
        }
        let daftar = peta.entry(kunci.to_string()).or_default();
        daftar.retain(|t| kini.duration_since(*t) < self.jendela);
        if daftar.len() >= self.maks {
            let tertua = daftar[0];
            let tunggu = self
                .jendela
                .checked_sub(kini.duration_since(tertua))
                .unwrap_or(Duration::from_secs(1));
            return Err(tunggu.max(Duration::from_secs(1)));
        }
        daftar.push(kini);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn baris_contoh() -> BarisEksporSimamad {
        BarisEksporSimamad {
            network_id: 7,
            nama_sistem: "SPAM Desa Contoh".into(),
            kode_simspam: Some("SIMSPAM-001".into()),
            kode_kemendagri_desa: Some("32.03.09.2009".into()),
            desa: Some("Babakansari".into()),
            kecamatan: Some("Sukaluyu".into()),
            bentuk_pengelola: Some("kpspam".into()),
            dasar_pembentukan: Some("SK Kepala Desa".into()),
            tahun_pembentukan: Some(2019),
            status_keaktifan: Some("aktif".into()),
            status_verifikasi: "terverifikasi".into(),
            kinerja_tahun: Some(2026),
            kinerja_triwulan: Some(4),
            sr_terpasang: Some(300),
            sr_mengalir: Some(270),
            hu_terpasang: Some(5),
            hu_mengalir: Some(5),
            ku_terpasang: Some(2),
            ku_mengalir: Some(1),
            kk_sr: Some(290),
            jiwa_sr: Some(1160),
            kk_non_sr: Some(40),
            jiwa_non_sr: Some(160),
            kontinuitas_jam_per_hari: Some(18.5),
            status_keberfungsian: "berfungsi_baik".into(),
            persen_keberfungsian: Some(90.0),
            jumlah_pembayar: Some(260),
            iuran_manual_rp: None,
            biaya_om_manual_rp: None,
            turunan_tahun: Some(2026),
            turunan_triwulan: Some(4),
            iuran_transaksional_rp: Some(12_000_000),
            biaya_om_transaksional_rp: Some(3_500_000),
            pembayar_transaksional: Some(255),
            kualitas_tanggal: Some("2026-11-02".into()),
            kualitas_hasil: Some("memenuhi".into()),
            kualitas_parameter_tidak_memenuhi: None,
            jumlah_sumber: 2,
            debit_hujan_total_lps: Some(9.5),
            debit_kemarau_total_lps: Some(6.25),
        }
    }

    #[test]
    fn ekspor_simamad_tidak_memuat_kolom_pribadi() {
        // Kolom pribadi yang tidak boleh pernah ikut ekspor/agregat.
        for terlarang in [
            "nama_pelanggan",
            "pelanggan",
            "no_hp",
            "nomor_hp",
            "telepon",
            "nik",
            "alamat",
            "rt",
            "rw",
            "nama_pengurus",
            "pengurus",
            "nomor_meter",
            "titik_sr",
        ] {
            assert!(
                !KOLOM_EKSPOR_SIMAMAD.contains(&terlarang),
                "kolom {terlarang} tidak boleh ada di ekspor SIMAMAD"
            );
        }
        let csv = ekspor_simamad_csv(&[baris_contoh()]);
        let header = csv.lines().next().unwrap_or_default();
        for terlarang in ["pelanggan", "no_hp", "nik", "pengurus"] {
            assert!(!header.contains(terlarang), "header csv memuat {terlarang}");
        }
        // Isi pokok tetap terbawa: identitas, kinerja, sumber keuangan.
        assert!(csv.contains("SIMSPAM-001"));
        assert!(csv.contains("32.03.09.2009"));
        assert!(csv.contains("transaksional"));
        assert!(csv.contains("terverifikasi"));
    }

    #[test]
    fn ekspor_simamad_xlsx_berkas_zip_dan_sumber_keuangan_jelas() {
        let xlsx = ekspor_simamad_xlsx(&[baris_contoh()]);
        assert!(
            xlsx.starts_with(b"PK\x03\x04"),
            "xlsx adalah zip Office Open XML"
        );
        let teks = String::from_utf8_lossy(&xlsx);
        assert!(teks.contains("kode_simspam"));
        assert!(teks.contains("sumber_keuangan"));
        assert!(teks.contains(crate::disclaimer::DISCLAIMER_LAPORAN));
        assert_eq!(teks.matches("<oddFooter>").count(), 2);

        let mut manual = baris_contoh();
        manual.iuran_manual_rp = Some(1_000_000);
        assert_eq!(manual.sumber_keuangan(), "manual_dan_transaksional");
        manual.iuran_transaksional_rp = None;
        manual.biaya_om_transaksional_rp = None;
        assert_eq!(manual.sumber_keuangan(), "manual");
        manual.iuran_manual_rp = None;
        assert_eq!(manual.sumber_keuangan(), "belum_ada_data");
    }

    fn sistem(id: i64, status: &str, sr: Option<(i64, i64)>, jiwa: Option<i64>) -> SistemAgregat {
        SistemAgregat {
            network_id: id,
            nama_sistem: format!("Sistem {id}"),
            kode_simspam: None,
            kode_kemendagri_desa: Some("32.03.09.2009".into()),
            desa: Some("Babakansari".into()),
            kecamatan: Some("Sukaluyu".into()),
            status_verifikasi: status.into(),
            sr_terpasang: sr.map(|s| s.0),
            sr_mengalir: sr.map(|s| s.1),
            jiwa_terlayani: jiwa,
            status_keberfungsian: "berfungsi_baik".into(),
        }
    }

    #[test]
    fn agregat_publik_hanya_terverifikasi() {
        let daftar = vec![
            sistem(1, "terverifikasi", Some((300, 270)), Some(1320)),
            sistem(2, "draf", Some((999, 999)), Some(9999)),
            sistem(3, "diajukan", Some((888, 888)), Some(8888)),
            sistem(4, "perlu_perbaikan", Some((777, 777)), Some(7777)),
            sistem(5, "terverifikasi", None, None),
        ];
        let agregat = agregat_publik(&daftar);
        assert_eq!(agregat.kabupaten.jumlah_sistem, 2);
        assert_eq!(agregat.kabupaten.sr_terpasang, 300);
        assert_eq!(agregat.kabupaten.sr_mengalir, 270);
        assert_eq!(agregat.kabupaten.jiwa_terlayani, 1320);
        assert_eq!(agregat.kabupaten.sistem_tanpa_data_sr, 1);
        assert_eq!(agregat.kabupaten.sistem_tanpa_data_jiwa, 1);
        assert_eq!(agregat.jumlah_sistem_belum_terverifikasi, 3);
        assert_eq!(agregat.per_sistem.len(), 2);
        assert!(agregat
            .per_sistem
            .iter()
            .all(|s| s.status_verifikasi == "terverifikasi"));
        assert_eq!(agregat.per_kecamatan.len(), 1);
        assert_eq!(agregat.per_desa.len(), 1);
        assert_eq!(agregat.per_desa[0].rekap.jumlah_sistem, 2);
    }

    #[test]
    fn layer_publik_menolak_sr_dan_layer_lain() {
        for sah in [
            "aset",
            "pipa",
            "hidran_umum",
            "batas_desa",
            "arsgis:pipa",
            " PIPA ",
        ] {
            assert!(layer_publik_valid(sah).is_some(), "{sah}");
        }
        for tolak in ["sr", "arsgis:sr", "pelanggan", "info_paket", "", "features"] {
            assert!(layer_publik_valid(tolak).is_none(), "{tolak}");
        }
        // Jenis aset layer publik tidak memuat sr.
        for layer in LAYER_PUBLIK {
            assert!(!jenis_untuk_layer(layer).contains(&"sr"), "{layer}");
        }
    }

    #[test]
    fn wfs_capabilities_hanya_layer_publik_tanpa_sr_dan_wms() {
        let xml = wfs_get_capabilities("https://arsgis.cianjur.space", &[]);
        for layer in LAYER_PUBLIK {
            assert!(xml.contains(&format!("arsgis:{layer}")), "{layer}");
        }
        assert!(!xml.contains("arsgis:sr"));
        assert!(xml.contains("GetFeature"));
        assert!(xml.contains("application/json"));
        // WMS GetMap dinyatakan tidak disediakan, bukan diiklankan.
        assert!(xml.contains("WMS GetMap tidak disediakan"));
        let pengecualian = wfs_exception("InvalidParameterValue", "layer sr tidak dilayani");
        assert!(pengecualian.contains("ExceptionReport"));
    }

    #[test]
    fn parse_limit_offset_bbox_ogc() {
        assert_eq!(parse_limit(None).unwrap(), LIMIT_FITUR_BAWAAN);
        assert_eq!(parse_limit(Some("10")).unwrap(), 10);
        assert_eq!(parse_limit(Some("99999")).unwrap(), LIMIT_FITUR_MAKS);
        assert_eq!(parse_limit(Some("0")).unwrap(), 1);
        assert!(parse_limit(Some("abc")).is_err());
        assert_eq!(parse_offset(None).unwrap(), 0);
        assert_eq!(parse_offset(Some("-5")).unwrap(), 0);
        assert!(parse_offset(Some("x")).is_err());
        assert!(parse_bbox(None).unwrap().is_none());
        let bbox = parse_bbox(Some("107.0,-6.9,107.2,-6.7")).unwrap().unwrap();
        assert_eq!(bbox.west, 107.0);
        // Bbox selebar kabupaten lebih dari batas existing ditolak.
        assert!(parse_bbox(Some("105.9,-7.5,108.0,-6.0")).is_err());
        assert!(parse_bbox(Some("bukan,bbox")).is_err());
    }

    #[test]
    fn metadata_seed_dan_validasi() {
        let publik: Vec<&str> = SEED_METADATA
            .iter()
            .filter(|(_, _, publik)| *publik)
            .map(|(kode, _, _)| *kode)
            .collect();
        assert_eq!(publik, LAYER_PUBLIK.to_vec());
        assert!(!SEED_METADATA.iter().any(|(kode, _, _)| *kode == "sr"));

        let kosong = MetadataMasukan::default();
        assert!(kosong.validasi().is_err());
        let lengkap = MetadataMasukan {
            judul: Some(" Jaringan pipa SPAM ".into()),
            keterangan: Some("  ".into()),
            sumber: Some("Data terverifikasi arsgis".into()),
            penanggung_jawab: Some("Bidang AMS".into()),
            lisensi: Some("Mengikuti kewenangan instansi terkait".into()),
            atribusi: Some("arumanis".into()),
        };
        let isian = lengkap.validasi().unwrap();
        assert_eq!(isian.judul, "Jaringan pipa SPAM");
        assert_eq!(isian.keterangan, None);
    }

    #[test]
    fn pembatas_laju_menolak_melebihi_batas_lalu_pulih() {
        let pembatas = PembatasLaju::baru(3, Duration::from_secs(60));
        let awal = Instant::now();
        for _ in 0..3 {
            assert!(pembatas.periksa("1.2.3.4", awal).is_ok());
        }
        let tunggu = pembatas.periksa("1.2.3.4", awal).unwrap_err();
        assert!(tunggu <= Duration::from_secs(60) && tunggu >= Duration::from_secs(1));
        // IP lain tidak ikut terbatas.
        assert!(pembatas.periksa("5.6.7.8", awal).is_ok());
        // Sesudah jendela lewat, permintaan diterima lagi.
        assert!(pembatas
            .periksa("1.2.3.4", awal + Duration::from_secs(61))
            .is_ok());
    }
}
