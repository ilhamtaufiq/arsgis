//! Elevasi dan hillshade dari DEMNAS (DEM Nasional) Badan Informasi Geospasial.
//!
//! Tile GeoTIFF DEMNAS v1.0 Kabupaten Cianjur (13 tile, ~8,3 m) diunduh dari
//! Ina-Geoportal dan disimpan di server di luar image, lalu dipasang sebagai
//! volume baca-saja. Foldernya diatur env `ARSGIS_DEMNAS_DIR` (bawaan
//! `/data/demnas`). Bila folder kosong/tidak ada, layanan ini tidak tersedia
//! dan frontend memakai cadangan DEM Copernicus 90 m (Open-Meteo) — server
//! tetap jalan seperti sebelumnya.
//!
//! Berkas DEMNAS adalah TIFF klasik little-endian tanpa kompresi, float32
//! satu sampel per piksel, satu strip per baris. Karena bentuknya sesederhana
//! itu, parser di sini membaca header IFD sendiri dan mengambil nilai piksel
//! dengan seek langsung ke strip barisnya, tanpa dependensi TIFF/GDAL baru dan
//! tanpa memuat seluruh raster (44 MB per tile) ke memori.
//!
//! DEMNAS adalah model permukaan (DSM) dari radar: vegetasi dan bangunan ikut
//! terukur. Nilainya untuk perencanaan dan simulasi awal, bukan pengganti
//! pengukuran survei. Atribusi wajib: Ina-Geoportal, Badan Informasi
//! Geospasial (BIG).

use std::{
    collections::HashMap,
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};

use axum::{
    extract::{Path as UrlPath, State},
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::json;

use crate::{ApiError, AppState};

/// Atribusi wajib DEMNAS, tampil di tempat data elevasi/hillshade dipakai.
pub(crate) const ATRIBUSI_DEMNAS: &str =
    "Elevasi dan hillshade dari DEMNAS, Ina-Geoportal, Badan Informasi Geospasial (BIG). Model permukaan ±8,3 m, bukan data survei.";

/// Batas titik per permintaan batch elevasi.
const MAKS_TITIK_BATCH: usize = 500;
/// Cache nilai elevasi per koordinat (dibulatkan ~1 m). Penuh: dikosongkan.
const MAKS_CACHE_ELEVASI: usize = 20_000;
/// Cache tile hillshade di memori (PNG 256×256). Tanpa cache disk: disk
/// server terbatas, dan tile yang sama jarang diminta berulang lintas sesi.
const MAKS_CACHE_HILLSHADE: usize = 128;
/// Zoom hillshade yang dilayani. Di atas 16 tile diskalakan frontend.
const ZOOM_HILLSHADE_MIN: u8 = 8;
const ZOOM_HILLSHADE_MAKS: u8 = 16;

#[derive(Debug, Clone)]
struct TileDemnas {
    path: PathBuf,
    lebar: u32,
    tinggi: u32,
    /// Offset tiap strip di berkas; strip ke-i memuat baris i*baris_per_strip.
    offset_strip: Vec<u64>,
    baris_per_strip: u32,
    /// Bujur/lintang sudut kiri-atas tile (ModelTiepoint).
    bujur_awal: f64,
    lintang_awal: f64,
    /// Ukuran piksel dalam derajat (ModelPixelScale).
    skala_bujur: f64,
    skala_lintang: f64,
}

impl TileDemnas {
    fn memuat(&self, lat: f64, lng: f64) -> bool {
        lng >= self.bujur_awal
            && lng < self.bujur_awal + self.skala_bujur * self.lebar as f64
            && lat <= self.lintang_awal
            && lat > self.lintang_awal - self.skala_lintang * self.tinggi as f64
    }

    /// Kolom/baris piksel untuk koordinat, bila di dalam tile.
    fn piksel(&self, lat: f64, lng: f64) -> Option<(u32, u32)> {
        if !self.memuat(lat, lng) {
            return None;
        }
        let kolom = ((lng - self.bujur_awal) / self.skala_bujur).floor() as u32;
        let baris = ((self.lintang_awal - lat) / self.skala_lintang).floor() as u32;
        (kolom < self.lebar && baris < self.tinggi).then_some((kolom, baris))
    }
}

/// Layanan DEMNAS: daftar tile dari folder env + cache hasil.
pub(crate) struct Demnas {
    tile: Vec<TileDemnas>,
    cache_elevasi: Mutex<HashMap<(i64, i64), Option<f32>>>,
    cache_hillshade: Mutex<HashMap<(u8, u32, u32), Vec<u8>>>,
}

impl Demnas {
    /// Pindai folder tile. Folder tidak ada/kosong bukan kesalahan fatal:
    /// layanan dinyatakan tidak tersedia dan frontend memakai cadangan.
    pub(crate) fn buka(dir: &Path) -> Self {
        let mut tile = Vec::new();
        match std::fs::read_dir(dir) {
            Ok(entri) => {
                let mut berkas: Vec<PathBuf> = entri
                    .filter_map(|e| e.ok().map(|e| e.path()))
                    .filter(|p| p.extension().is_some_and(|x| x.eq_ignore_ascii_case("tif")))
                    .collect();
                berkas.sort();
                for path in berkas {
                    match baca_header_tile(&path) {
                        Ok(t) => tile.push(t),
                        Err(e) => {
                            tracing::warn!(berkas = %path.display(), error = %e, "tile DEMNAS dilewati")
                        }
                    }
                }
            }
            Err(e) => {
                tracing::warn!(folder = %dir.display(), error = %e, "folder DEMNAS tidak terbaca; elevasi memakai cadangan Copernicus");
            }
        }
        if tile.is_empty() {
            tracing::warn!(folder = %dir.display(), "tidak ada tile DEMNAS; elevasi memakai cadangan Copernicus");
        } else {
            tracing::info!(jumlah = tile.len(), folder = %dir.display(), "tile DEMNAS dimuat");
        }
        Self {
            tile,
            cache_elevasi: Mutex::new(HashMap::new()),
            cache_hillshade: Mutex::new(HashMap::new()),
        }
    }

    pub(crate) fn tersedia(&self) -> bool {
        !self.tile.is_empty()
    }

    pub(crate) fn jumlah_tile(&self) -> usize {
        self.tile.len()
    }

    /// Elevasi (m) untuk banyak titik; `None` bila di luar cakupan tile,
    /// piksel nodata, atau berkas gagal dibaca. Berkas tile dibuka sekali
    /// per batch, nilai diambil dengan seek per baris.
    pub(crate) fn elevasi_batch(&self, titik: &[(f64, f64)]) -> Vec<Option<f64>> {
        let mut hasil: Vec<Option<f64>> = vec![None; titik.len()];
        if self.tile.is_empty() {
            return hasil;
        }
        let mut perlu: Vec<usize> = Vec::new();
        {
            let cache = self.cache_elevasi.lock().unwrap();
            for (i, &(lat, lng)) in titik.iter().enumerate() {
                match cache.get(&kunci_koordinat(lat, lng)) {
                    Some(nilai) => hasil[i] = nilai.map(f64::from),
                    None => perlu.push(i),
                }
            }
        }
        if perlu.is_empty() {
            return hasil;
        }
        let mut berkas: HashMap<usize, File> = HashMap::new();
        let mut baris_cache: HashMap<(usize, u32), Vec<f32>> = HashMap::new();
        let mut simpan: Vec<((i64, i64), Option<f32>)> = Vec::new();
        for i in perlu {
            let (lat, lng) = titik[i];
            let nilai = self.sampel(lat, lng, &mut berkas, &mut baris_cache);
            hasil[i] = nilai.map(f64::from);
            simpan.push((kunci_koordinat(lat, lng), nilai));
        }
        let mut cache = self.cache_elevasi.lock().unwrap();
        if cache.len() + simpan.len() > MAKS_CACHE_ELEVASI {
            cache.clear();
        }
        cache.extend(simpan);
        hasil
    }

    fn sampel(
        &self,
        lat: f64,
        lng: f64,
        berkas: &mut HashMap<usize, File>,
        baris_cache: &mut HashMap<(usize, u32), Vec<f32>>,
    ) -> Option<f32> {
        let (indeks, tile) = self
            .tile
            .iter()
            .enumerate()
            .find(|(_, t)| t.memuat(lat, lng))?;
        let (kolom, baris) = tile.piksel(lat, lng)?;
        let isi_baris = baca_baris(tile, indeks, baris, berkas, baris_cache)?;
        nilai_wajar(*isi_baris.get(kolom as usize)?)
    }

    /// PNG hillshade 256×256 untuk tile Web Mercator z/x/y. Di luar cakupan
    /// DEMNAS hasilnya PNG transparan, bukan galat, supaya peta tidak
    /// dipenuhi permintaan gagal di tepi kabupaten.
    pub(crate) fn hillshade_png(&self, z: u8, x: u32, y: u32) -> Vec<u8> {
        if let Some(png) = self.cache_hillshade.lock().unwrap().get(&(z, x, y)) {
            return png.clone();
        }
        let png = render_hillshade(self, z, x, y);
        let mut cache = self.cache_hillshade.lock().unwrap();
        if cache.len() >= MAKS_CACHE_HILLSHADE {
            cache.clear();
        }
        cache.insert((z, x, y), png.clone());
        png
    }
}

fn kunci_koordinat(lat: f64, lng: f64) -> (i64, i64) {
    (
        (lat * 100_000.0).round() as i64,
        (lng * 100_000.0).round() as i64,
    )
}

fn nilai_wajar(v: f32) -> Option<f32> {
    (v.is_finite() && (-500.0..=9000.0).contains(&v)).then_some(v)
}

/// Baca satu baris piksel tile (dengan cache baris selama satu batch/render).
fn baca_baris<'a>(
    tile: &TileDemnas,
    indeks_tile: usize,
    baris: u32,
    berkas: &mut HashMap<usize, File>,
    baris_cache: &'a mut HashMap<(usize, u32), Vec<f32>>,
) -> Option<&'a Vec<f32>> {
    if !baris_cache.contains_key(&(indeks_tile, baris)) {
        if baris_cache.len() > 1024 {
            baris_cache.clear();
        }
        let strip = (baris / tile.baris_per_strip) as usize;
        let baris_dalam_strip = baris % tile.baris_per_strip;
        let offset = tile.offset_strip.get(strip)?
            + u64::from(baris_dalam_strip) * u64::from(tile.lebar) * 4;
        let berkas_tile = match berkas.entry(indeks_tile) {
            std::collections::hash_map::Entry::Occupied(e) => e.into_mut(),
            std::collections::hash_map::Entry::Vacant(e) => e.insert(File::open(&tile.path).ok()?),
        };
        berkas_tile.seek(SeekFrom::Start(offset)).ok()?;
        let mut mentah = vec![0u8; tile.lebar as usize * 4];
        berkas_tile.read_exact(&mut mentah).ok()?;
        let isi: Vec<f32> = mentah
            .chunks_exact(4)
            .map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]]))
            .collect();
        baris_cache.insert((indeks_tile, baris), isi);
    }
    baris_cache.get(&(indeks_tile, baris))
}

// --- Parser header GeoTIFF -------------------------------------------------
//
// Hanya bentuk yang dipakai DEMNAS v1.0: TIFF klasik little-endian,
// tanpa kompresi, float32, satu sampel. Bentuk lain ditolak dengan pesan
// jelas dan tile-nya dilewati, bukan dibaca setengah-setengah.

fn baca_header_tile(path: &Path) -> Result<TileDemnas, String> {
    let mut berkas = File::open(path).map_err(|e| e.to_string())?;
    let mut kepala = [0u8; 8];
    berkas.read_exact(&mut kepala).map_err(|e| e.to_string())?;
    if &kepala[0..2] != b"II" || u16::from_le_bytes([kepala[2], kepala[3]]) != 42 {
        return Err("bukan TIFF klasik little-endian".into());
    }
    let offset_ifd = u32::from_le_bytes([kepala[4], kepala[5], kepala[6], kepala[7]]) as u64;
    berkas
        .seek(SeekFrom::Start(offset_ifd))
        .map_err(|e| e.to_string())?;
    let mut dua = [0u8; 2];
    berkas.read_exact(&mut dua).map_err(|e| e.to_string())?;
    let jumlah_entri = u16::from_le_bytes(dua) as usize;
    let mut entri_mentah = vec![0u8; jumlah_entri * 12];
    berkas
        .read_exact(&mut entri_mentah)
        .map_err(|e| e.to_string())?;

    // tag -> (tipe, jumlah, nilai/offset 4 byte)
    let mut tag: HashMap<u16, (u16, u32, [u8; 4])> = HashMap::new();
    for i in 0..jumlah_entri {
        let e = &entri_mentah[i * 12..i * 12 + 12];
        let id = u16::from_le_bytes([e[0], e[1]]);
        let tipe = u16::from_le_bytes([e[2], e[3]]);
        let jumlah = u32::from_le_bytes([e[4], e[5], e[6], e[7]]);
        tag.insert(id, (tipe, jumlah, [e[8], e[9], e[10], e[11]]));
    }

    let baca_bytes = |berkas: &mut File, id: u16| -> Result<Vec<u8>, String> {
        let (tipe, jumlah, nilai) = tag.get(&id).ok_or_else(|| format!("tag {id} tidak ada"))?;
        let ukuran_tipe = match tipe {
            1 | 2 => 1usize, // BYTE, ASCII
            3 => 2,          // SHORT
            4 => 4,          // LONG
            12 => 8,         // DOUBLE
            lain => return Err(format!("tipe TIFF {lain} pada tag {id} tidak didukung")),
        };
        let total = ukuran_tipe * *jumlah as usize;
        if total <= 4 {
            Ok(nilai[..total].to_vec())
        } else {
            let offset = u32::from_le_bytes(*nilai) as u64;
            berkas
                .seek(SeekFrom::Start(offset))
                .map_err(|e| e.to_string())?;
            let mut isi = vec![0u8; total];
            berkas.read_exact(&mut isi).map_err(|e| e.to_string())?;
            Ok(isi)
        }
    };
    let baca_u32 = |berkas: &mut File, id: u16| -> Result<Vec<u32>, String> {
        let (tipe, _, _) = tag.get(&id).ok_or_else(|| format!("tag {id} tidak ada"))?;
        let isi = baca_bytes(berkas, id)?;
        match tipe {
            3 => Ok(isi
                .chunks_exact(2)
                .map(|b| u32::from(u16::from_le_bytes([b[0], b[1]])))
                .collect()),
            4 => Ok(isi
                .chunks_exact(4)
                .map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
                .collect()),
            lain => Err(format!("tag {id} bertipe {lain}, diharapkan SHORT/LONG")),
        }
    };
    let baca_f64 = |berkas: &mut File, id: u16| -> Result<Vec<f64>, String> {
        let isi = baca_bytes(berkas, id)?;
        Ok(isi
            .chunks_exact(8)
            .map(|b| f64::from_le_bytes([b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7]]))
            .collect())
    };
    let satu_u32 = |berkas: &mut File, id: u16| -> Result<u32, String> {
        baca_u32(berkas, id)?
            .into_iter()
            .next()
            .ok_or_else(|| format!("tag {id} kosong"))
    };

    let lebar = satu_u32(&mut berkas, 256)?;
    let tinggi = satu_u32(&mut berkas, 257)?;
    if satu_u32(&mut berkas, 258)? != 32 {
        return Err("BitsPerSample bukan 32".into());
    }
    if satu_u32(&mut berkas, 259)? != 1 {
        return Err("TIFF terkompresi tidak didukung".into());
    }
    if satu_u32(&mut berkas, 277)? != 1 {
        return Err("SamplesPerPixel bukan 1".into());
    }
    if satu_u32(&mut berkas, 339)? != 3 {
        return Err("SampleFormat bukan float".into());
    }
    let baris_per_strip = satu_u32(&mut berkas, 278)?.max(1);
    let offset_strip: Vec<u64> = baca_u32(&mut berkas, 273)?
        .into_iter()
        .map(u64::from)
        .collect();
    let skala = baca_f64(&mut berkas, 33550)?;
    let tiepoint = baca_f64(&mut berkas, 33922)?;
    if skala.len() < 2 || tiepoint.len() < 6 || skala[0] <= 0.0 || skala[1] <= 0.0 {
        return Err("ModelPixelScale/ModelTiepoint tidak wajar".into());
    }
    // Tiepoint DEMNAS: raster (0,0) di sudut kiri-atas tile.
    let bujur_awal = tiepoint[3] - tiepoint[0] * skala[0];
    let lintang_awal = tiepoint[4] + tiepoint[1] * skala[1];
    Ok(TileDemnas {
        path: path.to_path_buf(),
        lebar,
        tinggi,
        offset_strip,
        baris_per_strip,
        bujur_awal,
        lintang_awal,
        skala_bujur: skala[0],
        skala_lintang: skala[1],
    })
}

// --- Hillshade --------------------------------------------------------------

fn render_hillshade(demnas: &Demnas, z: u8, x: u32, y: u32) -> Vec<u8> {
    const UKURAN: usize = 256;
    // Kisi elevasi 258×258 (satu piksel tepi di tiap sisi untuk gradien).
    let n = f64::from(1u32 << z);
    let bujur_piksel =
        |px: i32| (f64::from(x) + (f64::from(px) + 0.5) / UKURAN as f64) / n * 360.0 - 180.0;
    let lintang_piksel = |py: i32| {
        let t = std::f64::consts::PI
            * (1.0 - 2.0 * (f64::from(y) + (f64::from(py) + 0.5) / UKURAN as f64) / n);
        t.sinh().atan().to_degrees()
    };
    let mut berkas: HashMap<usize, File> = HashMap::new();
    let mut baris_cache: HashMap<(usize, u32), Vec<f32>> = HashMap::new();
    let mut kisi: Vec<Option<f32>> = vec![None; (UKURAN + 2) * (UKURAN + 2)];
    for py in -1..=(UKURAN as i32) {
        let lat = lintang_piksel(py);
        for px in -1..=(UKURAN as i32) {
            let lng = bujur_piksel(px);
            kisi[(py + 1) as usize * (UKURAN + 2) + (px + 1) as usize] =
                demnas.sampel(lat, lng, &mut berkas, &mut baris_cache);
        }
    }
    // Ukuran piksel di tanah (meter) pada lintang tengah tile.
    let lat_tengah = lintang_piksel(UKURAN as i32 / 2);
    let meter_per_piksel = 40_075_016.686 * lat_tengah.to_radians().cos() / n / UKURAN as f64;

    let mut rgba = vec![0u8; UKURAN * UKURAN * 4];
    for py in 0..UKURAN {
        for px in 0..UKURAN {
            let ambil = |dx: i32, dy: i32| {
                kisi[(py as i32 + 1 + dy) as usize * (UKURAN + 2) + (px as i32 + 1 + dx) as usize]
            };
            let Some(tengah) = ambil(0, 0) else { continue };
            // Tetangga nodata diganti nilai tengah supaya tepi data tidak
            // menghasilkan bayangan palsu.
            let z = |dx: i32, dy: i32| f64::from(ambil(dx, dy).unwrap_or(tengah));
            let dzdx = ((z(1, -1) + 2.0 * z(1, 0) + z(1, 1))
                - (z(-1, -1) + 2.0 * z(-1, 0) + z(-1, 1)))
                / (8.0 * meter_per_piksel);
            let dzdy = ((z(-1, 1) + 2.0 * z(0, 1) + z(1, 1))
                - (z(-1, -1) + 2.0 * z(0, -1) + z(1, -1)))
                / (8.0 * meter_per_piksel);
            let abu = hillshade_nilai(dzdx, dzdy);
            let i = (py * UKURAN + px) * 4;
            rgba[i] = abu;
            rgba[i + 1] = abu;
            rgba[i + 2] = abu;
            rgba[i + 3] = 170;
        }
    }
    png_rgba(UKURAN as u32, UKURAN as u32, &rgba)
}

/// Nilai abu hillshade 0–255: matahari dari barat laut (azimuth 315°),
/// ketinggian 45°, gradien Horn. `dzdy` positif ke arah selatan (baris
/// gambar bertambah ke selatan).
fn hillshade_nilai(dzdx: f64, dzdy: f64) -> u8 {
    let kemiringan = (dzdx * dzdx + dzdy * dzdy).sqrt().atan();
    let aspek = dzdy.atan2(-dzdx);
    let zenit = 45f64.to_radians();
    // Azimuth GIS 315° menjadi sudut matematika 135°.
    let azimuth = 135f64.to_radians();
    let nilai =
        zenit.cos() * kemiringan.cos() + zenit.sin() * kemiringan.sin() * (azimuth - aspek).cos();
    (nilai.clamp(0.0, 1.0) * 255.0).round() as u8
}

// --- Penulis PNG minimal ----------------------------------------------------
//
// RGBA 8-bit, filter None, zlib blok tersimpan (tanpa kompresi deflate).
// Ukuran mentah tile 256×256 sekitar 262 KB; lapisan kompresi HTTP
// (gzip/br) yang sudah aktif mengecilkan kiriman hillshade jauh di bawah
// itu karena isinya abu-abu berulang. Tanpa dependensi PNG baru.

fn png_rgba(lebar: u32, tinggi: u32, rgba: &[u8]) -> Vec<u8> {
    let mut mentah = Vec::with_capacity((lebar as usize * 4 + 1) * tinggi as usize);
    for baris in rgba.chunks_exact(lebar as usize * 4) {
        mentah.push(0); // filter None
        mentah.extend_from_slice(baris);
    }
    let mut png = Vec::new();
    png.extend_from_slice(b"\x89PNG\r\n\x1a\n");
    let mut ihdr = Vec::new();
    ihdr.extend_from_slice(&lebar.to_be_bytes());
    ihdr.extend_from_slice(&tinggi.to_be_bytes());
    ihdr.extend_from_slice(&[8, 6, 0, 0, 0]); // 8-bit RGBA
    tulis_chunk(&mut png, b"IHDR", &ihdr);
    tulis_chunk(&mut png, b"IDAT", &zlib_tersimpan(&mentah));
    tulis_chunk(&mut png, b"IEND", &[]);
    png
}

fn tulis_chunk(png: &mut Vec<u8>, jenis: &[u8; 4], isi: &[u8]) {
    png.extend_from_slice(&(isi.len() as u32).to_be_bytes());
    png.extend_from_slice(jenis);
    png.extend_from_slice(isi);
    let mut crc_data = Vec::with_capacity(4 + isi.len());
    crc_data.extend_from_slice(jenis);
    crc_data.extend_from_slice(isi);
    png.extend_from_slice(&crc32(&crc_data).to_be_bytes());
}

fn zlib_tersimpan(data: &[u8]) -> Vec<u8> {
    let mut keluar = vec![0x78, 0x01]; // zlib: deflate, tanpa preset dictionary
    for (i, blok) in data.chunks(65_535).enumerate() {
        let terakhir = (i + 1) * 65_535 >= data.len();
        keluar.push(u8::from(terakhir));
        let panjang = blok.len() as u16;
        keluar.extend_from_slice(&panjang.to_le_bytes());
        keluar.extend_from_slice(&(!panjang).to_le_bytes());
        keluar.extend_from_slice(blok);
    }
    if data.is_empty() {
        keluar.extend_from_slice(&[1, 0, 0, 0xFF, 0xFF]);
    }
    keluar.extend_from_slice(&adler32(data).to_be_bytes());
    keluar
}

fn crc32(data: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    for &byte in data {
        crc ^= u32::from(byte);
        for _ in 0..8 {
            crc = if crc & 1 != 0 {
                (crc >> 1) ^ 0xEDB8_8320
            } else {
                crc >> 1
            };
        }
    }
    !crc
}

fn adler32(data: &[u8]) -> u32 {
    let (mut a, mut b) = (1u32, 0u32);
    for &byte in data {
        a = (a + u32::from(byte)) % 65_521;
        b = (b + a) % 65_521;
    }
    (b << 16) | a
}

// --- Endpoint ---------------------------------------------------------------

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/v1/demnas/status", get(status_demnas))
        .route("/api/v1/elevasi", post(elevasi_batch))
        .route(
            "/api/v1/demnas/hillshade/{z}/{x}/{y}.png",
            get(hillshade_tile),
        )
}

async fn status_demnas(State(state): State<AppState>) -> Json<serde_json::Value> {
    Json(json!({
        "tersedia": state.demnas.tersedia(),
        "jumlah_tile": state.demnas.jumlah_tile(),
        "sumber": "DEMNAS, Ina-Geoportal, Badan Informasi Geospasial (BIG)",
        "atribusi": ATRIBUSI_DEMNAS,
    }))
}

#[derive(Deserialize)]
struct PermintaanElevasi {
    titik: Vec<TitikElevasi>,
}

#[derive(Deserialize)]
struct TitikElevasi {
    lat: f64,
    lng: f64,
}

/// Elevasi DEMNAS untuk banyak titik. Titik di luar cakupan/nodata menjadi
/// `elevasi: null` supaya frontend mengisinya dari cadangan Copernicus.
async fn elevasi_batch(
    State(state): State<AppState>,
    Json(permintaan): Json<PermintaanElevasi>,
) -> Result<Json<serde_json::Value>, ApiError> {
    if permintaan.titik.len() > MAKS_TITIK_BATCH {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            format!("maksimal {MAKS_TITIK_BATCH} titik per permintaan"),
        ));
    }
    let titik: Vec<(f64, f64)> = permintaan
        .titik
        .iter()
        .map(|t| {
            if t.lat.is_finite()
                && t.lng.is_finite()
                && (-90.0..=90.0).contains(&t.lat)
                && (-180.0..=180.0).contains(&t.lng)
            {
                (t.lat, t.lng)
            } else {
                (f64::NAN, f64::NAN)
            }
        })
        .collect();
    let demnas: Arc<Demnas> = state.demnas.clone();
    let nilai = tokio::task::spawn_blocking(move || demnas.elevasi_batch(&titik))
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "layanan elevasi gagal".into(),
            )
        })?;
    let data: Vec<serde_json::Value> = nilai
        .into_iter()
        .map(|v| match v {
            Some(elevasi) => json!({
                "elevasi": (elevasi * 10.0).round() / 10.0,
                "sumber": "demnas",
            }),
            None => json!({ "elevasi": null, "sumber": null }),
        })
        .collect();
    Ok(Json(json!({ "data": data, "atribusi": ATRIBUSI_DEMNAS })))
}

async fn hillshade_tile(
    State(state): State<AppState>,
    UrlPath((z, x, y)): UrlPath<(u8, u32, u32)>,
) -> Result<Response, ApiError> {
    let batas = 1u32.checked_shl(u32::from(z)).unwrap_or(0);
    if !(ZOOM_HILLSHADE_MIN..=ZOOM_HILLSHADE_MAKS).contains(&z) || x >= batas || y >= batas {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            format!("tile hillshade hanya zoom {ZOOM_HILLSHADE_MIN}–{ZOOM_HILLSHADE_MAKS}"),
        ));
    }
    let demnas: Arc<Demnas> = state.demnas.clone();
    let png = tokio::task::spawn_blocking(move || demnas.hillshade_png(z, x, y))
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "hillshade gagal dibuat".into(),
            )
        })?;
    Ok((
        [
            (header::CONTENT_TYPE, "image/png"),
            (header::CACHE_CONTROL, "public, max-age=86400"),
        ],
        png,
    )
        .into_response())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Tulis tile GeoTIFF sintetis bentuk DEMNAS: float32, strip per baris.
    fn tulis_tile_sintetis(dir: &Path, nama: &str, nilai: &[f32], lebar: u32, tinggi: u32) {
        // Tata letak: header 8, IFD, array offset strip, skala, tiepoint, data.
        let jumlah_tag = 11u16;
        let offset_ifd = 8u32;
        let offset_array_strip = offset_ifd + 2 + u32::from(jumlah_tag) * 12 + 4;
        let offset_skala = offset_array_strip + tinggi * 4;
        let offset_tiepoint = offset_skala + 24;
        let offset_data = offset_tiepoint + 48;
        let mut isi = Vec::new();
        isi.extend_from_slice(b"II*\0");
        isi.extend_from_slice(&offset_ifd.to_le_bytes());
        isi.extend_from_slice(&jumlah_tag.to_le_bytes());
        let tag_u16 = |isi: &mut Vec<u8>, id: u16, nilai: u16| {
            isi.extend_from_slice(&id.to_le_bytes());
            isi.extend_from_slice(&3u16.to_le_bytes());
            isi.extend_from_slice(&1u32.to_le_bytes());
            isi.extend_from_slice(&nilai.to_le_bytes());
            isi.extend_from_slice(&[0, 0]);
        };
        let tag_u32 = |isi: &mut Vec<u8>, id: u16, jumlah: u32, nilai: u32| {
            isi.extend_from_slice(&id.to_le_bytes());
            isi.extend_from_slice(&4u16.to_le_bytes());
            isi.extend_from_slice(&jumlah.to_le_bytes());
            isi.extend_from_slice(&nilai.to_le_bytes());
        };
        tag_u16(&mut isi, 256, lebar as u16);
        tag_u16(&mut isi, 257, tinggi as u16);
        tag_u16(&mut isi, 258, 32);
        tag_u16(&mut isi, 259, 1);
        tag_u32(&mut isi, 273, tinggi, offset_array_strip);
        tag_u16(&mut isi, 277, 1);
        tag_u16(&mut isi, 278, 1);
        tag_u16(&mut isi, 339, 3);
        // ModelPixelScale: 0,25 derajat per piksel; tiepoint (0,0)->(107, -6,75).
        isi.extend_from_slice(&33550u16.to_le_bytes());
        isi.extend_from_slice(&12u16.to_le_bytes());
        isi.extend_from_slice(&3u32.to_le_bytes());
        isi.extend_from_slice(&offset_skala.to_le_bytes());
        isi.extend_from_slice(&33922u16.to_le_bytes());
        isi.extend_from_slice(&12u16.to_le_bytes());
        isi.extend_from_slice(&6u32.to_le_bytes());
        isi.extend_from_slice(&offset_tiepoint.to_le_bytes());
        // Satu tag pengisi agar jumlahnya sesuai deklarasi.
        tag_u16(&mut isi, 262, 1);
        isi.extend_from_slice(&0u32.to_le_bytes()); // IFD berikutnya: tidak ada
        for baris in 0..tinggi {
            isi.extend_from_slice(&(offset_data + baris * lebar * 4).to_le_bytes());
        }
        for v in [0.25f64, 0.25, 0.0] {
            isi.extend_from_slice(&v.to_le_bytes());
        }
        for v in [0.0f64, 0.0, 0.0, 107.0, -6.75, 0.0] {
            isi.extend_from_slice(&v.to_le_bytes());
        }
        assert_eq!(isi.len(), offset_data as usize);
        for v in nilai {
            isi.extend_from_slice(&v.to_le_bytes());
        }
        std::fs::write(dir.join(nama), isi).unwrap();
    }

    fn folder_uji(nama: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("arsgis-demnas-{nama}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn sampling_tile_sintetis_dan_nodata() {
        let dir = folder_uji("sampel");
        // 4×4 piksel 0,25°: bujur 107–108, lintang -6,75 sampai -7,75.
        let mut nilai: Vec<f32> = (0..16).map(|i| 100.0 + i as f32).collect();
        nilai[5] = f32::NAN;
        tulis_tile_sintetis(&dir, "DEMNAS_uji_v1.0.tif", &nilai, 4, 4);
        let demnas = Demnas::buka(&dir);
        assert!(demnas.tersedia());
        assert_eq!(demnas.jumlah_tile(), 1);
        // Titik tengah piksel (kolom 0, baris 0) dan (kolom 3, baris 3).
        assert_eq!(
            demnas.elevasi_batch(&[(-6.875, 107.125)]),
            vec![Some(100.0)]
        );
        assert_eq!(
            demnas.elevasi_batch(&[(-7.625, 107.875)]),
            vec![Some(115.0)]
        );
        // Piksel nodata dan titik di luar tile menjadi None.
        assert_eq!(demnas.elevasi_batch(&[(-7.125, 107.375)]), vec![None]);
        assert_eq!(
            demnas.elevasi_batch(&[(-6.5, 107.125), (-7.0, 106.0)]),
            vec![None, None]
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn folder_kosong_tidak_tersedia() {
        let dir = folder_uji("kosong");
        let demnas = Demnas::buka(&dir);
        assert!(!demnas.tersedia());
        assert_eq!(demnas.elevasi_batch(&[(-6.82, 107.14)]), vec![None]);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn hillshade_png_valid_dan_transparan_di_luar_cakupan() {
        let dir = folder_uji("hillshade");
        let nilai: Vec<f32> = (0..16).map(|i| 100.0 + i as f32 * 10.0).collect();
        tulis_tile_sintetis(&dir, "DEMNAS_uji_v1.0.tif", &nilai, 4, 4);
        let demnas = Demnas::buka(&dir);
        // Tile z8 yang memuat Cianjur (107,14 / -6,82): x=204, y=131.
        let png = demnas.hillshade_png(8, 204, 131);
        assert_eq!(&png[0..8], b"\x89PNG\r\n\x1a\n");
        assert!(png.len() > 1000);
        // Tile jauh di luar cakupan: tetap PNG (transparan).
        let kosong = demnas.hillshade_png(8, 0, 0);
        assert_eq!(&kosong[0..8], b"\x89PNG\r\n\x1a\n");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn hillshade_datar_netral_dan_lereng_barat_laut_terang() {
        // Datar: cos(zenit 45°) × 255 ≈ 180.
        assert_eq!(hillshade_nilai(0.0, 0.0), 180);
        // Tanah naik ke tenggara (turun ke barat laut, menghadap matahari):
        // lebih terang dari datar. Naik ke barat laut: lebih gelap.
        assert!(hillshade_nilai(0.5, 0.5) > 180);
        assert!(hillshade_nilai(-0.5, -0.5) < 180);
    }

    #[test]
    fn crc32_dan_adler32_sesuai_contoh_baku() {
        assert_eq!(crc32(b"123456789"), 0xCBF4_3926);
        assert_eq!(adler32(b"Wikipedia"), 0x11E6_0398);
    }
}
