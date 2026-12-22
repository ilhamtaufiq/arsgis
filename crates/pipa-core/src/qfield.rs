//! Pipeline lapangan offline QField/QGIS (penyesuaian KAK Database SPAM
//! Perdesaan 2027 tahap 3; acuan Komponen A butir 4 dan Komponen C).
//! Modul ini murni: bentuk paket lapangan, skema layer/atribut, geometri
//! GeoPackage (header GP + WKB), bentuk GeoJSON, dan klasifikasi
//! perbedaan hasil lapangan terhadap data server (baru / berubah /
//! duplikat / konflik / tidak berubah). Baca-tulis berkas GeoPackage
//! (SQLite) ada di pipa-store; aturan izin dan scope unit di pipa-api.
//!
//! Keputusan desain:
//! - Paket per unit SPAM berisi layer `aset` (titik selain SR/HU),
//!   `pipa`, `sr`, `hidran_umum`, dan `batas_desa` (acuan baca-saja),
//!   plus tabel `info_paket`. Titik SR ikut paket karena petugas harus
//!   memverifikasinya di lapangan, jadi paket hanya untuk peran
//!   berwenang dan tidak pernah publik. Data pelanggan perorangan
//!   (nama pelanggan, nomor HP, RT/RW, meter) tidak ikut paket.
//! - Setiap fitur ekspor membawa `arsgis_id`, `kode_aset`, dan
//!   `sidik_ekspor` (sidik isi baris saat diekspor). Saat impor, baris
//!   yang isinya berubah di server sejak ekspor dan hasil lapangannya
//!   berbeda dari isi server sekarang diklasifikasikan konflik, bukan
//!   ditimpa diam-diam.
//! - Foto geotag dirujuk lewat `foto_ref`/`foto_baru` (nama atau jalur
//!   berkas foto di perangkat/QFieldCloud), mengikuti pola
//!   `metadata_akurasi_titik.foto_ref` tahap 2; berkas foto sendiri
//!   tidak ditanam ke GeoPackage.
//! - Metadata akurasi tahap 2 (akurasi meter, metode, alat/aplikasi,
//!   waktu ambil, foto bercap waktu) adalah atribut layer titik,
//!   termasuk batas akurasi KAK jenisnya (`batas_akurasi_m`, acuan
//!   baca-saja: 5 m aset utama, 10 m SR/HU).

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use crate::verifikasi::{akurasi_melebihi_batas, batas_akurasi_m, AkurasiMasukan};
use crate::{
    normalisasi_geometri, periksa_atribut, periksa_kondisi, AsetError, AtributAset, FeatureType,
};

/// Versi skema paket lapangan. Naik bila layer/atribut berubah bentuk.
pub const VERSI_SKEMA_PAKET: i64 = 1;

pub const LAYER_ASET: &str = "aset";
pub const LAYER_PIPA: &str = "pipa";
pub const LAYER_SR: &str = "sr";
pub const LAYER_HIDRAN_UMUM: &str = "hidran_umum";
pub const LAYER_BATAS_DESA: &str = "batas_desa";
pub const LAYER_INFO_PAKET: &str = "info_paket";

/// Layer fitur yang boleh diubah petugas di lapangan.
pub const LAYER_DAPAT_DIUBAH: [&str; 4] = [LAYER_ASET, LAYER_PIPA, LAYER_SR, LAYER_HIDRAN_UMUM];

/// Jarak (meter) titik baru terhadap titik existing sejenis yang masih
/// dianggap kemungkinan duplikat. Kecil, karena SR rumah berdekatan
/// memang wajar; yang ditangkap hanya titik yang nyaris sama persis.
pub const JARAK_DUPLIKAT_TITIK_M: f64 = 2.0;

/// Layer paket untuk satu jenis fitur.
pub fn layer_untuk(feature_type: &str) -> &'static str {
    match feature_type {
        "pipa" => LAYER_PIPA,
        "sr" => LAYER_SR,
        "hidran_umum" => LAYER_HIDRAN_UMUM,
        _ => LAYER_ASET,
    }
}

/// Jenis fitur bawaan layer bila atribut `feature_type` kosong. Layer
/// `aset` menampung banyak jenis, jadi tidak punya bawaan.
pub fn jenis_bawaan_layer(layer: &str) -> Option<&'static str> {
    match layer {
        LAYER_PIPA => Some("pipa"),
        LAYER_SR => Some("sr"),
        LAYER_HIDRAN_UMUM => Some("hidran_umum"),
        _ => None,
    }
}

/// Atribut aset dalam paket lapangan. Nama bidang sama dengan kolom
/// `features` dan atribut GeoPackage/GeoJSON.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct AtributLapangan {
    pub nama: Option<String>,
    pub diameter_mm: Option<i64>,
    pub material: Option<String>,
    pub tahun_pasang: Option<i64>,
    pub kondisi: Option<String>,
    pub status: Option<String>,
    pub kapasitas_m3: Option<f64>,
    pub debit_lps: Option<f64>,
    pub elevasi_m: Option<f64>,
    pub tahun_bangun: Option<i64>,
    pub sumber_dana: Option<String>,
    pub head_m: Option<f64>,
    pub daya_kw: Option<f64>,
    pub kedalaman_m: Option<f64>,
    pub jenis_pompa: Option<String>,
    /// Fungsi pipa (transmisi/distribusi); hanya untuk pipa.
    pub fungsi: Option<String>,
}

impl AtributLapangan {
    pub fn ke_atribut_aset(&self) -> AtributAset {
        AtributAset {
            nama: self.nama.clone(),
            diameter_mm: self.diameter_mm.and_then(|n| i32::try_from(n).ok()),
            material: self.material.clone(),
            tahun_pasang: self.tahun_pasang.and_then(|n| i16::try_from(n).ok()),
            kondisi: self.kondisi.clone(),
            status: self.status.clone(),
            kapasitas_m3: self.kapasitas_m3,
            debit_lps: self.debit_lps,
            elevasi_m: self.elevasi_m,
            tahun_bangun: self.tahun_bangun.and_then(|n| i16::try_from(n).ok()),
            sumber_dana: self.sumber_dana.clone(),
            head_m: self.head_m,
            daya_kw: self.daya_kw,
            kedalaman_m: self.kedalaman_m,
            jenis_pompa: self.jenis_pompa.clone(),
        }
        .normalisasi()
    }
}

/// Metadata akurasi dan foto satu fitur lapangan (tahap 2).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct AkurasiLapangan {
    pub akurasi_m: Option<f64>,
    pub metode: Option<String>,
    pub alat_aplikasi: Option<String>,
    pub waktu_ambil: Option<String>,
    pub foto_ref: Option<String>,
    pub foto_bercap_waktu: bool,
    pub catatan: Option<String>,
}

impl AkurasiLapangan {
    /// Ada isian metadata sama sekali (untuk memutuskan upsert).
    pub fn terisi(&self) -> bool {
        self.akurasi_m.is_some()
            || self.metode.is_some()
            || self.alat_aplikasi.is_some()
            || self.waktu_ambil.is_some()
            || self.foto_ref.is_some()
            || self.catatan.is_some()
    }
}

/// Satu fitur dalam paket/hasil lapangan.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct FiturLapangan {
    pub layer: String,
    /// Id fitur di server (`features.id`); kosong untuk fitur baru.
    pub arsgis_id: Option<i64>,
    pub kode_aset: Option<String>,
    pub network_id: Option<i64>,
    pub feature_type: String,
    /// Geometri GeoJSON; None bila baris hasil lapangan rusak/tanpa geometri.
    pub geometry: Option<Value>,
    pub atribut: AtributLapangan,
    pub akurasi: AkurasiLapangan,
    /// Sidik isi baris saat diekspor; kosong untuk fitur baru/buatan tangan.
    pub sidik_ekspor: Option<String>,
    /// Galat baca baris ini (geometri rusak, jenis tidak dikenal, dst).
    /// Baris seperti ini tetap masuk staging sebagai konflik.
    pub galat_parse: Option<String>,
}

impl FiturLapangan {
    pub fn nama_tampil(&self) -> String {
        self.atribut
            .nama
            .clone()
            .or_else(|| self.kode_aset.clone())
            .unwrap_or_else(|| format!("{} baru", self.feature_type))
    }
}

/// Batas desa acuan dalam paket (baca-saja; perubahan layer ini saat
/// impor diabaikan dan dilaporkan, bukan diterapkan).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BatasDesaPaket {
    pub kode_bps: String,
    pub kecamatan: String,
    pub desa: String,
    pub geometry: Value,
}

/// Keterangan paket: unit, desa, identitas SIMAMAD tahap 1, dan status
/// verifikasi tahap 2 saat paket dibuat.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct InfoPaket {
    pub versi_skema: i64,
    pub network_id: i64,
    pub nama_unit: String,
    pub desa_id: Option<i64>,
    pub desa_nama: Option<String>,
    pub kecamatan: Option<String>,
    pub kode_simspam: Option<String>,
    pub kode_kemendagri_desa: Option<String>,
    pub status_verifikasi: String,
    pub dibuat_pada: String,
    pub dibuat_oleh: String,
}

/// Satu paket lapangan utuh satu unit.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct PaketLapangan {
    pub info: InfoPaket,
    pub fitur: Vec<FiturLapangan>,
    pub batas_desa: Option<BatasDesaPaket>,
}

/// Kolom atribut layer fitur GeoPackage, urut seperti dibuat di berkas.
/// `fid` dan `geom` ditambah penulis GeoPackage di pipa-store.
pub const KOLOM_FITUR: [(&str, &str); 31] = [
    ("arsgis_id", "INTEGER"),
    ("kode_aset", "TEXT"),
    ("network_id", "INTEGER"),
    ("feature_type", "TEXT"),
    ("nama", "TEXT"),
    ("diameter_mm", "INTEGER"),
    ("material", "TEXT"),
    ("tahun_pasang", "INTEGER"),
    ("kondisi", "TEXT"),
    ("status", "TEXT"),
    ("kapasitas_m3", "REAL"),
    ("debit_lps", "REAL"),
    ("elevasi_m", "REAL"),
    ("tahun_bangun", "INTEGER"),
    ("sumber_dana", "TEXT"),
    ("head_m", "REAL"),
    ("daya_kw", "REAL"),
    ("kedalaman_m", "REAL"),
    ("jenis_pompa", "TEXT"),
    ("fungsi", "TEXT"),
    ("akurasi_m", "REAL"),
    ("metode_akurasi", "TEXT"),
    ("alat_aplikasi", "TEXT"),
    ("waktu_ambil", "DATETIME"),
    ("foto_ref", "TEXT"),
    ("foto_baru", "TEXT"),
    ("foto_bercap_waktu", "BOOLEAN"),
    ("catatan_lapangan", "TEXT"),
    ("batas_akurasi_m", "REAL"),
    ("sidik_ekspor", "TEXT"),
    ("layer", "TEXT"),
];

fn teks_bersih(nilai: &Option<String>) -> Option<String> {
    nilai
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

/// Normalisasi waktu ambil dari QField/QGIS: pemisah spasi menjadi `T`,
/// dan zona waktu yang kosong dianggap WIB (+07:00, wilayah kerja).
pub fn normalisasi_waktu_ambil(teks: &str) -> String {
    let t = teks.trim().replacen(' ', "T", 1);
    let ada_zona = t.ends_with('Z')
        || t.rfind(['+', '-']).is_some_and(|i| i > 10);
    if ada_zona {
        t
    } else {
        format!("{t}+07:00")
    }
}

fn pesan_aset(e: &AsetError) -> String {
    match e {
        AsetError::Masukan(pesan) => pesan.clone(),
        AsetError::Aturan(daftar) => daftar.join("; "),
    }
}

/// Rapikan satu fitur hasil lapangan sebelum diklasifikasikan: teks
/// dipangkas, foto baru menjadi foto_ref efektif, dan metadata akurasi
/// dilengkapi bawaan QField bila akurasi terisi tetapi metode/alat
/// kosong. Mengembalikan daftar galat isian (kosong berarti sah).
pub fn normalisasi_dan_validasi(f: &mut FiturLapangan) -> Vec<String> {
    let mut galat = Vec::new();
    if let Some(g) = &f.galat_parse {
        galat.push(g.clone());
    }
    f.layer = f.layer.trim().to_ascii_lowercase();
    f.feature_type = f.feature_type.trim().to_ascii_lowercase();
    if f.feature_type.is_empty() {
        if let Some(jenis) = jenis_bawaan_layer(&f.layer) {
            f.feature_type = jenis.to_string();
        }
    }
    if f.layer.is_empty() && !f.feature_type.is_empty() {
        f.layer = layer_untuk(&f.feature_type).to_string();
    }
    f.kode_aset = teks_bersih(&f.kode_aset);
    f.sidik_ekspor = teks_bersih(&f.sidik_ekspor);
    let a = &mut f.atribut;
    a.nama = teks_bersih(&a.nama);
    a.material = teks_bersih(&a.material);
    a.kondisi = teks_bersih(&a.kondisi);
    a.status = teks_bersih(&a.status);
    a.sumber_dana = teks_bersih(&a.sumber_dana);
    a.jenis_pompa = teks_bersih(&a.jenis_pompa);
    a.fungsi = teks_bersih(&a.fungsi).map(|s| s.to_ascii_lowercase());
    if let Some(fungsi) = &a.fungsi {
        if !matches!(fungsi.as_str(), "transmisi" | "distribusi") {
            galat.push(format!("fungsi pipa tidak dikenal: {fungsi}"));
        }
        if f.feature_type != "pipa" {
            galat.push("fungsi hanya untuk pipa".to_string());
        }
    }

    let ak = &mut f.akurasi;
    ak.metode = teks_bersih(&ak.metode);
    ak.alat_aplikasi = teks_bersih(&ak.alat_aplikasi);
    ak.foto_ref = teks_bersih(&ak.foto_ref);
    ak.catatan = teks_bersih(&ak.catatan);
    ak.waktu_ambil = teks_bersih(&ak.waktu_ambil).map(|w| normalisasi_waktu_ambil(&w));
    if ak.akurasi_m.is_some() {
        // QField mencatat akurasi GNSS tanpa selalu mengisi metode/alat.
        if ak.metode.is_none() {
            ak.metode = Some("gnss_ponsel".to_string());
        }
        if ak.alat_aplikasi.is_none() {
            ak.alat_aplikasi = Some("QField".to_string());
        }
    }
    let isian = AkurasiMasukan {
        akurasi_m: ak.akurasi_m,
        metode: ak.metode.clone(),
        alat_aplikasi: ak.alat_aplikasi.clone(),
        waktu_ambil: ak.waktu_ambil.clone(),
        foto_bercap_waktu: Some(ak.foto_bercap_waktu),
        foto_ref: ak.foto_ref.clone(),
        catatan: ak.catatan.clone(),
    };
    if let Err(pesan) = isian.validasi() {
        galat.push(pesan);
    }

    let Ok(jenis) = FeatureType::parse(&f.feature_type) else {
        if f.feature_type.is_empty() {
            galat.push(format!(
                "feature_type wajib diisi untuk layer {} (mis. reservoir, bronkaptering, pompa, sumur_bor)",
                f.layer
            ));
        } else {
            galat.push(format!("jenis fitur tidak dikenal: {}", f.feature_type));
        }
        return galat;
    };
    if layer_untuk(jenis.as_str()) != f.layer {
        galat.push(format!(
            "jenis {} tidak berada di layer {} (seharusnya {})",
            jenis.as_str(),
            f.layer,
            layer_untuk(jenis.as_str())
        ));
    }
    match &f.geometry {
        None => galat.push("geometri kosong".to_string()),
        Some(geom) => match normalisasi_geometri(jenis, geom) {
            Ok(normal) => {
                // Layer pipa GeoPackage bertipe MultiLineString; satu
                // bagian dikembalikan menjadi LineString seperti data
                // server supaya perbandingan tidak menganggapnya berubah.
                f.geometry = Some(match (
                    normal.get("type").and_then(Value::as_str),
                    normal.get("coordinates").and_then(Value::as_array),
                ) {
                    (Some("MultiLineString"), Some(bagian)) if bagian.len() == 1 => {
                        json!({ "type": "LineString", "coordinates": bagian[0] })
                    }
                    _ => normal,
                });
            }
            Err(e) => galat.push(format!("geometri tidak valid: {}", pesan_aset(&e))),
        },
    }
    let atribut_aset = f.atribut.ke_atribut_aset();
    if let Some(kondisi) = atribut_aset.kondisi.as_deref() {
        if let Err(e) = periksa_kondisi(kondisi) {
            galat.push(pesan_aset(&e));
        }
    }
    if let Err(e) = periksa_atribut(jenis, &atribut_aset) {
        galat.push(pesan_aset(&e));
    }
    galat
}

/// Bulatkan koordinat geometri ke 7 desimal (sekitar 1 cm) untuk
/// perbandingan dan sidik, supaya beda derau floating point dari
/// QGIS/QField tidak dianggap perubahan.
fn bulatkan_koordinat(v: &Value) -> Value {
    match v {
        Value::Number(n) => match n.as_f64() {
            Some(x) => json!((x * 1e7).round() / 1e7),
            None => v.clone(),
        },
        Value::Array(isi) => Value::Array(isi.iter().map(bulatkan_koordinat).collect()),
        lain => lain.clone(),
    }
}

/// Bentuk kanonis isi satu fitur untuk perbandingan dan sidik. Tidak
/// memuat sidik itu sendiri dan tidak memuat layer (turunan jenis).
pub fn isi_kanonis(f: &FiturLapangan) -> Value {
    // Samakan bawaan yang diisi normalisasi hasil lapangan, supaya
    // baris existing yang belum punya metode/alat/status tidak dianggap
    // berubah hanya karena bawaan QField terisi saat impor.
    let mut atribut = f.atribut.clone();
    if atribut.status.is_none() {
        atribut.status = Some("aktif".to_string());
    }
    let mut akurasi = f.akurasi.clone();
    if akurasi.akurasi_m.is_some() {
        if akurasi.metode.is_none() {
            akurasi.metode = Some("gnss_ponsel".to_string());
        }
        if akurasi.alat_aplikasi.is_none() {
            akurasi.alat_aplikasi = Some("QField".to_string());
        }
    }
    if let Some(waktu) = &akurasi.waktu_ambil {
        akurasi.waktu_ambil = Some(normalisasi_waktu_ambil(waktu));
    }
    json!({
        "feature_type": f.feature_type,
        "geometry": f.geometry.as_ref().map(|g| json!({
            "type": g.get("type"),
            "coordinates": g.get("coordinates").map(bulatkan_koordinat),
        })),
        "atribut": serde_json::to_value(&atribut).unwrap_or(Value::Null),
        "akurasi": serde_json::to_value(&akurasi).unwrap_or(Value::Null),
    })
}

/// Sidik isi baris (FNV-1a 64 bit, hex). Bukan sidik keamanan; hanya
/// penanda "isi berubah sejak ekspor".
pub fn sidik_fitur(f: &FiturLapangan) -> String {
    let teks = isi_kanonis(f).to_string();
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in teks.bytes() {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("{hash:016x}")
}

/// Nama bidang yang berbeda antara dua isi fitur, untuk pratinjau.
pub fn bidang_berbeda(baru: &FiturLapangan, lama: &FiturLapangan) -> Vec<String> {
    let mut beda = Vec::new();
    let geom_baru = baru.geometry.as_ref().map(|g| {
        json!({ "type": g.get("type"), "coordinates": g.get("coordinates").map(bulatkan_koordinat) })
    });
    let geom_lama = lama.geometry.as_ref().map(|g| {
        json!({ "type": g.get("type"), "coordinates": g.get("coordinates").map(bulatkan_koordinat) })
    });
    if geom_baru != geom_lama {
        beda.push("geometri".to_string());
    }
    let kanonis_baru = isi_kanonis(baru);
    let kanonis_lama = isi_kanonis(lama);
    let atribut_baru = kanonis_baru["atribut"].clone();
    let atribut_lama = kanonis_lama["atribut"].clone();
    if let (Value::Object(b), Value::Object(l)) = (&atribut_baru, &atribut_lama) {
        for (kunci, nilai) in b {
            if l.get(kunci) != Some(nilai) {
                beda.push(kunci.clone());
            }
        }
    }
    let akurasi_baru = kanonis_baru["akurasi"].clone();
    let akurasi_lama = kanonis_lama["akurasi"].clone();
    if let (Value::Object(b), Value::Object(l)) = (&akurasi_baru, &akurasi_lama) {
        for (kunci, nilai) in b {
            if l.get(kunci) != Some(nilai) {
                beda.push(match kunci.as_str() {
                    "metode" => "metode_akurasi".to_string(),
                    "catatan" => "catatan_lapangan".to_string(),
                    lain => lain.to_string(),
                });
            }
        }
    }
    beda
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum KlasifikasiImpor {
    Baru,
    Berubah,
    Duplikat,
    Konflik,
    TidakBerubah,
}

impl KlasifikasiImpor {
    pub fn as_str(self) -> &'static str {
        match self {
            KlasifikasiImpor::Baru => "baru",
            KlasifikasiImpor::Berubah => "berubah",
            KlasifikasiImpor::Duplikat => "duplikat",
            KlasifikasiImpor::Konflik => "konflik",
            KlasifikasiImpor::TidakBerubah => "tidak_berubah",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "baru" => Some(KlasifikasiImpor::Baru),
            "berubah" => Some(KlasifikasiImpor::Berubah),
            "duplikat" => Some(KlasifikasiImpor::Duplikat),
            "konflik" => Some(KlasifikasiImpor::Konflik),
            "tidak_berubah" => Some(KlasifikasiImpor::TidakBerubah),
            _ => None,
        }
    }

    /// Hanya baru dan berubah yang diterapkan saat commit; duplikat,
    /// konflik, dan tidak berubah dilewati dan dilaporkan.
    pub fn diterapkan(self) -> bool {
        matches!(self, KlasifikasiImpor::Baru | KlasifikasiImpor::Berubah)
    }
}

/// Konteks server untuk mengklasifikasikan satu baris hasil lapangan.
/// Diisi pipa-store dari database; logika keputusannya di sini supaya
/// teruji tanpa database.
#[derive(Debug, Clone, Default)]
pub struct KonteksKlasifikasi {
    /// Unit tujuan impor.
    pub network_id: i64,
    /// Isi fitur existing yang cocok (arsgis_id/kode_aset) di unit ini.
    pub existing: Option<FiturLapangan>,
    /// arsgis_id/kode_aset disebut tetapi tidak ditemukan di unit ini
    /// (terhapus, milik unit lain, atau tidak pernah ada).
    pub rujukan_tidak_ditemukan: bool,
    /// Baris yang sama sudah muncul lebih dulu di berkas ini.
    pub duplikat_dalam_berkas: bool,
    /// Titik/garis existing sejenis yang nyaris sama (untuk fitur baru):
    /// (kode_aset, jarak meter; 0 untuk geometri garis yang sama).
    pub cocok_dekat: Option<(String, f64)>,
    /// Dalam batas desa unit: Some(true/false), None bila poligon
    /// batas desa belum tersedia.
    pub dalam_batas: Option<bool>,
    /// Galat isian hasil `normalisasi_dan_validasi`.
    pub galat: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HasilKlasifikasi {
    pub klasifikasi: KlasifikasiImpor,
    pub alasan: Vec<String>,
    pub perubahan: Vec<String>,
    pub peringatan: Vec<String>,
}

/// Klasifikasikan satu baris hasil lapangan terhadap data server.
/// Urutan pemeriksaan: galat isian dan rujukan salah menjadi konflik;
/// duplikat dalam berkas dan titik nyaris sama menjadi duplikat;
/// di luar batas desa menjadi konflik; isi sama menjadi tidak
/// berubah; berubah di server sejak ekspor menjadi konflik; sisanya
/// baru/berubah. Akurasi melebihi batas KAK hanya peringatan
/// (tahap 2), tidak menghalangi penerapan.
pub fn klasifikasikan(
    masuk: &FiturLapangan,
    konteks: &KonteksKlasifikasi,
) -> HasilKlasifikasi {
    let mut peringatan = Vec::new();
    if akurasi_melebihi_batas(&masuk.feature_type, masuk.akurasi.akurasi_m) {
        if let (Some(batas), Some(nilai)) = (
            batas_akurasi_m(&masuk.feature_type),
            masuk.akurasi.akurasi_m,
        ) {
            peringatan.push(format!(
                "akurasi {nilai} m melebihi batas {batas} m untuk {}",
                masuk.feature_type
            ));
        }
    }
    let hasil = |klasifikasi, alasan: Vec<String>, perubahan: Vec<String>| HasilKlasifikasi {
        klasifikasi,
        alasan,
        perubahan,
        peringatan: peringatan.clone(),
    };

    if !konteks.galat.is_empty() {
        return hasil(KlasifikasiImpor::Konflik, konteks.galat.clone(), Vec::new());
    }
    if let Some(network_id) = masuk.network_id {
        if network_id != konteks.network_id {
            return hasil(
                KlasifikasiImpor::Konflik,
                vec![format!(
                    "baris ini milik unit {network_id}, bukan unit tujuan {}",
                    konteks.network_id
                )],
                Vec::new(),
            );
        }
    }
    if konteks.rujukan_tidak_ditemukan {
        return hasil(
            KlasifikasiImpor::Konflik,
            vec![
                "arsgis_id/kode_aset tidak ditemukan di unit ini (mungkin terhapus atau milik unit lain)"
                    .to_string(),
            ],
            Vec::new(),
        );
    }
    if konteks.duplikat_dalam_berkas {
        return hasil(
            KlasifikasiImpor::Duplikat,
            vec!["baris yang sama sudah muncul lebih dulu di berkas ini".to_string()],
            Vec::new(),
        );
    }
    match konteks.dalam_batas {
        Some(false) => {
            return hasil(
                KlasifikasiImpor::Konflik,
                vec!["geometri berada di luar batas desa unit".to_string()],
                Vec::new(),
            );
        }
        None => {
            return hasil(
                KlasifikasiImpor::Konflik,
                vec![
                    "batas desa unit belum tersedia, sehingga posisi tidak bisa diperiksa"
                        .to_string(),
                ],
                Vec::new(),
            );
        }
        Some(true) => {}
    }

    match &konteks.existing {
        None => {
            if let Some((kode, jarak)) = &konteks.cocok_dekat {
                return hasil(
                    KlasifikasiImpor::Duplikat,
                    vec![format!(
                        "nyaris sama dengan aset existing {kode} (jarak {jarak:.1} m); periksa apakah ini aset yang sama"
                    )],
                    Vec::new(),
                );
            }
            hasil(KlasifikasiImpor::Baru, Vec::new(), Vec::new())
        }
        Some(existing) => {
            if let (Some(kode_masuk), Some(kode_existing)) =
                (&masuk.kode_aset, &existing.kode_aset)
            {
                if kode_masuk != kode_existing {
                    return hasil(
                        KlasifikasiImpor::Konflik,
                        vec![format!(
                            "kode_aset {kode_masuk} tidak cocok dengan aset {kode_existing}"
                        )],
                        Vec::new(),
                    );
                }
            }
            if masuk.feature_type != existing.feature_type {
                return hasil(
                    KlasifikasiImpor::Konflik,
                    vec![format!(
                        "jenis berubah dari {} menjadi {}; ubah jenis lewat editor aset, bukan impor lapangan",
                        existing.feature_type, masuk.feature_type
                    )],
                    Vec::new(),
                );
            }
            let perubahan = bidang_berbeda(masuk, existing);
            if perubahan.is_empty() {
                return hasil(KlasifikasiImpor::TidakBerubah, Vec::new(), perubahan);
            }
            if let Some(sidik_ekspor) = &masuk.sidik_ekspor {
                if *sidik_ekspor != sidik_fitur(existing) {
                    return hasil(
                        KlasifikasiImpor::Konflik,
                        vec![
                            "data aset ini berubah di server sejak paket diekspor; ekspor paket baru lalu periksa ulang di lapangan"
                                .to_string(),
                        ],
                        perubahan,
                    );
                }
            }
            hasil(KlasifikasiImpor::Berubah, Vec::new(), perubahan)
        }
    }
}

// ---------------------------------------------------------------------------
// GeoJSON
// ---------------------------------------------------------------------------

fn properti_fitur(f: &FiturLapangan) -> Value {
    let a = &f.atribut;
    let ak = &f.akurasi;
    json!({
        "layer": f.layer,
        "arsgis_id": f.arsgis_id,
        "kode_aset": f.kode_aset,
        "network_id": f.network_id,
        "feature_type": f.feature_type,
        "nama": a.nama,
        "diameter_mm": a.diameter_mm,
        "material": a.material,
        "tahun_pasang": a.tahun_pasang,
        "kondisi": a.kondisi,
        "status": a.status,
        "kapasitas_m3": a.kapasitas_m3,
        "debit_lps": a.debit_lps,
        "elevasi_m": a.elevasi_m,
        "tahun_bangun": a.tahun_bangun,
        "sumber_dana": a.sumber_dana,
        "head_m": a.head_m,
        "daya_kw": a.daya_kw,
        "kedalaman_m": a.kedalaman_m,
        "jenis_pompa": a.jenis_pompa,
        "fungsi": a.fungsi,
        "akurasi_m": ak.akurasi_m,
        "metode_akurasi": ak.metode,
        "alat_aplikasi": ak.alat_aplikasi,
        "waktu_ambil": ak.waktu_ambil,
        "foto_ref": ak.foto_ref,
        "foto_baru": Value::Null,
        "foto_bercap_waktu": ak.foto_bercap_waktu,
        "catatan_lapangan": ak.catatan,
        "batas_akurasi_m": batas_akurasi_m(&f.feature_type),
        "sidik_ekspor": f.sidik_ekspor,
    })
}

/// Paket sebagai GeoJSON FeatureCollection satu berkas. Layer dibedakan
/// properti `layer`; keterangan paket di anggota asing `info_paket`.
pub fn paket_ke_geojson(paket: &PaketLapangan) -> Value {
    let mut features: Vec<Value> = paket
        .fitur
        .iter()
        .map(|f| {
            json!({
                "type": "Feature",
                "geometry": f.geometry,
                "properties": properti_fitur(f),
            })
        })
        .collect();
    if let Some(batas) = &paket.batas_desa {
        features.push(json!({
            "type": "Feature",
            "geometry": batas.geometry,
            "properties": {
                "layer": LAYER_BATAS_DESA,
                "kode_bps": batas.kode_bps,
                "kecamatan": batas.kecamatan,
                "desa": batas.desa,
            },
        }));
    }
    json!({
        "type": "FeatureCollection",
        "info_paket": serde_json::to_value(&paket.info).unwrap_or(Value::Null),
        "features": features,
    })
}

fn ambil_teks(props: &Map<String, Value>, kunci: &str) -> Option<String> {
    match props.get(kunci) {
        Some(Value::String(s)) => teks_bersih(&Some(s.clone())),
        Some(Value::Number(n)) => Some(n.to_string()),
        _ => None,
    }
}

fn ambil_i64(props: &Map<String, Value>, kunci: &str) -> Option<i64> {
    match props.get(kunci) {
        Some(Value::Number(n)) => n.as_i64().or_else(|| n.as_f64().map(|x| x.round() as i64)),
        Some(Value::String(s)) => s
            .trim()
            .parse::<i64>()
            .ok()
            .or_else(|| s.trim().parse::<f64>().ok().map(|x| x.round() as i64)),
        _ => None,
    }
}

fn ambil_f64(props: &Map<String, Value>, kunci: &str) -> Option<f64> {
    match props.get(kunci) {
        Some(Value::Number(n)) => n.as_f64().filter(|x| x.is_finite()),
        Some(Value::String(s)) => s.trim().replace(',', ".").parse::<f64>().ok().filter(|x| x.is_finite()),
        _ => None,
    }
}

fn ambil_bool(props: &Map<String, Value>, kunci: &str) -> bool {
    match props.get(kunci) {
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_i64().is_some_and(|x| x != 0),
        Some(Value::String(s)) => matches!(s.trim().to_ascii_lowercase().as_str(), "true" | "1" | "ya"),
        _ => false,
    }
}

/// Satu fitur dari properti GeoJSON/atribut GeoPackage yang sudah
/// dinormalkan menjadi peta JSON. Dipakai bersama pembaca GeoJSON dan
/// GeoPackage supaya pemetaan atributnya satu.
pub fn fitur_dari_properti(
    layer: &str,
    geometry: Option<Value>,
    props: &Map<String, Value>,
) -> FiturLapangan {
    let foto_baru = ambil_teks(props, "foto_baru");
    let foto_ref = foto_baru.clone().or_else(|| ambil_teks(props, "foto_ref"));
    FiturLapangan {
        layer: ambil_teks(props, "layer").unwrap_or_else(|| layer.to_string()),
        arsgis_id: ambil_i64(props, "arsgis_id"),
        kode_aset: ambil_teks(props, "kode_aset"),
        network_id: ambil_i64(props, "network_id"),
        feature_type: ambil_teks(props, "feature_type").unwrap_or_default(),
        geometry,
        atribut: AtributLapangan {
            nama: ambil_teks(props, "nama"),
            diameter_mm: ambil_i64(props, "diameter_mm"),
            material: ambil_teks(props, "material"),
            tahun_pasang: ambil_i64(props, "tahun_pasang"),
            kondisi: ambil_teks(props, "kondisi"),
            status: ambil_teks(props, "status"),
            kapasitas_m3: ambil_f64(props, "kapasitas_m3"),
            debit_lps: ambil_f64(props, "debit_lps"),
            elevasi_m: ambil_f64(props, "elevasi_m"),
            tahun_bangun: ambil_i64(props, "tahun_bangun"),
            sumber_dana: ambil_teks(props, "sumber_dana"),
            head_m: ambil_f64(props, "head_m"),
            daya_kw: ambil_f64(props, "daya_kw"),
            kedalaman_m: ambil_f64(props, "kedalaman_m"),
            jenis_pompa: ambil_teks(props, "jenis_pompa"),
            fungsi: ambil_teks(props, "fungsi"),
        },
        akurasi: AkurasiLapangan {
            akurasi_m: ambil_f64(props, "akurasi_m"),
            metode: ambil_teks(props, "metode_akurasi").or_else(|| ambil_teks(props, "metode")),
            alat_aplikasi: ambil_teks(props, "alat_aplikasi"),
            waktu_ambil: ambil_teks(props, "waktu_ambil"),
            foto_bercap_waktu: ambil_bool(props, "foto_bercap_waktu") || foto_baru.is_some(),
            foto_ref,
            catatan: ambil_teks(props, "catatan_lapangan").or_else(|| ambil_teks(props, "catatan")),
        },
        sidik_ekspor: ambil_teks(props, "sidik_ekspor"),
        galat_parse: None,
    }
}

/// Hasil baca berkas hasil lapangan (GeoJSON atau GeoPackage).
#[derive(Debug, Clone, Default, PartialEq)]
pub struct HasilBacaLapangan {
    pub fitur: Vec<FiturLapangan>,
    /// Baris layer batas_desa yang diabaikan (acuan baca-saja).
    pub batas_diabaikan: usize,
    /// Keterangan paket bila berkas membawanya.
    pub info: Option<InfoPaket>,
}

/// Baca GeoJSON hasil lapangan: FeatureCollection atau satu Feature.
/// Berkas yang bukan GeoJSON ditolak utuh; baris yang rusak tetap
/// dikembalikan dengan `galat_parse` supaya masuk staging konflik.
pub fn baca_geojson_lapangan(bytes: &[u8]) -> Result<HasilBacaLapangan, String> {
    let nilai: Value = serde_json::from_slice(bytes)
        .map_err(|e| format!("berkas bukan GeoJSON yang valid: {e}"))?;
    let (daftar, info) = match nilai.get("type").and_then(Value::as_str) {
        Some("FeatureCollection") => {
            let daftar = nilai
                .get("features")
                .and_then(Value::as_array)
                .cloned()
                .ok_or("GeoJSON FeatureCollection tanpa daftar features")?;
            let info = nilai
                .get("info_paket")
                .and_then(|v| serde_json::from_value::<InfoPaket>(v.clone()).ok());
            (daftar, info)
        }
        Some("Feature") => (vec![nilai.clone()], None),
        _ => {
            return Err(
                "GeoJSON harus FeatureCollection atau Feature hasil paket lapangan".to_string(),
            )
        }
    };
    let mut hasil = HasilBacaLapangan { info, ..Default::default() };
    for fitur in &daftar {
        let props = fitur
            .get("properties")
            .and_then(Value::as_object)
            .cloned()
            .unwrap_or_default();
        let layer = ambil_teks(&props, "layer").unwrap_or_default();
        if layer == LAYER_BATAS_DESA {
            hasil.batas_diabaikan += 1;
            continue;
        }
        let geometry = fitur.get("geometry").cloned().filter(|g| !g.is_null());
        let mut f = fitur_dari_properti(&layer, geometry, &props);
        if fitur.get("type").and_then(Value::as_str) != Some("Feature") {
            f.galat_parse = Some("baris GeoJSON bukan Feature".to_string());
        }
        hasil.fitur.push(f);
    }
    Ok(hasil)
}

// ---------------------------------------------------------------------------
// Geometri GeoPackage: header GP + WKB
// ---------------------------------------------------------------------------

/// Tipe geometri WKB untuk geometri GeoJSON yang didukung paket.
fn tipe_wkb(tipe_geojson: &str) -> Option<u32> {
    match tipe_geojson {
        "Point" => Some(1),
        "LineString" => Some(2),
        "Polygon" => Some(3),
        "MultiLineString" => Some(5),
        "MultiPolygon" => Some(6),
        _ => None,
    }
}

fn tulis_posisi(out: &mut Vec<u8>, posisi: &Value) -> Result<(), String> {
    let arr = posisi
        .as_array()
        .filter(|a| a.len() >= 2)
        .ok_or("koordinat geometri tidak valid")?;
    for sumbu in &arr[..2] {
        let nilai = sumbu.as_f64().filter(|x| x.is_finite()).ok_or("koordinat geometri tidak valid")?;
        out.extend_from_slice(&nilai.to_le_bytes());
    }
    Ok(())
}

fn tulis_garis(out: &mut Vec<u8>, garis: &Value) -> Result<(), String> {
    let titik = garis.as_array().ok_or("koordinat garis tidak valid")?;
    out.extend_from_slice(&(titik.len() as u32).to_le_bytes());
    for posisi in titik {
        tulis_posisi(out, posisi)?;
    }
    Ok(())
}

fn tulis_poligon(out: &mut Vec<u8>, poligon: &Value) -> Result<(), String> {
    let cincin = poligon.as_array().ok_or("koordinat poligon tidak valid")?;
    out.extend_from_slice(&(cincin.len() as u32).to_le_bytes());
    for garis in cincin {
        tulis_garis(out, garis)?;
    }
    Ok(())
}

fn tulis_wkb(out: &mut Vec<u8>, geometry: &Value) -> Result<(), String> {
    let tipe = geometry
        .get("type")
        .and_then(Value::as_str)
        .ok_or("geometri tanpa type")?;
    let kode = tipe_wkb(tipe).ok_or_else(|| format!("tipe geometri tidak didukung: {tipe}"))?;
    let koordinat = geometry.get("coordinates").ok_or("geometri tanpa coordinates")?;
    out.push(1); // little-endian
    out.extend_from_slice(&kode.to_le_bytes());
    match tipe {
        "Point" => tulis_posisi(out, koordinat)?,
        "LineString" => tulis_garis(out, koordinat)?,
        "Polygon" => tulis_poligon(out, koordinat)?,
        "MultiLineString" => {
            let daftar = koordinat.as_array().ok_or("koordinat MultiLineString tidak valid")?;
            out.extend_from_slice(&(daftar.len() as u32).to_le_bytes());
            for garis in daftar {
                tulis_wkb(out, &json!({ "type": "LineString", "coordinates": garis }))?;
            }
        }
        "MultiPolygon" => {
            let daftar = koordinat.as_array().ok_or("koordinat MultiPolygon tidak valid")?;
            out.extend_from_slice(&(daftar.len() as u32).to_le_bytes());
            for poligon in daftar {
                tulis_wkb(out, &json!({ "type": "Polygon", "coordinates": poligon }))?;
            }
        }
        _ => unreachable!(),
    }
    Ok(())
}

/// Seluruh posisi [lon, lat] dalam geometri, untuk envelope.
fn kumpulkan_posisi(v: &Value, out: &mut Vec<(f64, f64)>) {
    if let Some(arr) = v.as_array() {
        if arr.len() >= 2 && arr[0].is_number() && arr[1].is_number() {
            if let (Some(lon), Some(lat)) = (arr[0].as_f64(), arr[1].as_f64()) {
                out.push((lon, lat));
            }
            return;
        }
        for isi in arr {
            kumpulkan_posisi(isi, out);
        }
    }
}

/// Envelope [min_x, max_x, min_y, max_y] geometri GeoJSON.
pub fn envelope_geometri(geometry: &Value) -> Option<[f64; 4]> {
    let mut posisi = Vec::new();
    if let Some(koordinat) = geometry.get("coordinates") {
        kumpulkan_posisi(koordinat, &mut posisi);
    }
    if posisi.is_empty() {
        return None;
    }
    let mut env = [f64::MAX, f64::MIN, f64::MAX, f64::MIN];
    for (lon, lat) in posisi {
        env[0] = env[0].min(lon);
        env[1] = env[1].max(lon);
        env[2] = env[2].min(lat);
        env[3] = env[3].max(lat);
    }
    Some(env)
}

/// Blob geometri GeoPackage: magic `GP`, versi 0, flags (envelope XY),
/// srs_id 4326, envelope, lalu WKB little-endian.
pub fn geometri_ke_blob_gpkg(geometry: &Value) -> Result<Vec<u8>, String> {
    let envelope = envelope_geometri(geometry).ok_or("geometri tanpa koordinat")?;
    let mut out = Vec::new();
    out.extend_from_slice(b"GP");
    out.push(0); // versi header
    out.push(0b0000_0010); // flags: envelope XY (indikator 1), tidak kosong, standar
    out.extend_from_slice(&4326i32.to_le_bytes());
    for nilai in envelope {
        out.extend_from_slice(&nilai.to_le_bytes());
    }
    tulis_wkb(&mut out, geometry)?;
    Ok(out)
}

struct PembacaWkb<'a> {
    bytes: &'a [u8],
    pos: usize,
    little_endian: bool,
}

impl<'a> PembacaWkb<'a> {
    fn ambil(&mut self, jumlah: usize) -> Result<&'a [u8], String> {
        let akhir = self.pos.checked_add(jumlah).ok_or("WKB rusak")?;
        let potong = self.bytes.get(self.pos..akhir).ok_or("WKB terpotong")?;
        self.pos = akhir;
        Ok(potong)
    }

    fn u32(&mut self) -> Result<u32, String> {
        let b = self.ambil(4)?;
        let arr: [u8; 4] = b.try_into().map_err(|_| "WKB rusak")?;
        Ok(if self.little_endian {
            u32::from_le_bytes(arr)
        } else {
            u32::from_be_bytes(arr)
        })
    }

    fn f64(&mut self) -> Result<f64, String> {
        let b = self.ambil(8)?;
        let arr: [u8; 8] = b.try_into().map_err(|_| "WKB rusak")?;
        let nilai = if self.little_endian {
            f64::from_le_bytes(arr)
        } else {
            f64::from_be_bytes(arr)
        };
        if !nilai.is_finite() {
            return Err("koordinat WKB tidak valid".to_string());
        }
        Ok(nilai)
    }

    fn posisi(&mut self, dimensi: usize) -> Result<Value, String> {
        let lon = self.f64()?;
        let lat = self.f64()?;
        for _ in 2..dimensi {
            self.f64()?;
        }
        if !(-180.0..=180.0).contains(&lon) || !(-90.0..=90.0).contains(&lat) {
            return Err(format!("koordinat di luar rentang derajat: [{lon}, {lat}]"));
        }
        Ok(json!([lon, lat]))
    }

    fn garis(&mut self, dimensi: usize) -> Result<Value, String> {
        let jumlah = self.u32()? as usize;
        if jumlah > 1_000_000 {
            return Err("jumlah titik WKB tidak wajar".to_string());
        }
        let mut titik = Vec::with_capacity(jumlah.min(10_000));
        for _ in 0..jumlah {
            titik.push(self.posisi(dimensi)?);
        }
        Ok(Value::Array(titik))
    }

    fn poligon(&mut self, dimensi: usize) -> Result<Value, String> {
        let cincin = self.u32()? as usize;
        if cincin > 10_000 {
            return Err("jumlah cincin WKB tidak wajar".to_string());
        }
        let mut daftar = Vec::new();
        for _ in 0..cincin {
            daftar.push(self.garis(dimensi)?);
        }
        Ok(Value::Array(daftar))
    }

    fn geometri(&mut self) -> Result<Value, String> {
        let urutan = self.ambil(1)?[0];
        self.little_endian = match urutan {
            1 => true,
            0 => false,
            _ => return Err("WKB rusak: penanda urutan byte tidak dikenal".to_string()),
        };
        let kode_mentah = self.u32()?;
        // EWKB: bit tinggi menandai Z/M/SRID. ISO WKB: kode +1000 (Z),
        // +2000 (M), +3000 (ZM). Keduanya dinormalkan ke 2D.
        let mut dimensi = 2usize;
        let mut kode = kode_mentah;
        if kode_mentah & 0x8000_0000 != 0 {
            dimensi += 1;
        }
        if kode_mentah & 0x4000_0000 != 0 {
            dimensi += 1;
        }
        if kode_mentah & 0x2000_0000 != 0 {
            self.u32()?; // SRID EWKB, dilewati
        }
        kode &= 0x1fff_ffff;
        if kode >= 3000 {
            dimensi = 4;
            kode -= 3000;
        } else if kode >= 2000 {
            dimensi = 3;
            kode -= 2000;
        } else if kode >= 1000 {
            dimensi = 3;
            kode -= 1000;
        }
        let (tipe, koordinat) = match kode {
            1 => ("Point", self.posisi(dimensi)?),
            2 => ("LineString", self.garis(dimensi)?),
            3 => ("Polygon", self.poligon(dimensi)?),
            5 => {
                let jumlah = self.u32()? as usize;
                if jumlah > 10_000 {
                    return Err("jumlah bagian WKB tidak wajar".to_string());
                }
                let mut daftar = Vec::new();
                for _ in 0..jumlah {
                    let bagian = self.geometri()?;
                    if bagian.get("type").and_then(Value::as_str) != Some("LineString") {
                        return Err("MultiLineString berisi bagian bukan garis".to_string());
                    }
                    daftar.push(bagian["coordinates"].clone());
                }
                ("MultiLineString", Value::Array(daftar))
            }
            6 => {
                let jumlah = self.u32()? as usize;
                if jumlah > 10_000 {
                    return Err("jumlah bagian WKB tidak wajar".to_string());
                }
                let mut daftar = Vec::new();
                for _ in 0..jumlah {
                    let bagian = self.geometri()?;
                    if bagian.get("type").and_then(Value::as_str) != Some("Polygon") {
                        return Err("MultiPolygon berisi bagian bukan poligon".to_string());
                    }
                    daftar.push(bagian["coordinates"].clone());
                }
                ("MultiPolygon", Value::Array(daftar))
            }
            lain => return Err(format!("tipe geometri WKB tidak didukung: {lain}")),
        };
        Ok(json!({ "type": tipe, "coordinates": koordinat }))
    }
}

/// Baca blob geometri GeoPackage (header GP + WKB) atau WKB polos
/// menjadi geometri GeoJSON 2D.
pub fn blob_gpkg_ke_geometri(blob: &[u8]) -> Result<Value, String> {
    if blob.len() < 5 {
        return Err("blob geometri kosong atau terpotong".to_string());
    }
    let wkb = if &blob[..2] == b"GP" {
        let flags = blob[3];
        let kosong = flags & 0b0001_0000 != 0;
        if kosong {
            return Err("geometri kosong".to_string());
        }
        let indikator_envelope = (flags >> 1) & 0b111;
        let ukuran_envelope = match indikator_envelope {
            0 => 0,
            1 => 32,
            2 | 3 => 48,
            4 => 64,
            _ => return Err("header GeoPackage rusak: indikator envelope tidak dikenal".to_string()),
        };
        let awal_wkb = 8 + ukuran_envelope;
        blob.get(awal_wkb..).ok_or("header GeoPackage terpotong")?
    } else {
        blob
    };
    let mut pembaca = PembacaWkb { bytes: wkb, pos: 0, little_endian: true };
    pembaca.geometri()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sr_baru() -> FiturLapangan {
        FiturLapangan {
            layer: LAYER_SR.to_string(),
            feature_type: "sr".to_string(),
            geometry: Some(json!({ "type": "Point", "coordinates": [107.1, -6.8] })),
            atribut: AtributLapangan { nama: Some("SR Contoh".into()), ..Default::default() },
            akurasi: AkurasiLapangan { akurasi_m: Some(3.5), ..Default::default() },
            ..Default::default()
        }
    }

    fn konteks_dasar() -> KonteksKlasifikasi {
        KonteksKlasifikasi { network_id: 7, dalam_batas: Some(true), ..Default::default() }
    }

    #[test]
    fn layer_dan_jenis_bawaan() {
        assert_eq!(layer_untuk("sr"), "sr");
        assert_eq!(layer_untuk("hidran_umum"), "hidran_umum");
        assert_eq!(layer_untuk("pipa"), "pipa");
        assert_eq!(layer_untuk("reservoir"), "aset");
        assert_eq!(jenis_bawaan_layer("aset"), None);
    }

    #[test]
    fn normalisasi_melengkapi_metadata_qfield() {
        let mut f = sr_baru();
        f.akurasi.waktu_ambil = Some("2026-12-22 09:30:00".into());
        assert!(normalisasi_dan_validasi(&mut f).is_empty());
        assert_eq!(f.akurasi.metode.as_deref(), Some("gnss_ponsel"));
        assert_eq!(f.akurasi.alat_aplikasi.as_deref(), Some("QField"));
        assert_eq!(f.akurasi.waktu_ambil.as_deref(), Some("2026-12-22T09:30:00+07:00"));
    }

    #[test]
    fn validasi_menolak_jenis_layer_dan_atribut_wajib() {
        let mut f = sr_baru();
        f.layer = LAYER_ASET.to_string();
        f.atribut.nama = None;
        let galat = normalisasi_dan_validasi(&mut f);
        assert!(galat.iter().any(|g| g.contains("tidak berada di layer")), "{galat:?}");
        assert!(galat.iter().any(|g| g.contains("nama")), "{galat:?}");
    }

    #[test]
    fn klasifikasi_baru_duplikat_dan_luar_batas() {
        let f = sr_baru();
        assert_eq!(klasifikasikan(&f, &konteks_dasar()).klasifikasi, KlasifikasiImpor::Baru);

        let mut k = konteks_dasar();
        k.cocok_dekat = Some(("0001-sr-000001".into(), 0.8));
        let hasil = klasifikasikan(&f, &k);
        assert_eq!(hasil.klasifikasi, KlasifikasiImpor::Duplikat);
        assert!(hasil.alasan[0].contains("0001-sr-000001"));

        let mut k = konteks_dasar();
        k.dalam_batas = Some(false);
        assert_eq!(klasifikasikan(&f, &k).klasifikasi, KlasifikasiImpor::Konflik);

        let mut k = konteks_dasar();
        k.dalam_batas = None;
        assert_eq!(klasifikasikan(&f, &k).klasifikasi, KlasifikasiImpor::Konflik);
    }

    #[test]
    fn klasifikasi_berubah_tidak_berubah_dan_konflik_sidik() {
        let mut existing = sr_baru();
        existing.arsgis_id = Some(11);
        existing.kode_aset = Some("0001-sr-000011".into());
        existing.network_id = Some(7);

        // Isi sama persis: tidak berubah.
        let mut masuk = existing.clone();
        masuk.sidik_ekspor = Some(sidik_fitur(&existing));
        let mut k = konteks_dasar();
        k.existing = Some(existing.clone());
        assert_eq!(klasifikasikan(&masuk, &k).klasifikasi, KlasifikasiImpor::TidakBerubah);

        // Berubah dengan sidik ekspor yang masih cocok: berubah.
        masuk.atribut.kondisi = Some("rusak_ringan".into());
        let hasil = klasifikasikan(&masuk, &k);
        assert_eq!(hasil.klasifikasi, KlasifikasiImpor::Berubah);
        assert_eq!(hasil.perubahan, vec!["kondisi".to_string()]);

        // Server berubah sejak ekspor (sidik tidak cocok): konflik.
        let mut server = existing.clone();
        server.atribut.nama = Some("SR Diubah di Server".into());
        k.existing = Some(server);
        let hasil = klasifikasikan(&masuk, &k);
        assert_eq!(hasil.klasifikasi, KlasifikasiImpor::Konflik);
        assert!(hasil.alasan[0].contains("berubah di server"));
    }

    #[test]
    fn klasifikasi_konflik_rujukan_unit_dan_galat() {
        let mut f = sr_baru();
        f.network_id = Some(99);
        assert_eq!(klasifikasikan(&f, &konteks_dasar()).klasifikasi, KlasifikasiImpor::Konflik);

        let mut k = konteks_dasar();
        k.rujukan_tidak_ditemukan = true;
        assert_eq!(klasifikasikan(&sr_baru(), &k).klasifikasi, KlasifikasiImpor::Konflik);

        let mut k = konteks_dasar();
        k.galat = vec!["geometri tidak valid".into()];
        assert_eq!(klasifikasikan(&sr_baru(), &k).klasifikasi, KlasifikasiImpor::Konflik);

        let mut k = konteks_dasar();
        k.duplikat_dalam_berkas = true;
        assert_eq!(klasifikasikan(&sr_baru(), &k).klasifikasi, KlasifikasiImpor::Duplikat);
    }

    #[test]
    fn akurasi_melebihi_batas_hanya_peringatan() {
        let mut f = sr_baru();
        f.akurasi.akurasi_m = Some(12.0);
        let hasil = klasifikasikan(&f, &konteks_dasar());
        assert_eq!(hasil.klasifikasi, KlasifikasiImpor::Baru);
        assert_eq!(hasil.peringatan.len(), 1);
        assert!(hasil.peringatan[0].contains("melebihi batas 10"));
    }

    #[test]
    fn geojson_paket_bolak_balik() {
        let mut fitur = sr_baru();
        fitur.arsgis_id = Some(11);
        fitur.kode_aset = Some("0001-sr-000011".into());
        fitur.network_id = Some(7);
        fitur.sidik_ekspor = Some(sidik_fitur(&fitur));
        let paket = PaketLapangan {
            info: InfoPaket {
                versi_skema: VERSI_SKEMA_PAKET,
                network_id: 7,
                nama_unit: "Unit Contoh".into(),
                status_verifikasi: "draf".into(),
                ..Default::default()
            },
            fitur: vec![fitur.clone()],
            batas_desa: Some(BatasDesaPaket {
                kode_bps: "3203012001".into(),
                kecamatan: "Kecamatan Contoh".into(),
                desa: "Desa Contoh".into(),
                geometry: json!({ "type": "MultiPolygon", "coordinates": [[[[107.0, -6.9], [107.2, -6.9], [107.2, -6.7], [107.0, -6.9]]]] }),
            }),
        };
        let teks = paket_ke_geojson(&paket).to_string();
        let baca = baca_geojson_lapangan(teks.as_bytes()).unwrap();
        assert_eq!(baca.batas_diabaikan, 1);
        assert_eq!(baca.info.unwrap().network_id, 7);
        assert_eq!(baca.fitur.len(), 1);
        let mut kembali = baca.fitur[0].clone();
        assert!(normalisasi_dan_validasi(&mut kembali).is_empty());
        assert_eq!(kembali.arsgis_id, Some(11));
        assert_eq!(sidik_fitur(&kembali), sidik_fitur(&fitur));
    }

    #[test]
    fn geojson_rusak_ditolak_utuh() {
        assert!(baca_geojson_lapangan(b"bukan json").is_err());
        assert!(baca_geojson_lapangan(br#"{"type":"Point","coordinates":[107.1,-6.8]}"#).is_err());
        assert!(baca_geojson_lapangan(br#"{"type":"FeatureCollection"}"#).is_err());
    }

    #[test]
    fn blob_gpkg_bolak_balik_semua_tipe() {
        for geometry in [
            json!({ "type": "Point", "coordinates": [107.1, -6.8] }),
            json!({ "type": "LineString", "coordinates": [[107.1, -6.8], [107.11, -6.81]] }),
            json!({ "type": "MultiLineString", "coordinates": [[[107.1, -6.8], [107.11, -6.81]]] }),
            json!({ "type": "Polygon", "coordinates": [[[107.0, -6.9], [107.2, -6.9], [107.2, -6.7], [107.0, -6.9]]] }),
            json!({ "type": "MultiPolygon", "coordinates": [[[[107.0, -6.9], [107.2, -6.9], [107.2, -6.7], [107.0, -6.9]]]] }),
        ] {
            let blob = geometri_ke_blob_gpkg(&geometry).unwrap();
            assert_eq!(&blob[..2], b"GP");
            assert_eq!(blob_gpkg_ke_geometri(&blob).unwrap(), geometry);
        }
        assert!(blob_gpkg_ke_geometri(b"GP").is_err());
        assert!(blob_gpkg_ke_geometri(&[1, 99, 0, 0, 0]).is_err());
    }

    #[test]
    fn wkb_big_endian_dan_z_dibaca_2d() {
        // Point big-endian (107.1, -6.8).
        let mut blob = vec![0u8];
        blob.extend_from_slice(&1u32.to_be_bytes());
        blob.extend_from_slice(&107.1f64.to_be_bytes());
        blob.extend_from_slice(&(-6.8f64).to_be_bytes());
        assert_eq!(
            blob_gpkg_ke_geometri(&blob).unwrap(),
            json!({ "type": "Point", "coordinates": [107.1, -6.8] })
        );
        // PointZ ISO (1001) little-endian: ketinggian dibuang.
        let mut blob = vec![1u8];
        blob.extend_from_slice(&1001u32.to_le_bytes());
        for nilai in [107.1f64, -6.8, 650.0] {
            blob.extend_from_slice(&nilai.to_le_bytes());
        }
        assert_eq!(
            blob_gpkg_ke_geometri(&blob).unwrap(),
            json!({ "type": "Point", "coordinates": [107.1, -6.8] })
        );
    }
}
