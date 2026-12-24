//! Keluaran dan kesiapan serah terima (penyesuaian KAK Database SPAM
//! Perdesaan 2027 tahap 6; acuan Bagian 6.1, 11, 12): dasbor publik
//! agregat, profil desa/sistem, album peta A3, layer cakupan layanan
//! Perumdam, dan unduh peta untuk pengguna berwenang.
//!
//! Batasan yang ditegakkan di modul ini:
//! - Profil dan album hanya memuat agregat; titik SR hanya sebagai
//!   jumlah agregat, nama pelanggan/nomor HP/nama pengurus tidak pernah
//!   masuk struktur keluaran (daftar field tetap dan diuji).
//! - Impor cakupan Perumdam hanya geometri Polygon/MultiPolygon yang
//!   tervalidasi (cincin tertutup, koordinat dalam rentang WGS84,
//!   batas jumlah fitur, titik sudut, dan ukuran berkas).
//! - Unduh peta hanya peran internal pengelola data (editor, admin,
//!   kpspam unit tugas); titik SR hanya bila peran memang boleh membaca
//!   data pelanggan dan memilih menyertakannya secara eksplisit.
//!
//! Peta pada album dan unduhan adalah peta vektor skematik yang
//! digambar klien dari geometri GeoJSON, tanpa basemap raster; server
//! tidak me-render gambar peta. Keterbatasan itu dinyatakan di UI,
//! dokumen keluaran, dan README.

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use crate::interop::SistemAgregat;
use crate::verifikasi::masuk_agregat_resmi;
use crate::{Izin, Role};

// ---------------------------------------------------------------------------
// Layer cakupan layanan Perumdam: validasi impor GeoJSON
// ---------------------------------------------------------------------------

/// Batas jumlah fitur per unggahan cakupan Perumdam.
pub const PERUMDAM_FITUR_MAKS: usize = 500;
/// Batas total titik sudut seluruh fitur per unggahan.
pub const PERUMDAM_TITIK_MAKS: usize = 200_000;
/// Batas ukuran GeoJSON terserialisasi per unggahan (5 MB).
pub const PERUMDAM_UKURAN_MAKS: usize = 5 * 1024 * 1024;

/// Satu wilayah cakupan Perumdam hasil validasi, siap disimpan.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct WilayahPerumdam {
    pub nama_wilayah: String,
    /// Geometri GeoJSON Polygon atau MultiPolygon apa adanya.
    pub geometri: Value,
    /// Luas pendekatan km² (proyeksi ekuirektangular setempat; cukup
    /// untuk ringkasan cakupan, bukan pengukuran kadastral).
    pub luas_km2: f64,
    pub jumlah_titik: usize,
}

/// Pratinjau impor Perumdam: hasil validasi tanpa menyimpan.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PratinjauPerumdam {
    pub jumlah_fitur: usize,
    pub jumlah_titik: usize,
    pub total_luas_km2: f64,
    pub nama_wilayah: Vec<String>,
    pub peringatan: Vec<String>,
}

/// Isian impor cakupan Perumdam dari admin.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct ImporPerumdamMasukan {
    pub sumber: Option<String>,
    /// Tanggal data format YYYY-MM-DD.
    pub tanggal_data: Option<String>,
    pub catatan: Option<String>,
    /// GeoJSON FeatureCollection (atau satu Feature).
    pub geojson: Option<Value>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ImporPerumdamIsian {
    pub sumber: String,
    pub tanggal_data: String,
    pub catatan: Option<String>,
    pub wilayah: Vec<WilayahPerumdam>,
    pub pratinjau: PratinjauPerumdam,
}

fn teks_wajib(nama: &str, nilai: &Option<String>, maks: usize) -> Result<String, String> {
    let teks = nilai.as_deref().map(str::trim).unwrap_or_default();
    if teks.is_empty() {
        return Err(format!("{nama} wajib diisi"));
    }
    if teks.chars().count() > maks {
        return Err(format!("{nama} maksimal {maks} karakter"));
    }
    Ok(teks.to_string())
}

fn tanggal_valid(teks: &str) -> bool {
    let bagian: Vec<&str> = teks.split('-').collect();
    if bagian.len() != 3 {
        return false;
    }
    let (Ok(tahun), Ok(bulan), Ok(hari)) = (
        bagian[0].parse::<i64>(),
        bagian[1].parse::<u32>(),
        bagian[2].parse::<u32>(),
    ) else {
        return false;
    };
    if !(1900..=2100).contains(&tahun) || !(1..=12).contains(&bulan) {
        return false;
    }
    let kabisat = (tahun % 4 == 0 && tahun % 100 != 0) || tahun % 400 == 0;
    let maks_hari = match bulan {
        2 if kabisat => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    };
    (1..=maks_hari).contains(&hari)
}

/// Satu posisi [lng, lat] valid WGS84.
fn posisi_valid(nilai: &Value) -> Option<(f64, f64)> {
    let arr = nilai.as_array()?;
    if arr.len() < 2 {
        return None;
    }
    let lng = arr[0].as_f64()?;
    let lat = arr[1].as_f64()?;
    if !lng.is_finite()
        || !lat.is_finite()
        || !(-180.0..=180.0).contains(&lng)
        || !(-90.0..=90.0).contains(&lat)
    {
        return None;
    }
    Some((lng, lat))
}

/// Validasi satu cincin poligon dan hitung luas pendekatan km²-nya.
/// Cincin harus tertutup (titik awal = titik akhir) dan minimal 4 posisi.
fn luas_cincin_km2(cincin: &Value) -> Result<(f64, usize), String> {
    let titik = cincin
        .as_array()
        .ok_or_else(|| "cincin poligon harus berupa array koordinat".to_string())?;
    if titik.len() < 4 {
        return Err("cincin poligon minimal 4 posisi (termasuk titik penutup)".into());
    }
    let mut posisi: Vec<(f64, f64)> = Vec::with_capacity(titik.len());
    for p in titik {
        posisi.push(posisi_valid(p).ok_or_else(|| {
            "koordinat poligon tidak valid atau di luar rentang WGS84".to_string()
        })?);
    }
    if posisi.first() != posisi.last() {
        return Err(
            "cincin poligon tidak tertutup (titik awal harus sama dengan titik akhir)".into(),
        );
    }
    // Luas pendekatan: shoelace pada proyeksi ekuirektangular setempat
    // (x diskalakan cos lintang rata-rata). Jujur sebagai pendekatan
    // ringkasan, bukan luas resmi hasil pengukuran.
    let lat_rata = posisi.iter().map(|p| p.1).sum::<f64>() / posisi.len() as f64;
    let km_per_derajat = 111.32_f64;
    let skala_x = km_per_derajat * lat_rata.to_radians().cos();
    let mut dua_luas = 0.0;
    for pasangan in posisi.windows(2) {
        let (x1, y1) = (pasangan[0].0 * skala_x, pasangan[0].1 * km_per_derajat);
        let (x2, y2) = (pasangan[1].0 * skala_x, pasangan[1].1 * km_per_derajat);
        dua_luas += x1 * y2 - x2 * y1;
    }
    Ok(((dua_luas / 2.0).abs(), posisi.len()))
}

/// Validasi satu geometri Polygon/MultiPolygon; mengembalikan
/// (luas pendekatan km², jumlah titik sudut). Lubang (cincin dalam)
/// mengurangi luas.
fn validasi_geometri_poligon(geometri: &Value) -> Result<(f64, usize), String> {
    let jenis = geometri
        .get("type")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let koordinat = geometri
        .get("coordinates")
        .ok_or_else(|| "geometri tanpa coordinates".to_string())?;
    let poligon_list: Vec<&Value> = match jenis {
        "Polygon" => vec![koordinat],
        "MultiPolygon" => koordinat
            .as_array()
            .ok_or_else(|| "coordinates MultiPolygon harus berupa array poligon".to_string())?
            .iter()
            .collect(),
        lain => {
            return Err(format!(
                "jenis geometri {lain} tidak diterima; cakupan Perumdam harus Polygon atau MultiPolygon"
            ))
        }
    };
    if poligon_list.is_empty() {
        return Err("geometri poligon kosong".into());
    }
    let mut total_luas = 0.0;
    let mut total_titik = 0usize;
    for poligon in poligon_list {
        let cincin_list = poligon
            .as_array()
            .ok_or_else(|| "coordinates poligon harus berupa array cincin".to_string())?;
        if cincin_list.is_empty() {
            return Err("poligon tanpa cincin luar".into());
        }
        for (i, cincin) in cincin_list.iter().enumerate() {
            let (luas, titik) = luas_cincin_km2(cincin)?;
            total_titik += titik;
            if i == 0 {
                total_luas += luas;
            } else {
                total_luas -= luas;
            }
        }
    }
    if total_luas <= 0.0 {
        return Err("luas poligon nol atau negatif; periksa cincin luar dan lubangnya".into());
    }
    Ok((total_luas, total_titik))
}

fn nama_dari_properti(properties: Option<&Map<String, Value>>) -> Option<String> {
    let props = properties?;
    for kunci in ["nama_wilayah", "nama", "wilayah", "name"] {
        if let Some(teks) = props.get(kunci).and_then(Value::as_str) {
            let bersih = teks.trim();
            if !bersih.is_empty() {
                return Some(bersih.chars().take(200).collect());
            }
        }
    }
    None
}

impl ImporPerumdamMasukan {
    /// Validasi penuh impor (dipakai pratinjau dan simpan, supaya yang
    /// dipratinjau persis yang disimpan).
    pub fn validasi(&self) -> Result<ImporPerumdamIsian, String> {
        let sumber = teks_wajib("sumber", &self.sumber, 500)?;
        let tanggal_data = teks_wajib("tanggal data", &self.tanggal_data, 10)?;
        if !tanggal_valid(&tanggal_data) {
            return Err("tanggal data harus format YYYY-MM-DD yang valid".into());
        }
        let catatan = self
            .catatan
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        if let Some(c) = &catatan {
            if c.chars().count() > 2000 {
                return Err("catatan maksimal 2000 karakter".into());
            }
        }
        let geojson = self
            .geojson
            .as_ref()
            .ok_or_else(|| "berkas GeoJSON wajib disertakan".to_string())?;
        let ukuran = serde_json::to_string(geojson)
            .map(|s| s.len())
            .unwrap_or(usize::MAX);
        if ukuran > PERUMDAM_UKURAN_MAKS {
            return Err(format!(
                "ukuran GeoJSON {ukuran} byte melebihi batas {} byte",
                PERUMDAM_UKURAN_MAKS
            ));
        }
        let fitur_list: Vec<&Value> = match geojson.get("type").and_then(Value::as_str) {
            Some("FeatureCollection") => geojson
                .get("features")
                .and_then(Value::as_array)
                .ok_or_else(|| "FeatureCollection tanpa array features".to_string())?
                .iter()
                .collect(),
            Some("Feature") => vec![geojson],
            _ => {
                return Err(
                    "GeoJSON harus FeatureCollection atau Feature berisi poligon cakupan".into(),
                )
            }
        };
        if fitur_list.is_empty() {
            return Err("GeoJSON tidak memuat fitur cakupan".into());
        }
        if fitur_list.len() > PERUMDAM_FITUR_MAKS {
            return Err(format!(
                "jumlah fitur {} melebihi batas {} fitur per unggahan",
                fitur_list.len(),
                PERUMDAM_FITUR_MAKS
            ));
        }
        let mut wilayah = Vec::with_capacity(fitur_list.len());
        let mut total_titik = 0usize;
        let mut peringatan = Vec::new();
        for (i, fitur) in fitur_list.iter().enumerate() {
            let nomor = i + 1;
            if fitur.get("type").and_then(Value::as_str) != Some("Feature") {
                return Err(format!("fitur ke-{nomor} bukan GeoJSON Feature"));
            }
            let geometri = fitur
                .get("geometry")
                .filter(|g| !g.is_null())
                .ok_or_else(|| format!("fitur ke-{nomor} tanpa geometri"))?;
            let (luas_km2, jumlah_titik) = validasi_geometri_poligon(geometri)
                .map_err(|e| format!("fitur ke-{nomor}: {e}"))?;
            total_titik += jumlah_titik;
            if total_titik > PERUMDAM_TITIK_MAKS {
                return Err(format!(
                    "total titik sudut melebihi batas {} per unggahan",
                    PERUMDAM_TITIK_MAKS
                ));
            }
            let nama_wilayah = nama_dari_properti(
                fitur.get("properties").and_then(Value::as_object),
            )
            .ok_or_else(|| {
                format!(
                    "fitur ke-{nomor} tanpa nama wilayah (properties.nama_wilayah atau properties.nama)"
                )
            })?;
            if luas_km2 < 0.001 {
                peringatan.push(format!(
                    "wilayah {nama_wilayah} luasnya sangat kecil ({luas_km2:.4} km²); periksa satuan koordinat"
                ));
            }
            wilayah.push(WilayahPerumdam {
                nama_wilayah,
                geometri: geometri.clone(),
                luas_km2,
                jumlah_titik,
            });
        }
        let pratinjau = PratinjauPerumdam {
            jumlah_fitur: wilayah.len(),
            jumlah_titik: total_titik,
            total_luas_km2: wilayah.iter().map(|w| w.luas_km2).sum(),
            nama_wilayah: wilayah.iter().map(|w| w.nama_wilayah.clone()).collect(),
            peringatan,
        };
        Ok(ImporPerumdamIsian {
            sumber,
            tanggal_data,
            catatan,
            wilayah,
            pratinjau,
        })
    }
}

/// Ringkasan cakupan Perumdam untuk dasbor internal dan publik agregat.
/// Kosong berarti belum ada impor admin; tidak ada data awal karangan.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct RingkasanPerumdam {
    pub jumlah_wilayah: i64,
    pub total_luas_km2: f64,
    pub sumber_terakhir: Option<String>,
    pub tanggal_data_terakhir: Option<String>,
}

// ---------------------------------------------------------------------------
// Profil desa/sistem dan album peta: agregat saja
// ---------------------------------------------------------------------------

/// Satu sistem pada profil desa/sistem. Seluruhnya agregat per sistem;
/// tidak ada titik SR, nama pelanggan, nomor HP, atau nama pengurus.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SistemProfil {
    pub network_id: i64,
    pub nama_sistem: String,
    pub kode_simspam: Option<String>,
    pub desa: Option<String>,
    pub kecamatan: Option<String>,
    pub bentuk_pengelola: Option<String>,
    pub status_keaktifan: Option<String>,
    pub status_verifikasi: String,
    pub kinerja_tahun: Option<i64>,
    pub kinerja_triwulan: Option<i64>,
    pub sr_terpasang: Option<i64>,
    pub sr_mengalir: Option<i64>,
    pub hu_terpasang: Option<i64>,
    pub hu_mengalir: Option<i64>,
    pub jiwa_terlayani: Option<i64>,
    pub kontinuitas_jam_per_hari: Option<f64>,
    pub status_keberfungsian: String,
    pub persen_keberfungsian: Option<f64>,
    pub kualitas_hasil: Option<String>,
    pub debit_kemarau_total_lps: Option<f64>,
    /// Neraca ringkas bila dapat dihitung (tahap 4); kosong beserta
    /// alasannya bila data belum cukup, bukan angka karangan.
    pub neraca_status: Option<String>,
    pub neraca_sisa_lps: Option<f64>,
    pub neraca_potensi_tambah_sr: Option<i64>,
    pub neraca_alasan: Vec<String>,
}

/// Profil satu desa atau satu sistem, siap dirender PDF di klien.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ProfilWilayah {
    /// desa | sistem
    pub jenis: String,
    pub judul: String,
    pub kecamatan: Option<String>,
    pub desa: Option<String>,
    /// True untuk profil publik (hanya data terverifikasi).
    pub publik: bool,
    pub sistem: Vec<SistemProfil>,
    pub jumlah_sistem: i64,
    pub sr_terpasang: i64,
    pub sr_mengalir: i64,
    pub jiwa_terlayani: i64,
    pub sistem_tanpa_data_sr: i64,
    pub sistem_tanpa_data_jiwa: i64,
    /// Tanggal cetak diisi klien saat PDF dibuat; server mengisi
    /// tanggal data ini dibuat (YYYY-MM-DD).
    pub tanggal_data: String,
    pub atribusi: String,
}

pub const ATRIBUSI_KELUARAN: &str =
    "arumanis — arumanis Geographic Information System (arsgis); data mengikuti kewenangan instansi terkait";

/// Saring daftar sistem untuk profil publik: hanya terverifikasi.
/// Profil internal memakai seluruh sistem dalam scope pemanggil dan
/// status verifikasinya tertulis per sistem.
pub fn saring_sistem_profil(sistem: Vec<SistemProfil>, publik: bool) -> Vec<SistemProfil> {
    if publik {
        sistem
            .into_iter()
            .filter(|s| masuk_agregat_resmi(&s.status_verifikasi))
            .collect()
    } else {
        sistem
    }
}

/// Susun profil dari sistem yang sudah tersaring scope/verifikasi.
pub fn susun_profil(
    jenis: &str,
    judul: String,
    kecamatan: Option<String>,
    desa: Option<String>,
    publik: bool,
    sistem: Vec<SistemProfil>,
    tanggal_data: String,
) -> ProfilWilayah {
    let mut profil = ProfilWilayah {
        jenis: jenis.to_string(),
        judul,
        kecamatan,
        desa,
        publik,
        jumlah_sistem: sistem.len() as i64,
        sr_terpasang: 0,
        sr_mengalir: 0,
        jiwa_terlayani: 0,
        sistem_tanpa_data_sr: 0,
        sistem_tanpa_data_jiwa: 0,
        sistem,
        tanggal_data,
        atribusi: ATRIBUSI_KELUARAN.to_string(),
    };
    for s in &profil.sistem {
        match (s.sr_terpasang, s.sr_mengalir) {
            (None, None) => profil.sistem_tanpa_data_sr += 1,
            (terpasang, mengalir) => {
                profil.sr_terpasang += terpasang.unwrap_or(0);
                profil.sr_mengalir += mengalir.unwrap_or(0);
            }
        }
        match s.jiwa_terlayani {
            None => profil.sistem_tanpa_data_jiwa += 1,
            Some(jiwa) => profil.jiwa_terlayani += jiwa,
        }
    }
    profil
}

/// Kunci properti yang tidak boleh masuk keluaran album/profil/unduhan
/// peta tanpa SR. Penyaringan di klien memakai daftar yang sama.
pub const PROPERTI_PRIBADI: [&str; 8] = [
    "nama_pelanggan",
    "pelanggan",
    "nomor_hp",
    "no_hp",
    "telepon",
    "nik",
    "nama_pengurus",
    "pengurus",
];

/// Saring fitur GeoJSON untuk album peta: fitur `sr` dibuang seluruhnya
/// (SR hanya agregat jumlah) dan properti pribadi dibuang dari fitur
/// lain. Mengembalikan (fitur bersih, jumlah SR yang dibuang).
pub fn saring_fitur_album(fitur: &[Value]) -> (Vec<Value>, i64) {
    let mut bersih = Vec::new();
    let mut sr_dibuang = 0i64;
    for f in fitur {
        let jenis = f
            .get("properties")
            .and_then(|p| p.get("feature_type"))
            .and_then(Value::as_str)
            .unwrap_or_default();
        if jenis == "sr" {
            sr_dibuang += 1;
            continue;
        }
        let mut salinan = f.clone();
        if let Some(props) = salinan.get_mut("properties").and_then(Value::as_object_mut) {
            for kunci in PROPERTI_PRIBADI {
                props.remove(kunci);
            }
        }
        bersih.push(salinan);
    }
    (bersih, sr_dibuang)
}

/// Jumlah SR agregat dari agregat publik per sistem (untuk album:
/// angka jumlah saja, bukan titik).
pub fn sr_agregat(sistem: &[SistemAgregat]) -> (i64, i64) {
    sistem.iter().fold((0, 0), |(terpasang, mengalir), s| {
        (
            terpasang + s.sr_terpasang.unwrap_or(0),
            mengalir + s.sr_mengalir.unwrap_or(0),
        )
    })
}

// ---------------------------------------------------------------------------
// Unduh peta PDF/PNG: izin peran internal
// ---------------------------------------------------------------------------

/// Keputusan izin unduh peta. `sertakan_sr` hanya benar bila peminta
/// memilihnya secara eksplisit dan perannya boleh membaca data
/// pelanggan; selain itu titik SR wajib dibuang dari gambar unduhan.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct IzinUnduhPeta {
    pub diizinkan: bool,
    pub sertakan_sr: bool,
}

/// Peran yang boleh mengunduh peta: pengelola data internal (editor,
/// admin, kpspam unit tugas), sama dengan ekspor geospasial tahap 5.
/// Viewer, kepala desa, bendahara, dan pengunjung tanpa login ditolak.
pub fn izin_unduh_peta(role: Option<Role>, minta_sr: bool) -> IzinUnduhPeta {
    match role {
        Some(r) if r.punya(Izin::EksporGeospasial) => IzinUnduhPeta {
            diizinkan: true,
            sertakan_sr: minta_sr && r.punya(Izin::BacaDataPelanggan),
        },
        _ => IzinUnduhPeta {
            diizinkan: false,
            sertakan_sr: false,
        },
    }
}

/// GeoJSON FeatureCollection cakupan Perumdam dari baris tersimpan:
/// (id, nama wilayah, geometri, sumber, tanggal data, luas km²).
pub fn geojson_perumdam(baris: &[(i64, String, Value, String, String, f64)]) -> Value {
    json!({
        "type": "FeatureCollection",
        "features": baris.iter().map(|(id, nama, geometri, sumber, tanggal, luas)| json!({
            "type": "Feature",
            "id": id,
            "geometry": geometri,
            "properties": {
                "nama_wilayah": nama,
                "sumber": sumber,
                "tanggal_data": tanggal,
                "luas_km2": luas,
            }
        })).collect::<Vec<_>>()
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::interop::{agregat_publik, ekspor_simamad_csv, BarisEksporSimamad};
    use std::time::Instant;

    fn masukan(geojson: Value) -> ImporPerumdamMasukan {
        ImporPerumdamMasukan {
            sumber: Some("Perumdam Tirtawening — data cakupan".into()),
            tanggal_data: Some("2026-12-01".into()),
            catatan: None,
            geojson: Some(geojson),
        }
    }

    fn poligon_sederhana() -> Value {
        json!({
            "type": "FeatureCollection",
            "features": [{
                "type": "Feature",
                "properties": {"nama_wilayah": "Zona Cianjur Kota"},
                "geometry": {"type": "Polygon", "coordinates": [[
                    [107.10, -6.85], [107.20, -6.85], [107.20, -6.75],
                    [107.10, -6.75], [107.10, -6.85]
                ]]}
            }]
        })
    }

    #[test]
    fn impor_perumdam_valid_menghitung_luas_pendekatan() {
        let isian = masukan(poligon_sederhana()).validasi().unwrap();
        assert_eq!(isian.pratinjau.jumlah_fitur, 1);
        assert_eq!(isian.pratinjau.nama_wilayah, vec!["Zona Cianjur Kota"]);
        // 0,1 x 0,1 derajat di lintang -6,8 ≈ 11,05 x 11,13 km ≈ 123 km².
        assert!(
            (isian.pratinjau.total_luas_km2 - 123.0).abs() < 3.0,
            "{}",
            isian.pratinjau.total_luas_km2
        );
    }

    #[test]
    fn impor_perumdam_menolak_bukan_polygon() {
        let titik = json!({
            "type": "FeatureCollection",
            "features": [{
                "type": "Feature",
                "properties": {"nama": "Titik"},
                "geometry": {"type": "Point", "coordinates": [107.14, -6.82]}
            }]
        });
        let galat = masukan(titik).validasi().unwrap_err();
        assert!(galat.contains("Polygon atau MultiPolygon"), "{galat}");
    }

    #[test]
    fn impor_perumdam_menolak_cincin_tidak_tertutup_dan_koordinat_salah() {
        let terbuka = json!({
            "type": "FeatureCollection",
            "features": [{
                "type": "Feature",
                "properties": {"nama": "Terbuka"},
                "geometry": {"type": "Polygon", "coordinates": [[
                    [107.10, -6.85], [107.20, -6.85], [107.20, -6.75], [107.10, -6.75]
                ]]}
            }]
        });
        assert!(masukan(terbuka)
            .validasi()
            .unwrap_err()
            .contains("tidak tertutup"));

        let di_luar = json!({
            "type": "FeatureCollection",
            "features": [{
                "type": "Feature",
                "properties": {"nama": "Di luar"},
                "geometry": {"type": "Polygon", "coordinates": [[
                    [1071.0, -6.85], [107.20, -6.85], [107.20, -6.75],
                    [107.10, -6.75], [107.10, -6.85]
                ]]}
            }]
        });
        assert!(masukan(di_luar).validasi().unwrap_err().contains("WGS84"));
    }

    #[test]
    fn impor_perumdam_menolak_tanpa_nama_dan_terlalu_banyak_fitur() {
        let tanpa_nama = json!({
            "type": "FeatureCollection",
            "features": [{
                "type": "Feature",
                "properties": {},
                "geometry": {"type": "Polygon", "coordinates": [[
                    [107.10, -6.85], [107.20, -6.85], [107.20, -6.75],
                    [107.10, -6.75], [107.10, -6.85]
                ]]}
            }]
        });
        assert!(masukan(tanpa_nama)
            .validasi()
            .unwrap_err()
            .contains("nama wilayah"));

        let fitur = poligon_sederhana()["features"][0].clone();
        let banyak = json!({
            "type": "FeatureCollection",
            "features": vec![fitur; PERUMDAM_FITUR_MAKS + 1]
        });
        assert!(masukan(banyak)
            .validasi()
            .unwrap_err()
            .contains("melebihi batas"));
    }

    #[test]
    fn impor_perumdam_menolak_terlalu_besar_dan_tanggal_salah() {
        let mut besar = poligon_sederhana();
        besar["features"][0]["properties"]["catatan_panjang"] =
            json!("x".repeat(PERUMDAM_UKURAN_MAKS + 1));
        assert!(masukan(besar)
            .validasi()
            .unwrap_err()
            .contains("melebihi batas"));

        let mut m = masukan(poligon_sederhana());
        m.tanggal_data = Some("2026-02-30".into());
        assert!(m.validasi().unwrap_err().contains("YYYY-MM-DD"));
    }

    fn sistem_profil(status: &str) -> SistemProfil {
        SistemProfil {
            network_id: 1,
            nama_sistem: "SPAM Contoh".into(),
            kode_simspam: None,
            desa: Some("Desa Contoh".into()),
            kecamatan: Some("Kecamatan Contoh".into()),
            bentuk_pengelola: Some("kpspam".into()),
            status_keaktifan: Some("aktif".into()),
            status_verifikasi: status.into(),
            kinerja_tahun: Some(2026),
            kinerja_triwulan: Some(4),
            sr_terpasang: Some(120),
            sr_mengalir: Some(100),
            hu_terpasang: Some(2),
            hu_mengalir: Some(2),
            jiwa_terlayani: Some(480),
            kontinuitas_jam_per_hari: Some(18.0),
            status_keberfungsian: "berfungsi_baik".into(),
            persen_keberfungsian: Some(83.3),
            kualitas_hasil: Some("memenuhi".into()),
            debit_kemarau_total_lps: Some(2.5),
            neraca_status: None,
            neraca_sisa_lps: None,
            neraca_potensi_tambah_sr: None,
            neraca_alasan: vec![],
        }
    }

    #[test]
    fn profil_publik_hanya_terverifikasi_dan_tanpa_field_pribadi() {
        let daftar = vec![sistem_profil("terverifikasi"), sistem_profil("draf")];
        let publik = saring_sistem_profil(daftar.clone(), true);
        assert_eq!(publik.len(), 1);
        assert_eq!(saring_sistem_profil(daftar, false).len(), 2);

        let profil = susun_profil(
            "desa",
            "Profil Desa Contoh".into(),
            Some("Kecamatan Contoh".into()),
            Some("Desa Contoh".into()),
            true,
            publik,
            "2026-12-22".into(),
        );
        assert_eq!(profil.sr_mengalir, 100);
        let teks = serde_json::to_string(&profil).unwrap().to_lowercase();
        for terlarang in [
            "nama_pelanggan",
            "nomor_hp",
            "no_hp",
            "nik",
            "nama_pengurus",
            "\"sr\":",
        ] {
            assert!(!teks.contains(terlarang), "profil memuat {terlarang}");
        }
    }

    #[test]
    fn album_membuang_titik_sr_dan_properti_pribadi() {
        let fitur = vec![
            json!({"type": "Feature", "geometry": {"type": "Point", "coordinates": [107.14, -6.82]},
                   "properties": {"feature_type": "sr", "nama_pelanggan": "Seseorang", "nomor_hp": "08"}}),
            json!({"type": "Feature", "geometry": {"type": "Point", "coordinates": [107.15, -6.82]},
                   "properties": {"feature_type": "hidran_umum", "nama": "HU 1", "nama_pengurus": "Ketua"}}),
            json!({"type": "Feature", "geometry": {"type": "LineString", "coordinates": [[107.14, -6.82], [107.15, -6.82]]},
                   "properties": {"feature_type": "pipa", "diameter_mm": 50}}),
        ];
        let (bersih, sr_dibuang) = saring_fitur_album(&fitur);
        assert_eq!(sr_dibuang, 1);
        assert_eq!(bersih.len(), 2);
        let teks = serde_json::to_string(&bersih).unwrap();
        assert!(!teks.contains("Seseorang") && !teks.contains("Ketua"));
    }

    #[test]
    fn unduh_peta_menolak_peran_tanpa_izin() {
        for role in [
            None,
            Some(Role::Viewer),
            Some(Role::KepalaDesa),
            Some(Role::Bendahara),
        ] {
            assert!(!izin_unduh_peta(role, false).diizinkan, "{role:?}");
            assert!(!izin_unduh_peta(role, true).sertakan_sr, "{role:?}");
        }
        for role in [Role::Editor, Role::Admin, Role::Kpspam] {
            assert!(izin_unduh_peta(Some(role), false).diizinkan);
            // Tanpa pilihan eksplisit titik SR tidak ikut.
            assert!(!izin_unduh_peta(Some(role), false).sertakan_sr);
            assert!(izin_unduh_peta(Some(role), true).sertakan_sr);
        }
    }

    /// Uji skala lokal skenario KAK: 46.700 SR tersebar pada sistem
    /// sintesis. Menguji logika agregat publik dan ekspor csv pada
    /// volume itu di memori proses ini; BUKAN uji PostGIS produksi
    /// dan bukan data nyata. Angka waktu dicetak untuk dokumentasi
    /// (cargo test -- --nocapture).
    #[test]
    fn skala_46700_sr_agregat_dan_ekspor() {
        // 467 sistem x 100 SR terpasang = 46.700 SR; 90 mengalir.
        let sistem: Vec<SistemAgregat> = (0..467)
            .map(|i| SistemAgregat {
                network_id: i + 1,
                nama_sistem: format!("Sistem sintesis {}", i + 1),
                kode_simspam: None,
                kode_kemendagri_desa: None,
                desa: Some(format!("Desa {}", i % 179)),
                kecamatan: Some(format!("Kecamatan {}", (i % 179) % 25)),
                status_verifikasi: "terverifikasi".into(),
                sr_terpasang: Some(100),
                sr_mengalir: Some(90),
                jiwa_terlayani: Some(400),
                status_keberfungsian: "berfungsi_baik".into(),
            })
            .collect();
        let mulai = Instant::now();
        let agregat = agregat_publik(&sistem);
        let waktu_agregat = mulai.elapsed();
        assert_eq!(agregat.kabupaten.sr_terpasang, 46_700);
        assert_eq!(agregat.kabupaten.sr_mengalir, 42_030);
        assert_eq!(agregat.per_desa.len(), 179);

        // Ekspor csv per sistem pada volume baris pelanggan sintesis:
        // 46.700 baris ekspor dibangun dan diserialisasi.
        let baris: Vec<BarisEksporSimamad> = (0..46_700)
            .map(|i| BarisEksporSimamad {
                network_id: i + 1,
                nama_sistem: format!("Sistem sintesis {}", i + 1),
                status_verifikasi: "terverifikasi".into(),
                sr_terpasang: Some(1),
                sr_mengalir: Some(1),
                ..Default::default()
            })
            .collect();
        let mulai = Instant::now();
        let csv = ekspor_simamad_csv(&baris);
        let waktu_csv = mulai.elapsed();
        assert_eq!(csv.lines().count(), 46_701);
        eprintln!(
            "UJI SKALA LOKAL 46.700 SR: agregat 467 sistem {waktu_agregat:?}; \
             csv 46.700 baris ({} byte) {waktu_csv:?}",
            csv.len()
        );
    }
}
