//! Neraca air per sistem, potensi penambahan SR, rekap dasbor target, dan
//! ekspor tabel (penyesuaian KAK Database SPAM Perdesaan 2027 tahap 4;
//! acuan Komponen D dan Bagian 6.1 Dasbor dan Laporan). Tidak bergantung
//! pada HTTP atau database.
//!
//! Rumus (seluruh asumsi tampil eksplisit ke pengguna, tidak ada angka
//! karangan):
//! - Debit andal = jumlah debit musim kemarau seluruh sumber aktif sistem
//!   (tahap 1). Bila tidak ada sumber, atau ada sumber yang debit
//!   kemaraunya belum diisi, neraca berstatus belum cukup data beserta
//!   alasannya; debit musim hujan tidak dipakai menggantikan kemarau.
//! - Jiwa terlayani = jiwa SR + jiwa non-SR kinerja triwulan terakhir.
//!   Bila jiwa belum diisi tetapi SR mengalir terisi, jiwa diestimasi
//!   SR mengalir x asumsi jiwa per SR dan ditandai `jiwa_estimasi`.
//!   Bila keduanya kosong: belum cukup data.
//! - Kebutuhan bersih (liter/hari) = jiwa terlayani x standar
//!   liter/orang/hari (bawaan 60, batas bawah kebutuhan pokok SPM;
//!   KAK Bagian 7 butir 6). Standar di bawah 60 tetap dihitung tetapi
//!   ditandai `di_bawah_spm`.
//! - Kebutuhan total = kebutuhan bersih / (1 - kehilangan/100);
//!   kehilangan dinyatakan sebagai persen dari air yang diproduksi
//!   (bawaan asumsi 20%, dapat diatur; bukan angka dari KAK).
//! - Ketersediaan (liter/hari) = debit andal (liter/detik) x 86.400.
//! - Sisa kapasitas = ketersediaan - kebutuhan total. Tingkat
//!   pemanfaatan = kebutuhan total / ketersediaan x 100% (kosong bila
//!   debit andal nol, karena pembagian dengan nol tidak bermakna).
//! - Potensi penambahan SR = pembulatan ke bawah dari
//!   sisa x (1 - kehilangan/100) / (standar x jiwa per SR), nol bila
//!   sisa tidak positif. Jiwa per SR diambil dari data sistem
//!   (jiwa SR / SR mengalir) bila tersedia, selain itu dari asumsi.
//!   Potensi ini murni kapasitas air; jangkauan jaringan dan kepadatan
//!   permukiman (Komponen D butir 3) belum dimodelkan dan dinyatakan
//!   sebagai keterbatasan, bukan diam-diam dianggap terpenuhi.
//!
//! Penanda dan rekomendasi berbasis aturan, tanpa AI. Agregat resmi
//! hanya memasukkan data terverifikasi tahap 2
//! (`verifikasi::masuk_agregat_resmi`); rekap internal memasukkan semua
//! sistem dan pemanggil wajib menandai yang belum terverifikasi.
//! Pemisahan wilayah sasaran 179 desa (Lampiran 1 KAK) dari seluruh
//! kabupaten memakai `WilayahSasaran`; sistem yang desanya belum dapat
//! dipetakan jujur berstatus belum terpetakan, tidak ditebak masuk
//! sasaran atau luar sasaran.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::simamad::StatusKeberfungsian;
use crate::verifikasi::masuk_agregat_resmi;

/// Standar kebutuhan bawaan: batas bawah kebutuhan pokok air minum
/// sehari-hari 60 liter/orang/hari sesuai SPM (KAK Bagian 7 butir 6).
pub const STANDAR_BAWAAN_LITER_PER_ORANG_HARI: f64 = 60.0;
/// Asumsi kehilangan air bawaan (persen dari produksi). Bukan angka KAK;
/// dapat diatur admin dan tampil eksplisit di dasbor.
pub const KEHILANGAN_BAWAAN_PERSEN: f64 = 20.0;
/// Asumsi jiwa per SR bawaan bila data sistem tidak memuat jiwa/SR.
pub const JIWA_PER_SR_BAWAAN: f64 = 4.0;

const DETIK_PER_HARI: f64 = 86_400.0;

fn bulat2(n: f64) -> f64 {
    (n * 100.0).round() / 100.0
}
fn bulat1(n: f64) -> f64 {
    (n * 10.0).round() / 10.0
}

// ---------------------------------------------------------------------------
// Asumsi
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct AsumsiNeraca {
    pub standar_liter_per_orang_hari: f64,
    pub kehilangan_persen: f64,
    pub jiwa_per_sr: f64,
}

impl Default for AsumsiNeraca {
    fn default() -> Self {
        Self {
            standar_liter_per_orang_hari: STANDAR_BAWAAN_LITER_PER_ORANG_HARI,
            kehilangan_persen: KEHILANGAN_BAWAAN_PERSEN,
            jiwa_per_sr: JIWA_PER_SR_BAWAAN,
        }
    }
}

impl AsumsiNeraca {
    pub fn validasi(&self) -> Result<Self, String> {
        if !self.standar_liter_per_orang_hari.is_finite()
            || !(1.0..=1_000.0).contains(&self.standar_liter_per_orang_hari)
        {
            return Err(format!(
                "standar kebutuhan harus antara 1 dan 1000 liter/orang/hari: {}",
                self.standar_liter_per_orang_hari
            ));
        }
        if !self.kehilangan_persen.is_finite() || !(0.0..=90.0).contains(&self.kehilangan_persen) {
            return Err(format!(
                "kehilangan air perkiraan harus antara 0 dan 90 persen: {}",
                self.kehilangan_persen
            ));
        }
        if !self.jiwa_per_sr.is_finite() || !(1.0..=20.0).contains(&self.jiwa_per_sr) {
            return Err(format!(
                "asumsi jiwa per SR harus antara 1 dan 20: {}",
                self.jiwa_per_sr
            ));
        }
        Ok(*self)
    }

    /// Standar di bawah batas bawah SPM 60 liter/orang/hari.
    pub fn di_bawah_spm(&self) -> bool {
        self.standar_liter_per_orang_hari < STANDAR_BAWAAN_LITER_PER_ORANG_HARI
    }
}

// ---------------------------------------------------------------------------
// Neraca per sistem
// ---------------------------------------------------------------------------

/// Masukan neraca satu sistem dari data tahap 1 (sumber air dan kinerja
/// triwulan terakhir). `None` berarti belum diisi, bukan nol.
#[derive(Debug, Clone, Default)]
pub struct MasukanNeraca {
    /// Jumlah sumber aktif tercatat.
    pub jumlah_sumber: i64,
    /// Jumlah sumber aktif yang debit musim kemaraunya terisi.
    pub sumber_berdebit_kemarau: i64,
    /// Jumlah debit musim kemarau sumber yang terisi (liter/detik).
    pub debit_kemarau_total_lps: Option<f64>,
    pub sr_terpasang: Option<i64>,
    pub sr_mengalir: Option<i64>,
    pub jiwa_sr: Option<i64>,
    pub jiwa_non_sr: Option<i64>,
    pub status_keberfungsian: StatusKeberfungsian,
}

impl Default for StatusKeberfungsian {
    fn default() -> Self {
        StatusKeberfungsian::BelumDinilai
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StatusNeraca {
    /// Sisa kapasitas tidak negatif.
    Cukup,
    /// Kebutuhan total melebihi ketersediaan debit andal.
    KekuranganAir,
    /// Data belum cukup; alasan tertulis, angka tidak dikarang.
    BelumCukupData,
}

impl StatusNeraca {
    pub fn as_str(self) -> &'static str {
        match self {
            StatusNeraca::Cukup => "cukup",
            StatusNeraca::KekuranganAir => "kekurangan_air",
            StatusNeraca::BelumCukupData => "belum_cukup_data",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct HasilNeraca {
    pub status: StatusNeraca,
    /// Alasan belum cukup data; kosong bila neraca terhitung.
    pub alasan_belum_cukup: Vec<String>,
    pub debit_andal_lps: Option<f64>,
    pub ketersediaan_liter_per_hari: Option<f64>,
    pub jiwa_terlayani: Option<f64>,
    /// True bila jiwa berasal dari estimasi SR x asumsi jiwa per SR.
    pub jiwa_estimasi: bool,
    pub kebutuhan_bersih_liter_per_hari: Option<f64>,
    pub kebutuhan_total_liter_per_hari: Option<f64>,
    pub sisa_liter_per_hari: Option<f64>,
    pub sisa_lps: Option<f64>,
    /// Kosong bila debit andal nol atau neraca belum terhitung.
    pub tingkat_pemanfaatan_persen: Option<f64>,
    pub potensi_tambah_sr: Option<i64>,
    /// Jiwa per SR yang dipakai untuk potensi (data sistem atau asumsi).
    pub jiwa_per_sr_dipakai: Option<f64>,
    pub jiwa_per_sr_dari_data: bool,
    /// Penanda: kekurangan_air, tidak_berfungsi, berfungsi_sebagian,
    /// belum_cukup_data, standar_di_bawah_spm.
    pub penanda: Vec<String>,
    /// Rekomendasi berbasis aturan, tanpa AI.
    pub rekomendasi: Vec<String>,
}

/// Hitung neraca air satu sistem. Lihat rumus di kepala modul.
pub fn hitung_neraca(masukan: &MasukanNeraca, asumsi: &AsumsiNeraca) -> HasilNeraca {
    let mut alasan: Vec<String> = Vec::new();

    // Debit andal musim kemarau.
    let debit_andal = if masukan.jumlah_sumber <= 0 {
        alasan.push("belum ada sumber air tercatat".into());
        None
    } else if masukan.sumber_berdebit_kemarau < masukan.jumlah_sumber {
        alasan.push(format!(
            "debit musim kemarau belum diisi untuk {} dari {} sumber",
            masukan.jumlah_sumber - masukan.sumber_berdebit_kemarau,
            masukan.jumlah_sumber
        ));
        None
    } else {
        match masukan.debit_kemarau_total_lps {
            Some(d) if d.is_finite() && d >= 0.0 => Some(d),
            _ => {
                alasan.push("debit musim kemarau belum diisi".into());
                None
            }
        }
    };

    // Jiwa terlayani tercatat, atau estimasi eksplisit dari SR mengalir.
    let jiwa_tercatat = match (masukan.jiwa_sr, masukan.jiwa_non_sr) {
        (None, None) => None,
        (sr, non) => Some((sr.unwrap_or(0) + non.unwrap_or(0)) as f64),
    };
    let (jiwa, jiwa_estimasi) = match jiwa_tercatat {
        Some(j) => (Some(j), false),
        None => match masukan.sr_mengalir {
            Some(sr) if sr > 0 => (Some(sr as f64 * asumsi.jiwa_per_sr), true),
            _ => {
                alasan.push(
                    "jiwa terlayani dan SR mengalir belum diisi pada kinerja triwulan terakhir"
                        .into(),
                );
                (None, false)
            }
        },
    };

    // Jiwa per SR untuk potensi: dari data sistem bila dapat dihitung.
    let (jiwa_per_sr_dipakai, jiwa_per_sr_dari_data) = match (masukan.jiwa_sr, masukan.sr_mengalir)
    {
        (Some(jiwa_sr), Some(sr)) if jiwa_sr > 0 && sr > 0 => {
            (Some(jiwa_sr as f64 / sr as f64), true)
        }
        _ => (Some(asumsi.jiwa_per_sr), false),
    };

    let mut penanda: Vec<String> = Vec::new();
    match masukan.status_keberfungsian {
        StatusKeberfungsian::TidakBerfungsi => penanda.push("tidak_berfungsi".into()),
        StatusKeberfungsian::BerfungsiSebagian => penanda.push("berfungsi_sebagian".into()),
        _ => {}
    }
    if asumsi.di_bawah_spm() {
        penanda.push("standar_di_bawah_spm".into());
    }

    if !alasan.is_empty() {
        penanda.push("belum_cukup_data".into());
        let mut rekomendasi = vec![
            "Lengkapi data sumber air dan kinerja triwulan agar neraca dapat dihitung.".to_string(),
        ];
        rekomendasi.extend(rekomendasi_keberfungsian(masukan.status_keberfungsian));
        return HasilNeraca {
            status: StatusNeraca::BelumCukupData,
            alasan_belum_cukup: alasan,
            debit_andal_lps: debit_andal.map(bulat2),
            ketersediaan_liter_per_hari: debit_andal.map(|d| bulat2(d * DETIK_PER_HARI)),
            jiwa_terlayani: jiwa.map(bulat1),
            jiwa_estimasi,
            kebutuhan_bersih_liter_per_hari: None,
            kebutuhan_total_liter_per_hari: None,
            sisa_liter_per_hari: None,
            sisa_lps: None,
            tingkat_pemanfaatan_persen: None,
            potensi_tambah_sr: None,
            jiwa_per_sr_dipakai: jiwa_per_sr_dipakai.map(bulat2),
            jiwa_per_sr_dari_data,
            penanda,
            rekomendasi,
        };
    }

    let debit = debit_andal.expect("debit terisi bila alasan kosong");
    let jiwa = jiwa.expect("jiwa terisi bila alasan kosong");
    let ketersediaan = debit * DETIK_PER_HARI;
    let kebutuhan_bersih = jiwa * asumsi.standar_liter_per_orang_hari;
    let kebutuhan_total = kebutuhan_bersih / (1.0 - asumsi.kehilangan_persen / 100.0);
    let sisa = ketersediaan - kebutuhan_total;
    let pemanfaatan = if ketersediaan > 0.0 {
        Some(bulat1(kebutuhan_total / ketersediaan * 100.0))
    } else {
        None
    };
    let jiwa_per_sr = jiwa_per_sr_dipakai.expect("jiwa per SR selalu terisi");
    let potensi = if sisa > 0.0 {
        let per_sr = asumsi.standar_liter_per_orang_hari * jiwa_per_sr
            / (1.0 - asumsi.kehilangan_persen / 100.0);
        (sisa / per_sr).floor() as i64
    } else {
        0
    };

    let status = if sisa < 0.0 {
        StatusNeraca::KekuranganAir
    } else {
        StatusNeraca::Cukup
    };
    if status == StatusNeraca::KekuranganAir {
        penanda.push("kekurangan_air".into());
    }

    let mut rekomendasi: Vec<String> = Vec::new();
    if status == StatusNeraca::KekuranganAir {
        rekomendasi.push(
            "Kebutuhan melebihi debit andal musim kemarau: prioritaskan penambahan atau \
             pengembangan sumber, penurunan kehilangan air, dan tahan penambahan SR baru \
             sampai kapasitas bertambah."
                .into(),
        );
        if debit <= 0.0 {
            rekomendasi.push(
                "Debit andal musim kemarau tercatat nol: periksa kembali pengukuran debit \
                 dan keberlangsungan sumber pada musim kemarau."
                    .into(),
            );
        }
    } else if potensi > 0 {
        rekomendasi.push(format!(
            "Sisa kapasitas air setara potensi penambahan sekitar {potensi} SR; \
             kepastian penambahan tetap bergantung pada jangkauan jaringan dan \
             kepadatan permukiman yang belum dimodelkan di sini."
        ));
    } else {
        rekomendasi.push(
            "Sisa kapasitas tidak cukup untuk satu SR tambahan pada asumsi saat ini; \
             perluasan layanan memerlukan penambahan kapasitas sumber atau penurunan \
             kehilangan air."
                .into(),
        );
    }
    if let Some(p) = pemanfaatan {
        if p >= 90.0 && status == StatusNeraca::Cukup {
            rekomendasi.push(
                "Tingkat pemanfaatan debit andal sudah 90% atau lebih: rencanakan \
                 pengembangan sumber sebelum kebutuhan melampaui ketersediaan."
                    .into(),
            );
        }
    }
    rekomendasi.extend(rekomendasi_keberfungsian(masukan.status_keberfungsian));
    if jiwa_estimasi {
        rekomendasi.push(
            "Jiwa terlayani masih estimasi dari SR mengalir; isi jiwa SR dan non-SR \
             pada kinerja triwulan agar neraca memakai data tercatat."
                .into(),
        );
    }

    HasilNeraca {
        status,
        alasan_belum_cukup: Vec::new(),
        debit_andal_lps: Some(bulat2(debit)),
        ketersediaan_liter_per_hari: Some(bulat2(ketersediaan)),
        jiwa_terlayani: Some(bulat1(jiwa)),
        jiwa_estimasi,
        kebutuhan_bersih_liter_per_hari: Some(bulat2(kebutuhan_bersih)),
        kebutuhan_total_liter_per_hari: Some(bulat2(kebutuhan_total)),
        sisa_liter_per_hari: Some(bulat2(sisa)),
        sisa_lps: Some(bulat2(sisa / DETIK_PER_HARI)),
        tingkat_pemanfaatan_persen: pemanfaatan,
        potensi_tambah_sr: Some(potensi),
        jiwa_per_sr_dipakai: Some(bulat2(jiwa_per_sr)),
        jiwa_per_sr_dari_data,
        penanda,
        rekomendasi,
    }
}

fn rekomendasi_keberfungsian(status: StatusKeberfungsian) -> Vec<String> {
    match status {
        StatusKeberfungsian::TidakBerfungsi => vec![
            "Sistem tidak berfungsi (SR mengalir di bawah 40% SR terpasang): \
             prioritaskan pemeriksaan dan rehabilitasi jaringan serta sumber \
             sebelum penambahan sambungan."
                .into(),
        ],
        StatusKeberfungsian::BerfungsiSebagian => vec![
            "Sistem berfungsi sebagian (SR mengalir 40-80% SR terpasang): \
             telusuri SR yang tidak mengalir dan penyebabnya (jaringan, \
             tekanan, atau sumber) untuk pemulihan layanan."
                .into(),
        ],
        _ => Vec::new(),
    }
}

// ---------------------------------------------------------------------------
// Wilayah sasaran dan rekap dasbor
// ---------------------------------------------------------------------------

/// Kedudukan desa sistem terhadap 179 desa sasaran Lampiran 1 KAK
/// (Cianjur Utara dan Tengah). `BelumTerpetakan` berarti kode Kemendagri
/// dan nama kecamatan-desa tidak cukup untuk memutuskan; sistem seperti
/// itu tidak dihitung sebagai sasaran dan tidak dianggap luar sasaran.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WilayahSasaran {
    Sasaran,
    BukanSasaran,
    BelumTerpetakan,
}

impl WilayahSasaran {
    pub fn as_str(self) -> &'static str {
        match self {
            WilayahSasaran::Sasaran => "sasaran",
            WilayahSasaran::BukanSasaran => "bukan_sasaran",
            WilayahSasaran::BelumTerpetakan => "belum_terpetakan",
        }
    }
}

/// Satu baris sistem untuk rekap dasbor. Seluruhnya agregat per sistem;
/// tidak ada data pelanggan perorangan.
#[derive(Debug, Clone)]
pub struct BarisSistem {
    pub network_id: i64,
    pub nama_sistem: String,
    pub desa: Option<String>,
    pub kecamatan: Option<String>,
    pub wilayah_sasaran: WilayahSasaran,
    pub status_verifikasi: String,
    pub sr_terpasang: Option<i64>,
    pub sr_mengalir: Option<i64>,
    /// Jiwa terlayani tercatat (SR + non-SR); kosong bila belum diisi.
    pub jiwa_terlayani: Option<i64>,
    pub status_keberfungsian: StatusKeberfungsian,
    pub neraca: HasilNeraca,
}

impl BarisSistem {
    pub fn masuk_resmi(&self) -> bool {
        masuk_agregat_resmi(&self.status_verifikasi)
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Rekap {
    pub jumlah_sistem: i64,
    /// Sistem yang masuk rekap ini tetapi belum terverifikasi; pada
    /// rekap resmi selalu nol, pada rekap internal penanda pemisah.
    pub jumlah_belum_terverifikasi: i64,
    pub sr_terpasang: i64,
    pub sr_mengalir: i64,
    pub sistem_tanpa_data_sr: i64,
    pub jiwa_terlayani: i64,
    pub sistem_tanpa_data_jiwa: i64,
    pub berfungsi_baik: i64,
    pub berfungsi_sebagian: i64,
    pub tidak_berfungsi: i64,
    pub keberfungsian_belum_dinilai: i64,
    pub neraca_cukup: i64,
    pub neraca_kekurangan_air: i64,
    pub neraca_belum_cukup_data: i64,
    /// Jumlah potensi SR hanya dari sistem yang neracanya terhitung.
    pub potensi_tambah_sr: i64,
}

/// Rekap sekumpulan sistem. `hanya_resmi` menyaring hanya data
/// terverifikasi tahap 2; tanpa itu semua sistem masuk dan yang belum
/// terverifikasi dihitung terpisah sebagai penanda.
pub fn rekap<'a>(baris: impl IntoIterator<Item = &'a BarisSistem>, hanya_resmi: bool) -> Rekap {
    let mut hasil = Rekap::default();
    for b in baris {
        if hanya_resmi && !b.masuk_resmi() {
            continue;
        }
        hasil.jumlah_sistem += 1;
        if !b.masuk_resmi() {
            hasil.jumlah_belum_terverifikasi += 1;
        }
        match (b.sr_terpasang, b.sr_mengalir) {
            (None, None) => hasil.sistem_tanpa_data_sr += 1,
            (terpasang, mengalir) => {
                hasil.sr_terpasang += terpasang.unwrap_or(0);
                hasil.sr_mengalir += mengalir.unwrap_or(0);
            }
        }
        match b.jiwa_terlayani {
            Some(jiwa) => hasil.jiwa_terlayani += jiwa,
            None => hasil.sistem_tanpa_data_jiwa += 1,
        }
        match b.status_keberfungsian {
            StatusKeberfungsian::BerfungsiBaik => hasil.berfungsi_baik += 1,
            StatusKeberfungsian::BerfungsiSebagian => hasil.berfungsi_sebagian += 1,
            StatusKeberfungsian::TidakBerfungsi => hasil.tidak_berfungsi += 1,
            StatusKeberfungsian::BelumDinilai => hasil.keberfungsian_belum_dinilai += 1,
        }
        match b.neraca.status {
            StatusNeraca::Cukup => hasil.neraca_cukup += 1,
            StatusNeraca::KekuranganAir => hasil.neraca_kekurangan_air += 1,
            StatusNeraca::BelumCukupData => hasil.neraca_belum_cukup_data += 1,
        }
        hasil.potensi_tambah_sr += b.neraca.potensi_tambah_sr.unwrap_or(0);
    }
    hasil
}

/// Pemisahan wilayah: sasaran 179 desa, bukan sasaran, belum
/// terpetakan, dan seluruh kabupaten (jumlah ketiganya).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct RekapWilayah {
    pub sasaran: Rekap,
    pub bukan_sasaran: Rekap,
    pub belum_terpetakan: Rekap,
    pub seluruh_kabupaten: Rekap,
}

pub fn rekap_wilayah(baris: &[BarisSistem], hanya_resmi: bool) -> RekapWilayah {
    let saring =
        |w: WilayahSasaran| rekap(baris.iter().filter(|b| b.wilayah_sasaran == w), hanya_resmi);
    RekapWilayah {
        sasaran: saring(WilayahSasaran::Sasaran),
        bukan_sasaran: saring(WilayahSasaran::BukanSasaran),
        belum_terpetakan: saring(WilayahSasaran::BelumTerpetakan),
        seluruh_kabupaten: rekap(baris.iter(), hanya_resmi),
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct RekapKecamatan {
    pub kecamatan: String,
    /// Sistem sasaran di kecamatan ini (dari sistem yang terpetakan).
    pub sistem_sasaran: i64,
    pub sistem_belum_terpetakan: i64,
    pub rekap: Rekap,
}

/// Rekap per kecamatan; sistem tanpa kecamatan tercatat dikelompokkan
/// sebagai "Belum tercatat" agar tidak hilang dari total.
pub fn rekap_per_kecamatan(baris: &[BarisSistem], hanya_resmi: bool) -> Vec<RekapKecamatan> {
    let mut kelompok: BTreeMap<String, Vec<&BarisSistem>> = BTreeMap::new();
    for b in baris {
        let nama = b
            .kecamatan
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("Belum tercatat")
            .to_string();
        kelompok.entry(nama).or_default().push(b);
    }
    kelompok
        .into_iter()
        .map(|(kecamatan, isi)| RekapKecamatan {
            sistem_sasaran: isi
                .iter()
                .filter(|b| b.wilayah_sasaran == WilayahSasaran::Sasaran)
                .count() as i64,
            sistem_belum_terpetakan: isi
                .iter()
                .filter(|b| b.wilayah_sasaran == WilayahSasaran::BelumTerpetakan)
                .count() as i64,
            rekap: rekap(isi.iter().copied(), hanya_resmi),
            kecamatan,
        })
        .collect()
}

// ---------------------------------------------------------------------------
// Target capaian dan rekonsiliasi
// ---------------------------------------------------------------------------

pub const SUMBER_TARGET: [&str; 4] = ["jakstrada", "spm_rpjmd", "rispam", "lainnya"];
pub const CAKUPAN_TARGET: [&str; 4] = ["sasaran", "kabupaten", "kecamatan", "desa"];

#[derive(Debug, Clone, Default, Deserialize)]
pub struct TargetMasukan {
    pub sumber: Option<String>,
    pub tahun: Option<i64>,
    pub cakupan_wilayah: Option<String>,
    pub kecamatan: Option<String>,
    pub kode_kemendagri_desa: Option<String>,
    pub target_persen: Option<f64>,
    pub target_jiwa: Option<i64>,
    pub target_sr: Option<i64>,
    pub keterangan: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct TargetIsian {
    pub sumber: String,
    pub tahun: i64,
    pub cakupan_wilayah: String,
    pub kecamatan: Option<String>,
    pub kode_kemendagri_desa: Option<String>,
    pub target_persen: Option<f64>,
    pub target_jiwa: Option<i64>,
    pub target_sr: Option<i64>,
    pub keterangan: Option<String>,
}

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

impl TargetMasukan {
    pub fn validasi(&self) -> Result<TargetIsian, String> {
        let sumber = teks_bersih("sumber target", &self.sumber, 60)?
            .ok_or_else(|| "sumber target wajib diisi".to_string())?;
        if !SUMBER_TARGET.contains(&sumber.as_str()) {
            return Err(format!("sumber target tidak dikenal: {sumber}"));
        }
        let tahun = match self.tahun {
            Some(n) if (2000..=2100).contains(&n) => n,
            Some(n) => return Err(format!("tahun target harus antara 2000 dan 2100: {n}")),
            None => return Err("tahun target wajib diisi".into()),
        };
        let cakupan_wilayah = teks_bersih("cakupan wilayah target", &self.cakupan_wilayah, 60)?
            .ok_or_else(|| "cakupan wilayah target wajib diisi".to_string())?;
        if !CAKUPAN_TARGET.contains(&cakupan_wilayah.as_str()) {
            return Err(format!(
                "cakupan wilayah target tidak dikenal: {cakupan_wilayah}"
            ));
        }
        let kecamatan = teks_bersih("kecamatan target", &self.kecamatan, 100)?;
        let kode = teks_bersih("kode wilayah Kemendagri", &self.kode_kemendagri_desa, 13)?;
        if let Some(kode) = &kode {
            if !crate::simamad::kode_kemendagri_valid(kode) {
                return Err(format!(
                    "kode wilayah Kemendagri harus berformat provinsi.kabupaten.kecamatan.desa, contoh 32.03.01.2001: {kode}"
                ));
            }
        }
        // Kecamatan/kode hanya bermakna pada cakupan yang menyebutnya;
        // cakupan lain tidak boleh membawa penanda wilayah yang menyesatkan.
        match cakupan_wilayah.as_str() {
            "kecamatan" if kecamatan.is_none() => {
                return Err("kecamatan wajib diisi untuk target cakupan kecamatan".into())
            }
            "desa" if kode.is_none() => {
                return Err(
                    "kode wilayah Kemendagri desa wajib diisi untuk target cakupan desa".into(),
                )
            }
            "sasaran" | "kabupaten" if kecamatan.is_some() || kode.is_some() => {
                return Err(
                    "target cakupan sasaran/kabupaten tidak memakai kecamatan atau kode desa"
                        .into(),
                )
            }
            _ => {}
        }
        let target_persen = match self.target_persen {
            None => None,
            Some(n) if n.is_finite() && (0.0..=100.0).contains(&n) => Some(n),
            Some(n) => return Err(format!("target persen harus antara 0 dan 100: {n}")),
        };
        let target_jiwa = match self.target_jiwa {
            None => None,
            Some(n) if (0..=100_000_000).contains(&n) => Some(n),
            Some(n) => return Err(format!("target jiwa tidak wajar: {n}")),
        };
        let target_sr = match self.target_sr {
            None => None,
            Some(n) if (0..=10_000_000).contains(&n) => Some(n),
            Some(n) => return Err(format!("target SR tidak wajar: {n}")),
        };
        if target_persen.is_none() && target_jiwa.is_none() && target_sr.is_none() {
            return Err(
                "target wajib memuat sekurang-kurangnya satu angka: persen, jiwa, atau SR".into(),
            );
        }
        Ok(TargetIsian {
            sumber,
            tahun,
            kecamatan: if cakupan_wilayah == "kecamatan" {
                kecamatan
            } else {
                None
            },
            kode_kemendagri_desa: if cakupan_wilayah == "desa" {
                kode
            } else {
                None
            },
            cakupan_wilayah,
            target_persen,
            target_jiwa,
            target_sr,
            keterangan: teks_bersih("keterangan target", &self.keterangan, 1000)?,
        })
    }
}

/// Hasil rekonsiliasi capaian terhadap satu target. Target kosong
/// ditampilkan belum diatur (`target_belum_diatur`), bukan angka
/// karangan; persen capaian kosong bila angka targetnya tidak ada atau
/// nol.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Rekonsiliasi {
    pub target_belum_diatur: bool,
    pub capaian_jiwa: i64,
    pub capaian_sr_mengalir: i64,
    pub persen_terhadap_target_jiwa: Option<f64>,
    pub persen_terhadap_target_sr: Option<f64>,
    pub selisih_jiwa: Option<i64>,
    pub selisih_sr: Option<i64>,
}

pub fn rekonsiliasi(
    capaian_jiwa: i64,
    capaian_sr_mengalir: i64,
    target: Option<&TargetIsian>,
) -> Rekonsiliasi {
    let Some(target) = target else {
        return Rekonsiliasi {
            target_belum_diatur: true,
            capaian_jiwa,
            capaian_sr_mengalir,
            persen_terhadap_target_jiwa: None,
            persen_terhadap_target_sr: None,
            selisih_jiwa: None,
            selisih_sr: None,
        };
    };
    let persen = |capaian: i64, target: Option<i64>| {
        target
            .filter(|t| *t > 0)
            .map(|t| bulat1(capaian as f64 / t as f64 * 100.0))
    };
    Rekonsiliasi {
        target_belum_diatur: false,
        capaian_jiwa,
        capaian_sr_mengalir,
        persen_terhadap_target_jiwa: persen(capaian_jiwa, target.target_jiwa),
        persen_terhadap_target_sr: persen(capaian_sr_mengalir, target.target_sr),
        selisih_jiwa: target.target_jiwa.map(|t| capaian_jiwa - t),
        selisih_sr: target.target_sr.map(|t| capaian_sr_mengalir - t),
    }
}

// ---------------------------------------------------------------------------
// Ekspor tabel csv/xlsx
// ---------------------------------------------------------------------------

/// Kolom ekspor neraca per sistem, urutan sama untuk csv dan xlsx.
pub const KOLOM_EKSPOR_NERACA: [&str; 18] = [
    "sistem",
    "desa",
    "kecamatan",
    "wilayah_sasaran",
    "status_verifikasi",
    "masuk_agregat_resmi",
    "sr_terpasang",
    "sr_mengalir",
    "jiwa_terlayani",
    "status_keberfungsian",
    "status_neraca",
    "debit_andal_lps",
    "kebutuhan_total_liter_per_hari",
    "sisa_liter_per_hari",
    "tingkat_pemanfaatan_persen",
    "potensi_tambah_sr",
    "penanda",
    "rekomendasi",
];

fn angka_teks(n: Option<f64>) -> String {
    match n {
        Some(v) => {
            let teks = format!("{v:.2}");
            teks.trim_end_matches('0').trim_end_matches('.').to_string()
        }
        None => String::new(),
    }
}

fn baris_ekspor(b: &BarisSistem) -> Vec<String> {
    vec![
        b.nama_sistem.clone(),
        b.desa.clone().unwrap_or_default(),
        b.kecamatan.clone().unwrap_or_default(),
        b.wilayah_sasaran.as_str().to_string(),
        b.status_verifikasi.clone(),
        if b.masuk_resmi() { "ya" } else { "tidak" }.to_string(),
        b.sr_terpasang.map(|n| n.to_string()).unwrap_or_default(),
        b.sr_mengalir.map(|n| n.to_string()).unwrap_or_default(),
        b.jiwa_terlayani.map(|n| n.to_string()).unwrap_or_default(),
        b.status_keberfungsian.as_str().to_string(),
        b.neraca.status.as_str().to_string(),
        angka_teks(b.neraca.debit_andal_lps),
        angka_teks(b.neraca.kebutuhan_total_liter_per_hari),
        angka_teks(b.neraca.sisa_liter_per_hari),
        angka_teks(b.neraca.tingkat_pemanfaatan_persen),
        b.neraca
            .potensi_tambah_sr
            .map(|n| n.to_string())
            .unwrap_or_default(),
        b.neraca.penanda.join(", "),
        b.neraca.rekomendasi.join(" "),
    ]
}

/// Ekspor csv titik koma pola existing (BOM, kutip, anti-rumus dari
/// `keuangan::buat_csv`). Baris asumsi ditulis pemanggil sebagai baris
/// data terpisah bila diperlukan; fungsi ini murni tabel sistem.
pub fn ekspor_csv(baris: &[BarisSistem]) -> String {
    let isi: Vec<Vec<String>> = baris.iter().map(baris_ekspor).collect();
    crate::keuangan::buat_csv(&KOLOM_EKSPOR_NERACA, &isi)
}

/// Sel lembar kerja xlsx.
#[derive(Debug, Clone, PartialEq)]
pub enum SelXlsx {
    Teks(String),
    Angka(f64),
    Kosong,
}

fn xml_escape(teks: &str) -> String {
    teks.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

fn kolom_huruf(mut indeks: usize) -> String {
    let mut huruf = String::new();
    loop {
        huruf.insert(0, (b'A' + (indeks % 26) as u8) as char);
        if indeks < 26 {
            break;
        }
        indeks = indeks / 26 - 1;
    }
    huruf
}

/// Berkas xlsx sungguhan (Office Open XML) satu lembar, ditulis tanpa
/// dependensi tambahan: zip metode stored (tanpa kompresi) berisi
/// bagian minimal workbook. Sel teks memakai inlineStr, sel angka
/// memakai nilai numerik, sehingga dapat dibuka Excel/LibreOffice dan
/// dibaca ulang pustaka xlsx. Bukan csv yang diganti nama.
pub fn buat_xlsx(nama_lembar: &str, header: &[&str], baris: &[Vec<SelXlsx>]) -> Vec<u8> {
    let mut lembar = String::from(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n\
         <worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\">\
         <sheetData>",
    );
    let tulis_baris = |lembar: &mut String, nomor: usize, sel: &[SelXlsx]| {
        lembar.push_str(&format!("<row r=\"{nomor}\">"));
        for (i, s) in sel.iter().enumerate() {
            let ref_sel = format!("{}{}", kolom_huruf(i), nomor);
            match s {
                SelXlsx::Teks(t) => lembar.push_str(&format!(
                    "<c r=\"{ref_sel}\" t=\"inlineStr\"><is><t xml:space=\"preserve\">{}</t></is></c>",
                    xml_escape(t)
                )),
                SelXlsx::Angka(n) if n.is_finite() => {
                    lembar.push_str(&format!("<c r=\"{ref_sel}\"><v>{n}</v></c>"))
                }
                _ => lembar.push_str(&format!("<c r=\"{ref_sel}\"/>")),
            }
        }
        lembar.push_str("</row>");
    };
    let header_sel: Vec<SelXlsx> = header
        .iter()
        .map(|h| SelXlsx::Teks(h.to_string()))
        .collect();
    tulis_baris(&mut lembar, 1, &header_sel);
    for (i, b) in baris.iter().enumerate() {
        tulis_baris(&mut lembar, i + 2, b);
    }
    lembar.push_str("</sheetData>");
    lembar.push_str(&header_footer_disclaimer());
    lembar.push_str("</worksheet>");

    // Sheet Catatan berisi disclaimer utuh; sheet data tidak diubah
    // strukturnya agar konsumen mesin (mis. SIMAMAD) tidak terganggu.
    let mut catatan = String::from(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n\
         <worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\">\
         <sheetData>",
    );
    tulis_baris(
        &mut catatan,
        1,
        &[SelXlsx::Teks(crate::disclaimer::DISCLAIMER_LAPORAN.to_string())],
    );
    catatan.push_str("</sheetData>");
    catatan.push_str(&header_footer_disclaimer());
    catatan.push_str("</worksheet>");

    let nama = xml_escape(nama_lembar);
    let bagian: Vec<(&str, String)> = vec![
        (
            "[Content_Types].xml",
            "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n\
             <Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">\
             <Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/>\
             <Default Extension=\"xml\" ContentType=\"application/xml\"/>\
             <Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/>\
             <Override PartName=\"/xl/worksheets/sheet1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/>\
             <Override PartName=\"/xl/worksheets/sheet2.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/>\
             </Types>"
                .to_string(),
        ),
        (
            "_rels/.rels",
            "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n\
             <Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">\
             <Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"xl/workbook.xml\"/>\
             </Relationships>"
                .to_string(),
        ),
        (
            "xl/workbook.xml",
            format!(
                "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n\
                 <workbook xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" \
                 xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\">\
                 <sheets><sheet name=\"{nama}\" sheetId=\"1\" r:id=\"rId1\"/><sheet name=\"Catatan\" sheetId=\"2\" r:id=\"rId2\"/></sheets></workbook>"
            ),
        ),
        (
            "xl/_rels/workbook.xml.rels",
            "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n\
             <Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">\
             <Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet1.xml\"/>\
             <Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet2.xml\"/>\
             </Relationships>"
                .to_string(),
        ),
        ("xl/worksheets/sheet1.xml", lembar),
        ("xl/worksheets/sheet2.xml", catatan),
    ];
    zip_stored(&bagian)
}

/// Elemen pageMargins + headerFooter standar OOXML berisi disclaimer
/// utuh sebagai footer cetak (oddFooter, rata tengah, 8pt). Redaksi
/// 315 karakter melebihi batas footer cetak Microsoft Excel (255
/// karakter termasuk kode format), sehingga Excel mungkin memotong
/// tampilan footer saat mencetak; LibreOffice menampilkan redaksi
/// utuh dan catatan di sheet Catatan adalah jaminan terbaca.
fn header_footer_disclaimer() -> String {
    format!(
        "<pageMargins left=\"0.4\" right=\"0.4\" top=\"0.6\" bottom=\"0.6\" header=\"0.3\" footer=\"0.3\"/>\
         <headerFooter><oddFooter>&amp;C&amp;8{}</oddFooter></headerFooter>",
        xml_escape(crate::disclaimer::DISCLAIMER_LAPORAN)
    )
}

/// Ekspor xlsx tabel neraca per sistem; kolom angka ditulis numerik.
pub fn ekspor_xlsx(baris: &[BarisSistem]) -> Vec<u8> {
    let isi: Vec<Vec<SelXlsx>> = baris
        .iter()
        .map(|b| {
            let teks = baris_ekspor(b);
            teks.into_iter()
                .enumerate()
                .map(|(i, nilai)| {
                    // Kolom numerik: sr, jiwa, debit, kebutuhan, sisa,
                    // pemanfaatan, potensi (indeks mengikuti KOLOM_EKSPOR).
                    if matches!(i, 6 | 7 | 8 | 11 | 12 | 13 | 14 | 15) {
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
    buat_xlsx("Neraca air", &KOLOM_EKSPOR_NERACA, &isi)
}

fn crc32(data: &[u8]) -> u32 {
    let mut crc: u32 = 0xFFFF_FFFF;
    for &byte in data {
        crc ^= byte as u32;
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

/// Zip metode stored (tanpa kompresi), cukup untuk berkas xlsx kecil
/// hasil ekspor tabel. Tanggal zip tetap 1980-01-01 agar deterministik.
fn zip_stored(bagian: &[(&str, String)]) -> Vec<u8> {
    let mut out: Vec<u8> = Vec::new();
    let mut direktori: Vec<u8> = Vec::new();
    for (nama, isi) in bagian {
        let data = isi.as_bytes();
        let crc = crc32(data);
        let offset = out.len() as u32;
        // Local file header.
        out.extend_from_slice(&0x0403_4b50u32.to_le_bytes());
        out.extend_from_slice(&20u16.to_le_bytes()); // versi
        out.extend_from_slice(&0x0800u16.to_le_bytes()); // flag UTF-8
        out.extend_from_slice(&0u16.to_le_bytes()); // metode stored
        out.extend_from_slice(&0u16.to_le_bytes()); // waktu
        out.extend_from_slice(&0x21u16.to_le_bytes()); // tanggal 1980-01-01
        out.extend_from_slice(&crc.to_le_bytes());
        out.extend_from_slice(&(data.len() as u32).to_le_bytes());
        out.extend_from_slice(&(data.len() as u32).to_le_bytes());
        out.extend_from_slice(&(nama.len() as u16).to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes()); // extra
        out.extend_from_slice(nama.as_bytes());
        out.extend_from_slice(data);
        // Central directory entry.
        direktori.extend_from_slice(&0x0201_4b50u32.to_le_bytes());
        direktori.extend_from_slice(&20u16.to_le_bytes());
        direktori.extend_from_slice(&20u16.to_le_bytes());
        direktori.extend_from_slice(&0x0800u16.to_le_bytes());
        direktori.extend_from_slice(&0u16.to_le_bytes());
        direktori.extend_from_slice(&0u16.to_le_bytes());
        direktori.extend_from_slice(&0x21u16.to_le_bytes());
        direktori.extend_from_slice(&crc.to_le_bytes());
        direktori.extend_from_slice(&(data.len() as u32).to_le_bytes());
        direktori.extend_from_slice(&(data.len() as u32).to_le_bytes());
        direktori.extend_from_slice(&(nama.len() as u16).to_le_bytes());
        direktori.extend_from_slice(&0u16.to_le_bytes()); // extra
        direktori.extend_from_slice(&0u16.to_le_bytes()); // komentar
        direktori.extend_from_slice(&0u16.to_le_bytes()); // disk
        direktori.extend_from_slice(&0u16.to_le_bytes()); // atribut internal
        direktori.extend_from_slice(&0u32.to_le_bytes()); // atribut eksternal
        direktori.extend_from_slice(&offset.to_le_bytes());
        direktori.extend_from_slice(nama.as_bytes());
    }
    let awal_direktori = out.len() as u32;
    out.extend_from_slice(&direktori);
    // End of central directory.
    out.extend_from_slice(&0x0605_4b50u32.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out.extend_from_slice(&(bagian.len() as u16).to_le_bytes());
    out.extend_from_slice(&(bagian.len() as u16).to_le_bytes());
    out.extend_from_slice(&(direktori.len() as u32).to_le_bytes());
    out.extend_from_slice(&awal_direktori.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn masukan_contoh() -> MasukanNeraca {
        // Contoh manual: 2 sumber, debit kemarau total 5 lps;
        // SR terpasang 600, mengalir 500; jiwa SR 2.000 (4 jiwa/SR),
        // jiwa non-SR 0 tercatat lewat jiwa_sr saja.
        MasukanNeraca {
            jumlah_sumber: 2,
            sumber_berdebit_kemarau: 2,
            debit_kemarau_total_lps: Some(5.0),
            sr_terpasang: Some(600),
            sr_mengalir: Some(500),
            jiwa_sr: Some(2000),
            jiwa_non_sr: None,
            status_keberfungsian: StatusKeberfungsian::BerfungsiBaik,
        }
    }

    #[test]
    fn neraca_contoh_manual_kebutuhan_kehilangan_sisa_potensi() {
        // Asumsi bawaan: standar 60, kehilangan 20%, jiwa/SR asumsi 4.
        // Ketersediaan = 5 x 86.400 = 432.000 liter/hari.
        // Kebutuhan bersih = 2.000 x 60 = 120.000.
        // Kebutuhan total = 120.000 / 0,8 = 150.000.
        // Sisa = 282.000 liter/hari = 3,26 lps (dibulatkan 2 desimal).
        // Pemanfaatan = 150.000 / 432.000 = 34,7%.
        // Potensi = floor(282.000 / (60 x 4 / 0,8)) = floor(282.000/300) = 940.
        let hasil = hitung_neraca(&masukan_contoh(), &AsumsiNeraca::default());
        assert_eq!(hasil.status, StatusNeraca::Cukup);
        assert_eq!(hasil.debit_andal_lps, Some(5.0));
        assert_eq!(hasil.ketersediaan_liter_per_hari, Some(432_000.0));
        assert_eq!(hasil.jiwa_terlayani, Some(2000.0));
        assert!(!hasil.jiwa_estimasi);
        assert_eq!(hasil.kebutuhan_bersih_liter_per_hari, Some(120_000.0));
        assert_eq!(hasil.kebutuhan_total_liter_per_hari, Some(150_000.0));
        assert_eq!(hasil.sisa_liter_per_hari, Some(282_000.0));
        assert_eq!(hasil.sisa_lps, Some(3.26));
        assert_eq!(hasil.tingkat_pemanfaatan_persen, Some(34.7));
        assert_eq!(hasil.potensi_tambah_sr, Some(940));
        assert_eq!(hasil.jiwa_per_sr_dipakai, Some(4.0));
        assert!(hasil.jiwa_per_sr_dari_data);
        assert!(hasil.penanda.is_empty());
    }

    #[test]
    fn potensi_sr_dibulatkan_ke_bawah_bukan_ke_terdekat() {
        // Debit 1,01 lps = 87.264 liter/hari; jiwa 1.000, standar 60,
        // kehilangan 20%: total 75.000, sisa 12.264.
        // Per SR perlu 300 liter/hari produksi: 12.264/300 = 40,88 -> 40.
        let masukan = MasukanNeraca {
            jumlah_sumber: 1,
            sumber_berdebit_kemarau: 1,
            debit_kemarau_total_lps: Some(1.01),
            sr_terpasang: Some(250),
            sr_mengalir: Some(250),
            jiwa_sr: Some(1000),
            jiwa_non_sr: None,
            status_keberfungsian: StatusKeberfungsian::BerfungsiBaik,
        };
        let hasil = hitung_neraca(&masukan, &AsumsiNeraca::default());
        assert_eq!(hasil.sisa_liter_per_hari, Some(12_264.0));
        assert_eq!(hasil.potensi_tambah_sr, Some(40));
    }

    #[test]
    fn debit_kurang_dan_debit_nol_kekurangan_air_potensi_nol() {
        // Debit 1 lps = 86.400 < kebutuhan total 150.000: sisa -63.600,
        // pemanfaatan 173,6%, potensi 0.
        let mut masukan = masukan_contoh();
        masukan.debit_kemarau_total_lps = Some(1.0);
        let hasil = hitung_neraca(&masukan, &AsumsiNeraca::default());
        assert_eq!(hasil.status, StatusNeraca::KekuranganAir);
        assert_eq!(hasil.sisa_liter_per_hari, Some(-63_600.0));
        assert_eq!(hasil.tingkat_pemanfaatan_persen, Some(173.6));
        assert_eq!(hasil.potensi_tambah_sr, Some(0));
        assert!(hasil.penanda.contains(&"kekurangan_air".to_string()));

        // Debit nol tercatat: kekurangan, pemanfaatan kosong (bukan
        // tak hingga), rekomendasi menyebut pemeriksaan pengukuran.
        masukan.debit_kemarau_total_lps = Some(0.0);
        let hasil = hitung_neraca(&masukan, &AsumsiNeraca::default());
        assert_eq!(hasil.status, StatusNeraca::KekuranganAir);
        assert_eq!(hasil.tingkat_pemanfaatan_persen, None);
        assert_eq!(hasil.potensi_tambah_sr, Some(0));
        assert!(hasil.rekomendasi.iter().any(|r| r.contains("tercatat nol")));
    }

    #[test]
    fn standar_dan_kehilangan_berubah_mengubah_hasil() {
        // Standar 90, kehilangan 10%: bersih 180.000,
        // total 200.000, sisa 232.000, pemanfaatan 46,3%,
        // potensi floor(232.000 / (90x4/0,9)) = floor(232.000/400) = 580.
        let asumsi = AsumsiNeraca {
            standar_liter_per_orang_hari: 90.0,
            kehilangan_persen: 10.0,
            jiwa_per_sr: 4.0,
        };
        let hasil = hitung_neraca(&masukan_contoh(), &asumsi);
        assert_eq!(hasil.kebutuhan_bersih_liter_per_hari, Some(180_000.0));
        assert_eq!(hasil.kebutuhan_total_liter_per_hari, Some(200_000.0));
        assert_eq!(hasil.sisa_liter_per_hari, Some(232_000.0));
        assert_eq!(hasil.tingkat_pemanfaatan_persen, Some(46.3));
        assert_eq!(hasil.potensi_tambah_sr, Some(580));

        // Standar di bawah SPM ditandai, tetap dihitung.
        let asumsi_rendah = AsumsiNeraca {
            standar_liter_per_orang_hari: 40.0,
            ..AsumsiNeraca::default()
        };
        let hasil = hitung_neraca(&masukan_contoh(), &asumsi_rendah);
        assert!(hasil.penanda.contains(&"standar_di_bawah_spm".to_string()));
        assert_eq!(hasil.kebutuhan_bersih_liter_per_hari, Some(80_000.0));
    }

    #[test]
    fn data_kurang_belum_cukup_data_bukan_angka_karangan() {
        // Tanpa sumber.
        let hasil = hitung_neraca(&MasukanNeraca::default(), &AsumsiNeraca::default());
        assert_eq!(hasil.status, StatusNeraca::BelumCukupData);
        assert_eq!(hasil.potensi_tambah_sr, None);
        assert_eq!(hasil.sisa_liter_per_hari, None);
        assert!(hasil.alasan_belum_cukup.len() >= 2);

        // Satu dari dua sumber belum berdebit kemarau.
        let mut masukan = masukan_contoh();
        masukan.sumber_berdebit_kemarau = 1;
        let hasil = hitung_neraca(&masukan, &AsumsiNeraca::default());
        assert_eq!(hasil.status, StatusNeraca::BelumCukupData);
        assert!(hasil.alasan_belum_cukup[0].contains("1 dari 2 sumber"));

        // Jiwa dan SR kosong walau debit ada.
        let mut masukan = masukan_contoh();
        masukan.jiwa_sr = None;
        masukan.sr_mengalir = None;
        let hasil = hitung_neraca(&masukan, &AsumsiNeraca::default());
        assert_eq!(hasil.status, StatusNeraca::BelumCukupData);
        assert_eq!(hasil.debit_andal_lps, Some(5.0));
    }

    #[test]
    fn jiwa_kosong_diestimasi_dari_sr_dan_ditandai() {
        // SR mengalir 500 x asumsi 4 = 2.000 jiwa estimasi; hasil sama
        // dengan contoh manual tetapi ditandai estimasi dan jiwa/SR dari
        // asumsi, bukan data.
        let mut masukan = masukan_contoh();
        masukan.jiwa_sr = None;
        let hasil = hitung_neraca(&masukan, &AsumsiNeraca::default());
        assert_eq!(hasil.status, StatusNeraca::Cukup);
        assert_eq!(hasil.jiwa_terlayani, Some(2000.0));
        assert!(hasil.jiwa_estimasi);
        assert!(!hasil.jiwa_per_sr_dari_data);
        assert!(hasil.rekomendasi.iter().any(|r| r.contains("estimasi")));
    }

    #[test]
    fn penanda_dan_rekomendasi_keberfungsian() {
        let mut masukan = masukan_contoh();
        masukan.status_keberfungsian = StatusKeberfungsian::TidakBerfungsi;
        let hasil = hitung_neraca(&masukan, &AsumsiNeraca::default());
        assert!(hasil.penanda.contains(&"tidak_berfungsi".to_string()));
        assert!(hasil.rekomendasi.iter().any(|r| r.contains("rehabilitasi")));

        masukan.status_keberfungsian = StatusKeberfungsian::BerfungsiSebagian;
        let hasil = hitung_neraca(&masukan, &AsumsiNeraca::default());
        assert!(hasil.penanda.contains(&"berfungsi_sebagian".to_string()));
        assert!(hasil
            .rekomendasi
            .iter()
            .any(|r| r.contains("berfungsi sebagian")));
    }

    #[test]
    fn asumsi_di_luar_batas_ditolak() {
        for asumsi in [
            AsumsiNeraca {
                standar_liter_per_orang_hari: 0.0,
                ..Default::default()
            },
            AsumsiNeraca {
                kehilangan_persen: 95.0,
                ..Default::default()
            },
            AsumsiNeraca {
                kehilangan_persen: -1.0,
                ..Default::default()
            },
            AsumsiNeraca {
                jiwa_per_sr: 0.5,
                ..Default::default()
            },
            AsumsiNeraca {
                standar_liter_per_orang_hari: f64::NAN,
                ..Default::default()
            },
        ] {
            assert!(asumsi.validasi().is_err(), "{asumsi:?}");
        }
        assert!(AsumsiNeraca::default().validasi().is_ok());
    }

    fn baris(
        id: i64,
        wilayah: WilayahSasaran,
        status_verifikasi: &str,
        kecamatan: &str,
    ) -> BarisSistem {
        BarisSistem {
            network_id: id,
            nama_sistem: format!("Sistem {id}"),
            desa: Some(format!("Desa {id}")),
            kecamatan: Some(kecamatan.to_string()),
            wilayah_sasaran: wilayah,
            status_verifikasi: status_verifikasi.to_string(),
            sr_terpasang: Some(600),
            sr_mengalir: Some(500),
            jiwa_terlayani: Some(2000),
            status_keberfungsian: StatusKeberfungsian::BerfungsiBaik,
            neraca: hitung_neraca(&masukan_contoh(), &AsumsiNeraca::default()),
        }
    }

    #[test]
    fn agregat_resmi_hanya_terverifikasi_internal_menandai() {
        let daftar = vec![
            baris(1, WilayahSasaran::Sasaran, "terverifikasi", "Sukaluyu"),
            baris(2, WilayahSasaran::Sasaran, "diajukan", "Sukaluyu"),
            baris(3, WilayahSasaran::Sasaran, "draf", "Mande"),
        ];
        let resmi = rekap(daftar.iter(), true);
        assert_eq!(resmi.jumlah_sistem, 1);
        assert_eq!(resmi.jumlah_belum_terverifikasi, 0);
        assert_eq!(resmi.sr_mengalir, 500);
        assert_eq!(resmi.jiwa_terlayani, 2000);
        assert_eq!(resmi.potensi_tambah_sr, 940);

        let internal = rekap(daftar.iter(), false);
        assert_eq!(internal.jumlah_sistem, 3);
        assert_eq!(internal.jumlah_belum_terverifikasi, 2);
        assert_eq!(internal.sr_mengalir, 1500);
    }

    #[test]
    fn pemisahan_sasaran_bukan_dan_belum_terpetakan_dari_kabupaten() {
        let daftar = vec![
            baris(1, WilayahSasaran::Sasaran, "terverifikasi", "Sukaluyu"),
            baris(2, WilayahSasaran::BukanSasaran, "terverifikasi", "Cidaun"),
            baris(
                3,
                WilayahSasaran::BelumTerpetakan,
                "terverifikasi",
                "Sukaluyu",
            ),
        ];
        let wilayah = rekap_wilayah(&daftar, true);
        assert_eq!(wilayah.sasaran.jumlah_sistem, 1);
        assert_eq!(wilayah.bukan_sasaran.jumlah_sistem, 1);
        assert_eq!(wilayah.belum_terpetakan.jumlah_sistem, 1);
        assert_eq!(wilayah.seluruh_kabupaten.jumlah_sistem, 3);
        assert_eq!(wilayah.seluruh_kabupaten.jiwa_terlayani, 6000);

        let per_kecamatan = rekap_per_kecamatan(&daftar, true);
        assert_eq!(per_kecamatan.len(), 2);
        let sukaluyu = per_kecamatan
            .iter()
            .find(|k| k.kecamatan == "Sukaluyu")
            .unwrap();
        assert_eq!(sukaluyu.rekap.jumlah_sistem, 2);
        assert_eq!(sukaluyu.sistem_sasaran, 1);
        assert_eq!(sukaluyu.sistem_belum_terpetakan, 1);
    }

    #[test]
    fn target_kosong_belum_diatur_dan_rekonsiliasi_manual() {
        let kosong = rekonsiliasi(2000, 500, None);
        assert!(kosong.target_belum_diatur);
        assert_eq!(kosong.persen_terhadap_target_jiwa, None);
        assert_eq!(kosong.selisih_jiwa, None);

        // Target jiwa 2.500, SR 400: capaian 2.000 jiwa = 80,0%,
        // selisih -500; capaian 500 SR = 125,0%, selisih +100.
        let target = TargetMasukan {
            sumber: Some("jakstrada".into()),
            tahun: Some(2027),
            cakupan_wilayah: Some("sasaran".into()),
            target_jiwa: Some(2500),
            target_sr: Some(400),
            ..Default::default()
        }
        .validasi()
        .unwrap();
        let hasil = rekonsiliasi(2000, 500, Some(&target));
        assert!(!hasil.target_belum_diatur);
        assert_eq!(hasil.persen_terhadap_target_jiwa, Some(80.0));
        assert_eq!(hasil.selisih_jiwa, Some(-500));
        assert_eq!(hasil.persen_terhadap_target_sr, Some(125.0));
        assert_eq!(hasil.selisih_sr, Some(100));
    }

    #[test]
    fn validasi_target_sumber_cakupan_dan_angka() {
        let dasar = TargetMasukan {
            sumber: Some("spm_rpjmd".into()),
            tahun: Some(2029),
            cakupan_wilayah: Some("kabupaten".into()),
            target_persen: Some(85.0),
            ..Default::default()
        };
        assert!(dasar.validasi().is_ok());

        // Tanpa angka target sama sekali ditolak.
        let tanpa_angka = TargetMasukan {
            target_persen: None,
            ..dasar.clone()
        };
        assert!(tanpa_angka.validasi().is_err());

        // Cakupan kecamatan wajib menyebut kecamatan; cakupan sasaran
        // tidak boleh membawa kecamatan.
        let kecamatan_kosong = TargetMasukan {
            cakupan_wilayah: Some("kecamatan".into()),
            ..dasar.clone()
        };
        assert!(kecamatan_kosong.validasi().is_err());
        let sasaran_berkecamatan = TargetMasukan {
            cakupan_wilayah: Some("sasaran".into()),
            kecamatan: Some("Sukaluyu".into()),
            ..dasar.clone()
        };
        assert!(sasaran_berkecamatan.validasi().is_err());

        // Cakupan desa wajib kode Kemendagri berformat benar.
        let desa = TargetMasukan {
            cakupan_wilayah: Some("desa".into()),
            kode_kemendagri_desa: Some("32.03.09.2009".into()),
            ..dasar.clone()
        };
        assert!(desa.validasi().is_ok());
        let desa_salah = TargetMasukan {
            kode_kemendagri_desa: Some("3203092009".into()),
            ..desa
        };
        assert!(desa_salah.validasi().is_err());

        let sumber_salah = TargetMasukan {
            sumber: Some("rpjmd".into()),
            ..dasar
        };
        assert!(sumber_salah.validasi().is_err());
    }

    #[test]
    fn ekspor_csv_dan_xlsx_memuat_baris_sistem() {
        let daftar = vec![baris(
            1,
            WilayahSasaran::Sasaran,
            "terverifikasi",
            "Sukaluyu",
        )];
        let csv = ekspor_csv(&daftar);
        assert!(csv.starts_with('\u{feff}'));
        assert!(csv.contains("sistem;desa;kecamatan;wilayah_sasaran"));
        assert!(csv.contains("Sistem 1;Desa 1;Sukaluyu;sasaran;terverifikasi;ya;600;500;2000"));
        assert!(csv.contains(";cukup;5;150000;282000;34.7;940;"));

        // xlsx adalah zip Office Open XML: tanda tangan PK, bagian
        // workbook dan lembar ada, angka potensi tertulis numerik.
        let xlsx = ekspor_xlsx(&daftar);
        assert_eq!(&xlsx[0..2], b"PK");
        let teks = String::from_utf8_lossy(&xlsx);
        assert!(teks.contains("[Content_Types].xml"));
        assert!(teks.contains("xl/worksheets/sheet1.xml"));
        assert!(teks.contains("<v>940</v>"));
        assert!(teks.contains("Sistem 1"));
        // Disclaimer utuh di sheet Catatan dan sebagai oddFooter di
        // semua sheet; struktur sheet data tidak berubah.
        assert!(teks.contains("Catatan"));
        assert!(teks.contains(crate::disclaimer::DISCLAIMER_LAPORAN));
        assert_eq!(teks.matches("<oddFooter>").count(), 2);
        // Akhir direktori zip ada di ekor berkas.
        assert!(xlsx.windows(4).any(|w| w == [0x50, 0x4b, 0x05, 0x06]));
    }

    #[test]
    fn crc32_dan_kolom_huruf() {
        // Nilai baku CRC-32 untuk "123456789".
        assert_eq!(crc32(b"123456789"), 0xCBF4_3926);
        assert_eq!(kolom_huruf(0), "A");
        assert_eq!(kolom_huruf(25), "Z");
        assert_eq!(kolom_huruf(26), "AA");
        assert_eq!(kolom_huruf(27), "AB");
    }
}
