//! Aturan verifikasi berjenjang data SPAM per sistem/desa (penyesuaian
//! KAK Database SPAM Perdesaan 2027 tahap 2; acuan diagram tahapan
//! hal. 10, Desk Input dan Verifikasi, Formulir A-G). Tidak bergantung
//! pada HTTP atau database.
//!
//! Keputusan desain:
//! - Status data empat nilai KAK: draf, diajukan, perlu perbaikan,
//!   terverifikasi. Di dalam status "diajukan" ada tahap pemeriksaan
//!   (fasilitator lalu Dinas) supaya alur desa/KPSPAM -> fasilitator/
//!   operator -> Dinas tercatat tanpa menambah status kelima di luar KAK.
//! - Pengajuan oleh desa/KPSPAM (akun kpspam hanya unit tugasnya,
//!   ditegakkan scope di pipa-api); operator/editor ikut boleh mengajukan
//!   atas nama desa yang belum punya akun pengelola, sama seperti
//!   pengisian SIMAMAD tahap 1, tetapi pemeriksaan dan penetapan tetap
//!   berjenjang: editor memeriksa (mengembalikan dengan catatan koreksi
//!   atau meneruskan ke Dinas), hanya admin (Dinas) menetapkan
//!   terverifikasi dan membuka kembali data terverifikasi.
//! - Validasi otomatis membedakan galat keras (menghalangi penetapan
//!   terverifikasi) dan peringatan (ditandai, tidak menghalangi):
//!   mengalir melebihi terpasang, pembayar melebihi sambungan, titik di
//!   luar batas desa, debit tanpa metode, dan kinerja/debit yang belum
//!   ada adalah galat; SR melebihi KK desa (bisa lintas desa), akurasi
//!   melebihi batas KAK, metadata akurasi belum diisi, dan batas desa
//!   yang belum tersedia adalah peringatan.
//! - Batas akurasi KAK: 5 m aset utama, 10 m SR/HU. Tepat di batas
//!   masih memenuhi; melebihi batas ditandai peringatan.
//! - Hanya status terverifikasi yang masuk agregat resmi tahap 4-6
//!   (`masuk_agregat_resmi`); status lain ditandai belum terverifikasi
//!   di tampilan internal.

use serde::{Deserialize, Serialize};

use crate::tanggal::Tanggal;
use crate::Role;

/// Batas akurasi titik aset utama (meter) menurut KAK.
pub const BATAS_AKURASI_ASET_UTAMA_M: f64 = 5.0;
/// Batas akurasi titik SR dan hidran umum (meter) menurut KAK.
pub const BATAS_AKURASI_SR_HU_M: f64 = 10.0;

pub const METODE_AKURASI: [&str; 6] = [
    "gnss_ponsel",
    "gps_genggam",
    "total_station",
    "digitasi_peta",
    "perkiraan",
    "lainnya",
];

pub const STATUS_BERITA_ACARA: [&str; 2] = ["belum_ditandatangani", "ditandatangani"];

fn teks_bersih(label: &str, nilai: &Option<String>, maks: usize) -> Result<Option<String>, String> {
    let Some(teks) = nilai.as_deref().map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    if teks.chars().count() > maks {
        return Err(format!("{label} maksimal {maks} karakter"));
    }
    if teks.chars().any(|c| c.is_control() && c != '\n') {
        return Err(format!("{label} tidak boleh berisi karakter kontrol"));
    }
    Ok(Some(teks.to_string()))
}

fn teks_wajib(label: &str, nilai: &Option<String>, maks: usize) -> Result<String, String> {
    teks_bersih(label, nilai, maks)?.ok_or_else(|| format!("{label} wajib diisi"))
}

// ---------------------------------------------------------------------------
// Status, tahap, dan transisi
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StatusData {
    Draf,
    Diajukan,
    PerluPerbaikan,
    Terverifikasi,
}

impl StatusData {
    pub fn as_str(self) -> &'static str {
        match self {
            StatusData::Draf => "draf",
            StatusData::Diajukan => "diajukan",
            StatusData::PerluPerbaikan => "perlu_perbaikan",
            StatusData::Terverifikasi => "terverifikasi",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "draf" => Some(StatusData::Draf),
            "diajukan" => Some(StatusData::Diajukan),
            "perlu_perbaikan" => Some(StatusData::PerluPerbaikan),
            "terverifikasi" => Some(StatusData::Terverifikasi),
            _ => None,
        }
    }

    /// Penanda agregat resmi tahap 4-6: hanya data terverifikasi.
    pub fn masuk_agregat_resmi(self) -> bool {
        self == StatusData::Terverifikasi
    }
}

/// Penanda agregat resmi dari nilai teks status (mis. hasil query SQL).
pub fn masuk_agregat_resmi(status: &str) -> bool {
    StatusData::parse(status).is_some_and(|s| s.masuk_agregat_resmi())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TahapPemeriksaan {
    /// Bola di desa/KPSPAM (draf atau perlu perbaikan).
    Pengaju,
    /// Menunggu pemeriksaan fasilitator/operator (editor).
    Fasilitator,
    /// Diteruskan fasilitator, menunggu penetapan Dinas (admin).
    Dinas,
    /// Sudah terverifikasi.
    Selesai,
}

impl TahapPemeriksaan {
    pub fn as_str(self) -> &'static str {
        match self {
            TahapPemeriksaan::Pengaju => "pengaju",
            TahapPemeriksaan::Fasilitator => "fasilitator",
            TahapPemeriksaan::Dinas => "dinas",
            TahapPemeriksaan::Selesai => "selesai",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "pengaju" => Some(TahapPemeriksaan::Pengaju),
            "fasilitator" => Some(TahapPemeriksaan::Fasilitator),
            "dinas" => Some(TahapPemeriksaan::Dinas),
            "selesai" => Some(TahapPemeriksaan::Selesai),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AksiVerifikasi {
    Ajukan,
    Kembalikan,
    Teruskan,
    TetapkanTerverifikasi,
    BukaKembali,
}

impl AksiVerifikasi {
    pub fn as_str(self) -> &'static str {
        match self {
            AksiVerifikasi::Ajukan => "ajukan",
            AksiVerifikasi::Kembalikan => "kembalikan",
            AksiVerifikasi::Teruskan => "teruskan",
            AksiVerifikasi::TetapkanTerverifikasi => "tetapkan_terverifikasi",
            AksiVerifikasi::BukaKembali => "buka_kembali",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "ajukan" => Some(AksiVerifikasi::Ajukan),
            "kembalikan" => Some(AksiVerifikasi::Kembalikan),
            "teruskan" => Some(AksiVerifikasi::Teruskan),
            "tetapkan_terverifikasi" => Some(AksiVerifikasi::TetapkanTerverifikasi),
            "buka_kembali" => Some(AksiVerifikasi::BukaKembali),
            _ => None,
        }
    }

    /// Catatan koreksi/alasan wajib untuk pengembalian dan pembukaan kembali.
    pub fn catatan_wajib(self) -> bool {
        matches!(
            self,
            AksiVerifikasi::Kembalikan | AksiVerifikasi::BukaKembali
        )
    }
}

/// Hasil transisi yang sah: status dan tahap sesudahnya.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HasilTransisi {
    pub status: StatusData,
    pub tahap: TahapPemeriksaan,
}

/// Periksa satu transisi: status/tahap sekarang, aksi, peran pelaku, dan
/// catatan. Transisi tidak sah dan peran tidak berwenang sama-sama
/// ditolak dengan pesan Bahasa Indonesia. Scope unit akun kpspam
/// diperiksa pemanggil (pipa-api) sebelum fungsi ini; di sini peran
/// kpspam hanya boleh mengajukan.
pub fn transisi(
    status: StatusData,
    tahap: TahapPemeriksaan,
    aksi: AksiVerifikasi,
    peran: Role,
    catatan: Option<&str>,
) -> Result<HasilTransisi, String> {
    use AksiVerifikasi::*;
    use StatusData::*;
    use TahapPemeriksaan as T;

    if aksi.catatan_wajib() && catatan.map(str::trim).filter(|s| !s.is_empty()).is_none() {
        return Err(match aksi {
            Kembalikan => "catatan koreksi wajib diisi saat mengembalikan data".into(),
            _ => "alasan membuka kembali data terverifikasi wajib diisi".into(),
        });
    }

    let hasil = |status, tahap| Ok(HasilTransisi { status, tahap });
    match (status, tahap, aksi) {
        // Desa/KPSPAM mengajukan; operator/editor boleh mengajukan atas
        // nama desa yang belum punya akun, admin sebagai Dinas juga bisa.
        (Draf | PerluPerbaikan, T::Pengaju, Ajukan) => match peran {
            Role::Kpspam | Role::Editor | Role::Admin => hasil(Diajukan, T::Fasilitator),
            _ => Err("peran ini tidak boleh mengajukan data verifikasi".into()),
        },
        // Fasilitator/operator memeriksa: kembalikan dengan catatan atau
        // teruskan ke Dinas. KPSPAM tidak memeriksa pengajuannya sendiri.
        (Diajukan, T::Fasilitator, Kembalikan) => match peran {
            Role::Editor | Role::Admin => hasil(PerluPerbaikan, T::Pengaju),
            _ => Err("hanya fasilitator/operator atau Dinas yang boleh mengembalikan data".into()),
        },
        (Diajukan, T::Fasilitator, Teruskan) => match peran {
            Role::Editor | Role::Admin => hasil(Diajukan, T::Dinas),
            _ => Err("hanya fasilitator/operator atau Dinas yang boleh meneruskan data".into()),
        },
        // Di tahap Dinas hanya admin: mengembalikan atau menetapkan.
        (Diajukan, T::Dinas, Kembalikan) => match peran {
            Role::Admin => hasil(PerluPerbaikan, T::Pengaju),
            _ => Err("data sudah di tahap Dinas; hanya Dinas yang boleh mengembalikannya".into()),
        },
        (Diajukan, T::Dinas, TetapkanTerverifikasi) => match peran {
            Role::Admin => hasil(Terverifikasi, T::Selesai),
            _ => Err("hanya Dinas (admin) yang boleh menetapkan data terverifikasi".into()),
        },
        // Data terverifikasi dibuka kembali hanya oleh Dinas, kembali ke
        // draf pengaju dengan alasan tercatat.
        (Terverifikasi, T::Selesai, BukaKembali) => match peran {
            Role::Admin => hasil(Draf, T::Pengaju),
            _ => Err("hanya Dinas (admin) yang boleh membuka kembali data terverifikasi".into()),
        },
        _ => Err(format!(
            "aksi {} tidak sah untuk status {} tahap {}",
            aksi.as_str(),
            status.as_str(),
            tahap.as_str()
        )),
    }
}

/// Aksi yang tersedia untuk satu peran pada status/tahap sekarang.
/// Dipakai UI untuk menampilkan tombol; penegakan tetap di `transisi`.
pub fn aksi_tersedia(
    status: StatusData,
    tahap: TahapPemeriksaan,
    peran: Role,
) -> Vec<AksiVerifikasi> {
    [
        AksiVerifikasi::Ajukan,
        AksiVerifikasi::Kembalikan,
        AksiVerifikasi::Teruskan,
        AksiVerifikasi::TetapkanTerverifikasi,
        AksiVerifikasi::BukaKembali,
    ]
    .into_iter()
    .filter(|aksi| transisi(status, tahap, *aksi, peran, Some("catatan")).is_ok())
    .collect()
}

// ---------------------------------------------------------------------------
// Berita acara verifikasi
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Default, Deserialize)]
pub struct BeritaAcaraMasukan {
    pub nomor: Option<String>,
    pub tanggal: Option<String>,
    pub tempat: Option<String>,
    pub nama_kepala_desa: Option<String>,
    pub nama_ketua_pengelola: Option<String>,
    pub status: Option<String>,
    pub catatan: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct BeritaAcaraIsian {
    pub nomor: Option<String>,
    pub tanggal: String,
    pub tempat: Option<String>,
    pub nama_kepala_desa: String,
    pub nama_ketua_pengelola: String,
    pub status: String,
    pub catatan: Option<String>,
}

impl BeritaAcaraMasukan {
    pub fn validasi(&self) -> Result<BeritaAcaraIsian, String> {
        let tanggal = teks_wajib("tanggal berita acara", &self.tanggal, 10)?;
        Tanggal::parse(&tanggal).map_err(|_| {
            format!("tanggal berita acara harus tanggal valid berformat YYYY-MM-DD: {tanggal}")
        })?;
        let status = teks_bersih("status berita acara", &self.status, 40)?
            .unwrap_or_else(|| "belum_ditandatangani".to_string());
        if !STATUS_BERITA_ACARA.contains(&status.as_str()) {
            return Err(format!("status berita acara tidak dikenal: {status}"));
        }
        Ok(BeritaAcaraIsian {
            nomor: teks_bersih("nomor berita acara", &self.nomor, 100)?,
            tanggal,
            tempat: teks_bersih("tempat berita acara", &self.tempat, 200)?,
            nama_kepala_desa: teks_wajib("nama kepala desa", &self.nama_kepala_desa, 200)?,
            nama_ketua_pengelola: teks_wajib(
                "nama ketua pengelola",
                &self.nama_ketua_pengelola,
                200,
            )?,
            status,
            catatan: teks_bersih("catatan berita acara", &self.catatan, 1000)?,
        })
    }
}

// ---------------------------------------------------------------------------
// Metadata akurasi titik
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Default, Deserialize)]
pub struct AkurasiMasukan {
    pub akurasi_m: Option<f64>,
    pub metode: Option<String>,
    pub alat_aplikasi: Option<String>,
    /// Waktu ambil ISO 8601, mis. 2026-12-22T09:30:00+07:00.
    pub waktu_ambil: Option<String>,
    pub foto_bercap_waktu: Option<bool>,
    pub foto_ref: Option<String>,
    pub catatan: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct AkurasiIsian {
    pub akurasi_m: Option<f64>,
    pub metode: Option<String>,
    pub alat_aplikasi: Option<String>,
    pub waktu_ambil: Option<String>,
    pub foto_bercap_waktu: bool,
    pub foto_ref: Option<String>,
    pub catatan: Option<String>,
}

/// Waktu ambil harus tanggal valid dengan jam; zona waktu opsional.
/// Pemeriksaan bentuk saja, nilai disimpan sebagai timestamptz.
pub fn waktu_ambil_valid(teks: &str) -> bool {
    let Some((tanggal, jam)) = teks.split_once(['T', ' ']) else {
        return false;
    };
    if Tanggal::parse(tanggal).is_err() {
        return false;
    }
    let jam = jam.trim_end_matches('Z');
    let jam = match jam.rfind(['+', '-']) {
        // Tanda zona hanya sah sesudah jam (posisi > 4), bukan tanda minus tanggal.
        Some(i) if i > 4 => &jam[..i],
        _ => jam,
    };
    let bagian: Vec<&str> = jam.split(':').collect();
    if bagian.len() < 2 || bagian.len() > 3 {
        return false;
    }
    let angka = |s: &str, maks: u32| {
        !s.is_empty()
            && s.bytes().all(|c| c.is_ascii_digit())
            && s.parse::<u32>().is_ok_and(|n| n <= maks)
    };
    angka(bagian[0], 23)
        && angka(bagian[1], 59)
        && (bagian.len() == 2 || angka(bagian[2].split('.').next().unwrap_or(""), 59))
}

impl AkurasiMasukan {
    pub fn validasi(&self) -> Result<AkurasiIsian, String> {
        let akurasi_m = match self.akurasi_m {
            None => None,
            Some(n) if n.is_finite() && n > 0.0 && n <= 100_000.0 => Some(n),
            Some(n) => {
                return Err(format!(
                    "akurasi harus lebih dari 0 dan maksimal 100000 meter: {n}"
                ))
            }
        };
        let metode = teks_bersih("metode pengambilan titik", &self.metode, 40)?;
        if let Some(m) = &metode {
            if !METODE_AKURASI.contains(&m.as_str()) {
                return Err(format!("metode pengambilan titik tidak dikenal: {m}"));
            }
        }
        let waktu_ambil = teks_bersih("waktu ambil titik", &self.waktu_ambil, 40)?;
        if let Some(w) = &waktu_ambil {
            if !waktu_ambil_valid(w) {
                return Err(format!(
                    "waktu ambil titik harus berformat ISO 8601, mis. 2026-12-22T09:30:00+07:00: {w}"
                ));
            }
        }
        Ok(AkurasiIsian {
            akurasi_m,
            metode,
            alat_aplikasi: teks_bersih("alat atau aplikasi", &self.alat_aplikasi, 200)?,
            waktu_ambil,
            foto_bercap_waktu: self.foto_bercap_waktu.unwrap_or(false),
            foto_ref: teks_bersih("referensi foto bercap waktu", &self.foto_ref, 500)?,
            catatan: teks_bersih("catatan akurasi", &self.catatan, 1000)?,
        })
    }
}

/// Batas akurasi menurut jenis fitur: SR dan hidran umum 10 m, titik
/// aset lain (aset utama) 5 m. Pipa adalah garis, bukan titik, jadi
/// tidak dinilai batas titiknya.
pub fn batas_akurasi_m(feature_type: &str) -> Option<f64> {
    match feature_type {
        "sr" | "hidran_umum" => Some(BATAS_AKURASI_SR_HU_M),
        "pipa" => None,
        _ => Some(BATAS_AKURASI_ASET_UTAMA_M),
    }
}

/// True bila akurasi melebihi batas jenisnya. Tepat di batas (5/10 m)
/// masih memenuhi; akurasi belum diisi bukan pelanggaran batas.
pub fn akurasi_melebihi_batas(feature_type: &str, akurasi_m: Option<f64>) -> bool {
    match (batas_akurasi_m(feature_type), akurasi_m) {
        (Some(batas), Some(nilai)) => nilai > batas,
        _ => false,
    }
}

// ---------------------------------------------------------------------------
// Validasi otomatis
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TingkatTemuan {
    /// Galat keras: menghalangi penetapan terverifikasi.
    Galat,
    /// Peringatan: ditandai jelas, tidak menghalangi.
    Peringatan,
}

impl TingkatTemuan {
    pub fn as_str(self) -> &'static str {
        match self {
            TingkatTemuan::Galat => "galat",
            TingkatTemuan::Peringatan => "peringatan",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TemuanValidasi {
    pub tingkat: TingkatTemuan,
    pub kode: String,
    pub pesan: String,
}

/// Ringkasan titik satu unit untuk validasi, dihitung pipa-store dari
/// features + metadata akurasi + poligon batas desa.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct RingkasanTitik {
    /// Jumlah titik aset/SR (tanpa pipa, tanpa yang dihapus lunak).
    pub total_titik: i64,
    /// Titik di luar batas desa unit (hanya bila poligon tersedia).
    pub di_luar_batas: i64,
    /// False bila desa unit belum punya poligon batas, jadi koordinat
    /// tidak bisa diperiksa terhadap batas desa.
    pub batas_desa_tersedia: bool,
    pub akurasi_melebihi_aset_utama: i64,
    pub akurasi_melebihi_sr_hu: i64,
    /// Titik yang metadata akurasinya belum diisi sama sekali.
    pub akurasi_belum_diisi: i64,
}

/// Satu sumber air untuk validasi debit dan metode.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SumberCek {
    pub nama_sumber: String,
    pub debit_terisi: bool,
    pub metode_terisi: bool,
}

/// Masukan validasi otomatis satu sistem. Angka kinerja dari triwulan
/// terakhir yang tercatat; `kinerja_ada` false bila belum ada baris
/// kinerja sama sekali.
#[derive(Debug, Clone, Default)]
pub struct MasukanValidasi {
    pub kinerja_ada: bool,
    pub sr_terpasang: Option<i64>,
    pub sr_mengalir: Option<i64>,
    pub hu_terpasang: Option<i64>,
    pub hu_mengalir: Option<i64>,
    pub ku_terpasang: Option<i64>,
    pub ku_mengalir: Option<i64>,
    pub jumlah_pembayar: Option<i64>,
    /// Jumlah KK desa dari referensi desa existing, bila tersedia (>0).
    pub kk_desa: Option<i64>,
    pub titik: RingkasanTitik,
    pub sumber: Vec<SumberCek>,
}

fn temuan(tingkat: TingkatTemuan, kode: &str, pesan: String) -> TemuanValidasi {
    TemuanValidasi {
        tingkat,
        kode: kode.to_string(),
        pesan,
    }
}

/// Jalankan seluruh aturan validasi otomatis KAK tahap 2. Urutan temuan:
/// galat lebih dulu, lalu peringatan, masing-masing urut aturan.
pub fn validasi_otomatis(m: &MasukanValidasi) -> Vec<TemuanValidasi> {
    use TingkatTemuan::*;
    let mut galat = Vec::new();
    let mut peringatan = Vec::new();

    if !m.kinerja_ada {
        galat.push(temuan(
            Galat,
            "kinerja_belum_diisi",
            "Kinerja triwulan belum diisi; isi data kinerja SIMAMAD sebelum verifikasi.".into(),
        ));
    }
    for (label, terpasang, mengalir, kode) in [
        (
            "SR",
            m.sr_terpasang,
            m.sr_mengalir,
            "sr_mengalir_melebihi_terpasang",
        ),
        (
            "HU",
            m.hu_terpasang,
            m.hu_mengalir,
            "hu_mengalir_melebihi_terpasang",
        ),
        (
            "KU",
            m.ku_terpasang,
            m.ku_mengalir,
            "ku_mengalir_melebihi_terpasang",
        ),
    ] {
        match (terpasang, mengalir) {
            (Some(t), Some(a)) if a > t => galat.push(temuan(
                Galat,
                kode,
                format!("{label} mengalir ({a}) melebihi {label} terpasang ({t})."),
            )),
            (None, Some(a)) => galat.push(temuan(
                Galat,
                kode,
                format!("{label} mengalir ({a}) terisi tetapi {label} terpasang belum diisi."),
            )),
            _ => {}
        }
    }
    if let (Some(pembayar), Some(terpasang)) = (m.jumlah_pembayar, m.sr_terpasang) {
        if pembayar > terpasang {
            galat.push(temuan(
                Galat,
                "pembayar_melebihi_sambungan",
                format!(
                    "Jumlah pembayar ({pembayar}) melebihi sambungan SR terpasang ({terpasang})."
                ),
            ));
        }
    }
    if let (Some(sr), Some(kk)) = (m.sr_terpasang, m.kk_desa) {
        if kk > 0 && sr > kk {
            peringatan.push(temuan(
                Peringatan,
                "sr_melebihi_kk_desa",
                format!(
                    "SR terpasang ({sr}) melebihi jumlah KK desa ({kk}); periksa apakah sistem melayani lintas desa atau angkanya keliru."
                ),
            ));
        }
    }

    if m.titik.total_titik > 0 && !m.titik.batas_desa_tersedia {
        peringatan.push(temuan(
            Peringatan,
            "batas_desa_belum_tersedia",
            "Poligon batas desa belum tersedia, jadi koordinat titik belum bisa diperiksa terhadap batas desa.".into(),
        ));
    }
    if m.titik.di_luar_batas > 0 {
        galat.push(temuan(
            Galat,
            "titik_di_luar_batas_desa",
            format!(
                "{} titik aset/SR berada di luar batas desa unit; periksa koordinat atau desa layanan.",
                m.titik.di_luar_batas
            ),
        ));
    }
    if m.titik.akurasi_melebihi_aset_utama > 0 {
        peringatan.push(temuan(
            Peringatan,
            "akurasi_aset_utama_melebihi_batas",
            format!(
                "{} titik aset utama akurasinya melebihi batas {} m.",
                m.titik.akurasi_melebihi_aset_utama, BATAS_AKURASI_ASET_UTAMA_M
            ),
        ));
    }
    if m.titik.akurasi_melebihi_sr_hu > 0 {
        peringatan.push(temuan(
            Peringatan,
            "akurasi_sr_hu_melebihi_batas",
            format!(
                "{} titik SR/HU akurasinya melebihi batas {} m.",
                m.titik.akurasi_melebihi_sr_hu, BATAS_AKURASI_SR_HU_M
            ),
        ));
    }
    if m.titik.akurasi_belum_diisi > 0 {
        peringatan.push(temuan(
            Peringatan,
            "akurasi_belum_diisi",
            format!(
                "{} dari {} titik aset/SR metadata akurasinya belum diisi.",
                m.titik.akurasi_belum_diisi, m.titik.total_titik
            ),
        ));
    }

    if m.sumber.is_empty() {
        galat.push(temuan(
            Galat,
            "sumber_air_belum_diisi",
            "Sumber air belum diisi; isi sumber air beserta debit dan metode pengukurannya.".into(),
        ));
    } else if !m.sumber.iter().any(|s| s.debit_terisi) {
        galat.push(temuan(
            Galat,
            "debit_belum_diisi",
            "Debit sumber air belum diisi pada sumber mana pun.".into(),
        ));
    }
    for s in &m.sumber {
        if s.debit_terisi && !s.metode_terisi {
            galat.push(temuan(
                Galat,
                "debit_tanpa_metode",
                format!(
                    "Debit sumber \"{}\" terisi tetapi metode pengukurannya belum diisi.",
                    s.nama_sumber
                ),
            ));
        }
    }

    galat.extend(peringatan);
    galat
}

/// Ada galat keras pada hasil validasi: penetapan terverifikasi terhalang.
pub fn ada_galat_keras(temuan: &[TemuanValidasi]) -> bool {
    temuan.iter().any(|t| t.tingkat == TingkatTemuan::Galat)
}

#[cfg(test)]
mod tests {
    use super::*;
    use AksiVerifikasi::*;
    use StatusData::*;
    use TahapPemeriksaan as T;

    #[test]
    fn alur_lengkap_desa_fasilitator_dinas() {
        // Draf -> diajukan (kpspam) -> diteruskan (editor) -> terverifikasi (admin).
        let h = transisi(Draf, T::Pengaju, Ajukan, Role::Kpspam, None).unwrap();
        assert_eq!((h.status, h.tahap), (Diajukan, T::Fasilitator));
        let h = transisi(h.status, h.tahap, Teruskan, Role::Editor, None).unwrap();
        assert_eq!((h.status, h.tahap), (Diajukan, T::Dinas));
        let h = transisi(h.status, h.tahap, TetapkanTerverifikasi, Role::Admin, None).unwrap();
        assert_eq!((h.status, h.tahap), (Terverifikasi, T::Selesai));
        assert!(h.status.masuk_agregat_resmi());
        // Pengembalian di tengah jalan, lalu diajukan lagi.
        let h = transisi(
            Diajukan,
            T::Fasilitator,
            Kembalikan,
            Role::Editor,
            Some("SR belum cocok"),
        )
        .unwrap();
        assert_eq!((h.status, h.tahap), (PerluPerbaikan, T::Pengaju));
        assert!(!h.status.masuk_agregat_resmi());
        let h = transisi(h.status, h.tahap, Ajukan, Role::Kpspam, None).unwrap();
        assert_eq!((h.status, h.tahap), (Diajukan, T::Fasilitator));
        // Dinas mengembalikan dari tahap dinas.
        let h = transisi(
            Diajukan,
            T::Dinas,
            Kembalikan,
            Role::Admin,
            Some("berita acara belum ada"),
        )
        .unwrap();
        assert_eq!((h.status, h.tahap), (PerluPerbaikan, T::Pengaju));
        // Buka kembali hanya admin beralasan.
        let h = transisi(
            Terverifikasi,
            T::Selesai,
            BukaKembali,
            Role::Admin,
            Some("data berubah"),
        )
        .unwrap();
        assert_eq!((h.status, h.tahap), (Draf, T::Pengaju));
    }

    #[test]
    fn transisi_tidak_sah_dan_peran_salah_ditolak() {
        // KPSPAM tidak memeriksa/menetapkan pengajuannya sendiri.
        assert!(transisi(Diajukan, T::Fasilitator, Teruskan, Role::Kpspam, None).is_err());
        assert!(transisi(
            Diajukan,
            T::Fasilitator,
            Kembalikan,
            Role::Kpspam,
            Some("x")
        )
        .is_err());
        assert!(transisi(
            Diajukan,
            T::Dinas,
            TetapkanTerverifikasi,
            Role::Kpspam,
            None
        )
        .is_err());
        // Editor tidak menetapkan terverifikasi dan tidak campur di tahap dinas.
        assert!(transisi(
            Diajukan,
            T::Dinas,
            TetapkanTerverifikasi,
            Role::Editor,
            None
        )
        .is_err());
        assert!(transisi(Diajukan, T::Dinas, Kembalikan, Role::Editor, Some("x")).is_err());
        // Bendahara, viewer, kepala desa tidak ikut transisi mana pun.
        for peran in [Role::Bendahara, Role::Viewer, Role::KepalaDesa] {
            assert!(
                transisi(Draf, T::Pengaju, Ajukan, peran, None).is_err(),
                "{peran:?}"
            );
            assert!(
                transisi(Diajukan, T::Fasilitator, Teruskan, peran, None).is_err(),
                "{peran:?}"
            );
            assert!(
                transisi(Diajukan, T::Dinas, TetapkanTerverifikasi, peran, None).is_err(),
                "{peran:?}"
            );
        }
        // Lompat tahap dan aksi pada status yang salah.
        assert!(transisi(Draf, T::Pengaju, TetapkanTerverifikasi, Role::Admin, None).is_err());
        assert!(transisi(
            Diajukan,
            T::Fasilitator,
            TetapkanTerverifikasi,
            Role::Admin,
            None
        )
        .is_err());
        assert!(transisi(Diajukan, T::Fasilitator, Ajukan, Role::Kpspam, None).is_err());
        assert!(transisi(Terverifikasi, T::Selesai, Ajukan, Role::Kpspam, None).is_err());
        assert!(transisi(Draf, T::Pengaju, Kembalikan, Role::Editor, Some("x")).is_err());
        // Catatan koreksi/alasan wajib.
        assert!(transisi(Diajukan, T::Fasilitator, Kembalikan, Role::Editor, None).is_err());
        assert!(transisi(
            Diajukan,
            T::Fasilitator,
            Kembalikan,
            Role::Editor,
            Some("  ")
        )
        .is_err());
        assert!(transisi(Terverifikasi, T::Selesai, BukaKembali, Role::Admin, None).is_err());
        // Aksi tersedia per peran/status untuk UI.
        assert_eq!(aksi_tersedia(Draf, T::Pengaju, Role::Kpspam), vec![Ajukan]);
        assert_eq!(
            aksi_tersedia(Diajukan, T::Fasilitator, Role::Editor),
            vec![Kembalikan, Teruskan]
        );
        assert_eq!(
            aksi_tersedia(Diajukan, T::Dinas, Role::Admin),
            vec![Kembalikan, TetapkanTerverifikasi]
        );
        assert!(aksi_tersedia(Diajukan, T::Dinas, Role::Editor).is_empty());
        assert!(aksi_tersedia(Draf, T::Pengaju, Role::Bendahara).is_empty());
    }

    #[test]
    fn batas_akurasi_persis_5_dan_10_masih_memenuhi() {
        // Aset utama: tepat 5 m lolos, di atasnya ditandai.
        assert!(!akurasi_melebihi_batas("reservoir", Some(5.0)));
        assert!(akurasi_melebihi_batas("reservoir", Some(5.01)));
        assert!(!akurasi_melebihi_batas("bronkaptering", Some(4.9)));
        // SR/HU: tepat 10 m lolos, di atasnya ditandai; 7 m lolos untuk
        // SR tetapi melebihi untuk aset utama.
        assert!(!akurasi_melebihi_batas("sr", Some(10.0)));
        assert!(akurasi_melebihi_batas("sr", Some(10.01)));
        assert!(!akurasi_melebihi_batas("hidran_umum", Some(10.0)));
        assert!(akurasi_melebihi_batas("hidran_umum", Some(10.5)));
        assert!(!akurasi_melebihi_batas("sr", Some(7.0)));
        assert!(akurasi_melebihi_batas("pompa", Some(7.0)));
        // Belum diisi dan pipa (garis) tidak dinilai pelanggaran batas.
        assert!(!akurasi_melebihi_batas("sr", None));
        assert!(!akurasi_melebihi_batas("pipa", Some(50.0)));
        assert_eq!(batas_akurasi_m("pipa"), None);
    }

    fn masukan_bersih() -> MasukanValidasi {
        MasukanValidasi {
            kinerja_ada: true,
            sr_terpasang: Some(100),
            sr_mengalir: Some(90),
            hu_terpasang: Some(4),
            hu_mengalir: Some(4),
            ku_terpasang: None,
            ku_mengalir: None,
            jumlah_pembayar: Some(80),
            kk_desa: Some(150),
            titik: RingkasanTitik {
                total_titik: 104,
                di_luar_batas: 0,
                batas_desa_tersedia: true,
                akurasi_melebihi_aset_utama: 0,
                akurasi_melebihi_sr_hu: 0,
                akurasi_belum_diisi: 0,
            },
            sumber: vec![SumberCek {
                nama_sumber: "Mata Air Contoh".into(),
                debit_terisi: true,
                metode_terisi: true,
            }],
        }
    }

    #[test]
    fn validasi_bersih_tanpa_temuan() {
        let hasil = validasi_otomatis(&masukan_bersih());
        assert!(hasil.is_empty(), "{hasil:?}");
        assert!(!ada_galat_keras(&hasil));
    }

    #[test]
    fn validasi_tiap_aturan_galat_dan_peringatan() {
        let kode = |m: &MasukanValidasi| {
            validasi_otomatis(m)
                .iter()
                .map(|t| (t.tingkat, t.kode.clone()))
                .collect::<Vec<_>>()
        };
        use TingkatTemuan::*;

        let mut m = masukan_bersih();
        m.kinerja_ada = false;
        assert!(kode(&m).contains(&(Galat, "kinerja_belum_diisi".into())));

        let mut m = masukan_bersih();
        m.sr_mengalir = Some(101);
        assert!(kode(&m).contains(&(Galat, "sr_mengalir_melebihi_terpasang".into())));

        let mut m = masukan_bersih();
        m.hu_mengalir = Some(5);
        assert!(kode(&m).contains(&(Galat, "hu_mengalir_melebihi_terpasang".into())));

        let mut m = masukan_bersih();
        m.ku_terpasang = Some(2);
        m.ku_mengalir = Some(3);
        assert!(kode(&m).contains(&(Galat, "ku_mengalir_melebihi_terpasang".into())));

        let mut m = masukan_bersih();
        m.jumlah_pembayar = Some(101);
        assert!(kode(&m).contains(&(Galat, "pembayar_melebihi_sambungan".into())));
        // Pembayar persis sama dengan sambungan masih sah.
        m.jumlah_pembayar = Some(100);
        assert!(validasi_otomatis(&m).is_empty());

        // SR melebihi KK desa: peringatan, bukan galat (bisa lintas desa).
        let mut m = masukan_bersih();
        m.kk_desa = Some(90);
        let hasil = validasi_otomatis(&m);
        assert_eq!(hasil.len(), 1);
        assert_eq!(hasil[0].tingkat, Peringatan);
        assert!(!ada_galat_keras(&hasil));
        // KK desa tidak tersedia: aturan dilewati.
        m.kk_desa = None;
        assert!(validasi_otomatis(&m).is_empty());

        let mut m = masukan_bersih();
        m.titik.di_luar_batas = 2;
        assert!(kode(&m).contains(&(Galat, "titik_di_luar_batas_desa".into())));

        let mut m = masukan_bersih();
        m.titik.batas_desa_tersedia = false;
        assert!(kode(&m).contains(&(Peringatan, "batas_desa_belum_tersedia".into())));

        let mut m = masukan_bersih();
        m.titik.akurasi_melebihi_aset_utama = 1;
        m.titik.akurasi_melebihi_sr_hu = 3;
        m.titik.akurasi_belum_diisi = 10;
        let hasil = validasi_otomatis(&m);
        assert_eq!(hasil.len(), 3);
        assert!(hasil.iter().all(|t| t.tingkat == Peringatan));
        assert!(!ada_galat_keras(&hasil));

        let mut m = masukan_bersih();
        m.sumber.clear();
        assert!(kode(&m).contains(&(Galat, "sumber_air_belum_diisi".into())));

        let mut m = masukan_bersih();
        m.sumber[0].debit_terisi = false;
        assert!(kode(&m).contains(&(Galat, "debit_belum_diisi".into())));

        let mut m = masukan_bersih();
        m.sumber[0].metode_terisi = false;
        assert!(kode(&m).contains(&(Galat, "debit_tanpa_metode".into())));

        // Galat tampil sebelum peringatan.
        let mut m = masukan_bersih();
        m.sr_mengalir = Some(101);
        m.titik.akurasi_belum_diisi = 1;
        let hasil = validasi_otomatis(&m);
        assert_eq!(hasil[0].tingkat, Galat);
        assert_eq!(hasil[1].tingkat, Peringatan);
        assert!(ada_galat_keras(&hasil));
    }

    #[test]
    fn berita_acara_wajib_penandatangan_dan_tanggal_valid() {
        let lengkap = BeritaAcaraMasukan {
            nomor: Some("BA-01/2026".into()),
            tanggal: Some("2026-12-22".into()),
            tempat: Some("Balai Desa Contoh".into()),
            nama_kepala_desa: Some("Kepala Desa Contoh".into()),
            nama_ketua_pengelola: Some("Ketua Pengelola Contoh".into()),
            status: Some("ditandatangani".into()),
            catatan: None,
        };
        let isian = lengkap.validasi().unwrap();
        assert_eq!(isian.status, "ditandatangani");

        // Status kosong berarti belum ditandatangani.
        let tanpa_status = BeritaAcaraMasukan {
            status: None,
            ..lengkap.clone()
        };
        assert_eq!(
            tanpa_status.validasi().unwrap().status,
            "belum_ditandatangani"
        );

        for rusak in [
            BeritaAcaraMasukan {
                nama_kepala_desa: None,
                ..lengkap.clone()
            },
            BeritaAcaraMasukan {
                nama_ketua_pengelola: Some("  ".into()),
                ..lengkap.clone()
            },
            BeritaAcaraMasukan {
                tanggal: None,
                ..lengkap.clone()
            },
            BeritaAcaraMasukan {
                tanggal: Some("2026-02-30".into()),
                ..lengkap.clone()
            },
            BeritaAcaraMasukan {
                status: Some("selesai".into()),
                ..lengkap.clone()
            },
        ] {
            assert!(rusak.validasi().is_err());
        }
    }

    #[test]
    fn metadata_akurasi_memvalidasi_nilai_metode_dan_waktu() {
        let lengkap = AkurasiMasukan {
            akurasi_m: Some(3.5),
            metode: Some("gnss_ponsel".into()),
            alat_aplikasi: Some("QField".into()),
            waktu_ambil: Some("2026-12-22T09:30:00+07:00".into()),
            foto_bercap_waktu: Some(true),
            foto_ref: Some("IMG_0001.jpg".into()),
            catatan: None,
        };
        assert!(lengkap.validasi().is_ok());
        assert!(AkurasiMasukan::default().validasi().is_ok());

        for rusak in [
            AkurasiMasukan {
                akurasi_m: Some(0.0),
                ..lengkap.clone()
            },
            AkurasiMasukan {
                akurasi_m: Some(-1.0),
                ..lengkap.clone()
            },
            AkurasiMasukan {
                metode: Some("tebakan".into()),
                ..lengkap.clone()
            },
            AkurasiMasukan {
                waktu_ambil: Some("22-12-2026".into()),
                ..lengkap.clone()
            },
            AkurasiMasukan {
                waktu_ambil: Some("2026-12-22T25:30:00".into()),
                ..lengkap.clone()
            },
        ] {
            assert!(rusak.validasi().is_err());
        }
        assert!(waktu_ambil_valid("2026-12-22 09:30"));
        assert!(waktu_ambil_valid("2026-12-22T09:30:00Z"));
        assert!(!waktu_ambil_valid("2026-12-22"));
    }

    #[test]
    fn penanda_agregat_resmi_hanya_terverifikasi() {
        assert!(masuk_agregat_resmi("terverifikasi"));
        for status in ["draf", "diajukan", "perlu_perbaikan", "tidak_dikenal"] {
            assert!(!masuk_agregat_resmi(status), "{status}");
        }
        assert_eq!(StatusData::parse("perlu_perbaikan"), Some(PerluPerbaikan));
        assert_eq!(
            AksiVerifikasi::parse("tetapkan_terverifikasi"),
            Some(TetapkanTerverifikasi)
        );
    }
}
