//! Aturan model data SIMAMAD dan kinerja periodik per sistem/unit SPAM
//! (penyesuaian KAK Database SPAM Perdesaan 2027 tahap 1). Tidak bergantung
//! pada HTTP atau database.
//!
//! Keputusan desain:
//! - Status keberfungsian dihitung dari ambang KAK, tidak disimpan:
//!   <40% tidak berfungsi, 40-80% berfungsi sebagian, >80% berfungsi baik.
//!   Persentase dasarnya SR mengalir terhadap SR terpasang; bila sistem
//!   tidak punya SR terpasang tetapi punya HU/KU terpasang, dasarnya
//!   HU+KU mengalir terhadap HU+KU terpasang. Batas 40 dan 80 masuk
//!   "berfungsi sebagian". Perbandingan memakai aritmetika integer supaya
//!   batasnya persis, bukan float.
//! - Iuran dan biaya O/M agregat triwulan adalah isian manual untuk data
//!   historis. Turunan triwulan dari keuangan transaksional existing
//!   dihitung saat dibaca di pipa-store dan ditampilkan berdampingan;
//!   keduanya tidak saling menimpa dan tidak ditulis ganda.
//! - Bidang kosong berarti belum diisi (NULL), bukan nol, kecuali angka
//!   kinerja yang memang dicatat nol oleh pengisi.
//! - Data di modul ini seluruhnya agregat per sistem; tidak ada data
//!   pelanggan perorangan.

use serde::{Deserialize, Serialize};

use crate::tanggal::Tanggal;

pub const BENTUK_PENGELOLA: [&str; 5] = ["kpspam", "bum_desa", "pokmas", "unit_desa", "lainnya"];

pub const STATUS_KEAKTIFAN: [&str; 3] = ["aktif", "tidak_aktif", "belum_beroperasi"];

pub const HASIL_KUALITAS_AIR: [&str; 3] = ["memenuhi", "tidak_memenuhi", "belum_diuji"];

pub const JENIS_SUMBER: [&str; 4] = ["mata_air", "sumur_bor", "air_permukaan", "lainnya"];

pub const STATUS_IZIN_SUMBER: [&str; 4] = [
    "berizin",
    "dalam_proses",
    "belum_berizin",
    "tidak_diketahui",
];

/// Batas wajar isian, sama dengan CHECK migrasi 0034.
pub const MAKS_SR: i64 = 10_000_000;
pub const MAKS_HU_KU: i64 = 1_000_000;
pub const MAKS_KK: i64 = 10_000_000;
pub const MAKS_JIWA: i64 = 100_000_000;
pub const MAKS_RP_TRIWULAN: i64 = 1_000_000_000_000;
pub const MAKS_DEBIT_LPS: f64 = 100_000.0;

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

fn pilihan(label: &str, nilai: &Option<String>, daftar: &[&str]) -> Result<Option<String>, String> {
    let Some(teks) = teks_bersih(label, nilai, 60)? else {
        return Ok(None);
    };
    if daftar.contains(&teks.as_str()) {
        Ok(Some(teks))
    } else {
        Err(format!("{label} tidak dikenal: {teks}"))
    }
}

fn angka(label: &str, nilai: Option<i64>, maks: i64) -> Result<Option<i64>, String> {
    match nilai {
        None => Ok(None),
        Some(n) if (0..=maks).contains(&n) => Ok(Some(n)),
        Some(n) if n < 0 => Err(format!("{label} tidak boleh negatif: {n}")),
        Some(n) => Err(format!("{label} maksimal {maks}: {n}")),
    }
}

fn desimal(label: &str, nilai: Option<f64>, maks: f64) -> Result<Option<f64>, String> {
    match nilai {
        None => Ok(None),
        Some(n) if n.is_finite() && (0.0..=maks).contains(&n) => Ok(Some(n)),
        Some(n) => Err(format!("{label} harus antara 0 dan {maks}: {n}")),
    }
}

fn tanggal(label: &str, nilai: &Option<String>) -> Result<Option<String>, String> {
    let Some(teks) = teks_bersih(label, nilai, 10)? else {
        return Ok(None);
    };
    Tanggal::parse(&teks)
        .map_err(|_| format!("{label} harus tanggal valid berformat YYYY-MM-DD: {teks}"))?;
    Ok(Some(teks))
}

/// Kode wilayah Kemendagri desa: provinsi.kabupaten.kecamatan.desa,
/// contoh 32.03.01.2001.
pub fn kode_kemendagri_valid(kode: &str) -> bool {
    let bagian: Vec<&str> = kode.split('.').collect();
    bagian.len() == 4
        && [2usize, 2, 2, 4]
            .iter()
            .zip(&bagian)
            .all(|(panjang, b)| b.len() == *panjang && b.bytes().all(|c| c.is_ascii_digit()))
}

/// Kode/ID SIMSPAM: huruf, angka, titik, garis miring, strip, garis bawah;
/// diawali huruf atau angka, maksimal 64 karakter.
pub fn kode_simspam_valid(kode: &str) -> bool {
    !kode.is_empty()
        && kode.chars().count() <= 64
        && kode
            .chars()
            .next()
            .is_some_and(|c| c.is_ascii_alphanumeric())
        && kode
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '/' | '-' | '_'))
}

// ---------------------------------------------------------------------------
// Identitas sistem
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Default, Deserialize)]
pub struct SistemMasukan {
    pub kode_simspam: Option<String>,
    pub kode_kemendagri_desa: Option<String>,
    pub bentuk_pengelola: Option<String>,
    pub dasar_pembentukan: Option<String>,
    pub tahun_pembentukan: Option<i64>,
    pub status_keaktifan: Option<String>,
    pub catatan: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SistemIsian {
    pub kode_simspam: Option<String>,
    pub kode_kemendagri_desa: Option<String>,
    pub bentuk_pengelola: Option<String>,
    pub dasar_pembentukan: Option<String>,
    pub tahun_pembentukan: Option<i64>,
    pub status_keaktifan: Option<String>,
    pub catatan: Option<String>,
}

impl SistemMasukan {
    pub fn validasi(&self) -> Result<SistemIsian, String> {
        let kode_simspam = teks_bersih("kode SIMSPAM", &self.kode_simspam, 64)?;
        if let Some(kode) = &kode_simspam {
            if !kode_simspam_valid(kode) {
                return Err(format!(
                    "kode SIMSPAM hanya boleh huruf, angka, titik, garis miring, strip, dan garis bawah: {kode}"
                ));
            }
        }
        let kode_kemendagri_desa =
            teks_bersih("kode wilayah Kemendagri", &self.kode_kemendagri_desa, 13)?;
        if let Some(kode) = &kode_kemendagri_desa {
            if !kode_kemendagri_valid(kode) {
                return Err(format!(
                    "kode wilayah Kemendagri harus berformat provinsi.kabupaten.kecamatan.desa, contoh 32.03.01.2001: {kode}"
                ));
            }
        }
        let tahun_pembentukan = match self.tahun_pembentukan {
            None => None,
            Some(n) if (1900..=2100).contains(&n) => Some(n),
            Some(n) => return Err(format!("tahun pembentukan harus antara 1900 dan 2100: {n}")),
        };
        Ok(SistemIsian {
            kode_simspam,
            kode_kemendagri_desa,
            bentuk_pengelola: pilihan(
                "bentuk pengelola",
                &self.bentuk_pengelola,
                &BENTUK_PENGELOLA,
            )?,
            dasar_pembentukan: teks_bersih("dasar pembentukan", &self.dasar_pembentukan, 500)?,
            tahun_pembentukan,
            status_keaktifan: pilihan(
                "status keaktifan",
                &self.status_keaktifan,
                &STATUS_KEAKTIFAN,
            )?,
            catatan: teks_bersih("catatan", &self.catatan, 1000)?,
        })
    }
}

// ---------------------------------------------------------------------------
// Kinerja triwulan dan status keberfungsian
// ---------------------------------------------------------------------------

/// Status keberfungsian menurut ambang KAK.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StatusKeberfungsian {
    TidakBerfungsi,
    BerfungsiSebagian,
    BerfungsiBaik,
    /// Belum ada dasar hitung (terpasang kosong atau nol).
    BelumDinilai,
}

impl StatusKeberfungsian {
    pub fn as_str(self) -> &'static str {
        match self {
            StatusKeberfungsian::TidakBerfungsi => "tidak_berfungsi",
            StatusKeberfungsian::BerfungsiSebagian => "berfungsi_sebagian",
            StatusKeberfungsian::BerfungsiBaik => "berfungsi_baik",
            StatusKeberfungsian::BelumDinilai => "belum_dinilai",
        }
    }
}

/// Dasar hitung keberfungsian: (mengalir, terpasang, label dasar).
/// SR didahulukan; HU+KU hanya bila SR terpasang kosong atau nol.
pub fn dasar_keberfungsian(
    sr_terpasang: Option<i64>,
    sr_mengalir: Option<i64>,
    hu_terpasang: Option<i64>,
    hu_mengalir: Option<i64>,
    ku_terpasang: Option<i64>,
    ku_mengalir: Option<i64>,
) -> Option<(i64, i64, &'static str)> {
    if let (Some(terpasang), Some(mengalir)) = (sr_terpasang, sr_mengalir) {
        if terpasang > 0 {
            return Some((mengalir, terpasang, "sr"));
        }
    }
    let terpasang = hu_terpasang.unwrap_or(0) + ku_terpasang.unwrap_or(0);
    if terpasang > 0 {
        let mengalir = hu_mengalir.unwrap_or(0) + ku_mengalir.unwrap_or(0);
        return Some((mengalir, terpasang, "hu_ku"));
    }
    None
}

/// Status keberfungsian dari pasangan mengalir/terpasang. Batas 40% dan
/// 80% masuk berfungsi sebagian (ambang KAK: <40 tidak berfungsi,
/// 40-80 sebagian, >80 baik). Integer persis, tanpa float.
pub fn status_keberfungsian(mengalir: i64, terpasang: i64) -> StatusKeberfungsian {
    if terpasang <= 0 {
        return StatusKeberfungsian::BelumDinilai;
    }
    let kiri = mengalir.saturating_mul(100);
    if kiri < 40 * terpasang {
        StatusKeberfungsian::TidakBerfungsi
    } else if kiri <= 80 * terpasang {
        StatusKeberfungsian::BerfungsiSebagian
    } else {
        StatusKeberfungsian::BerfungsiBaik
    }
}

/// Persen mengalir terhadap terpasang untuk tampilan, satu desimal.
pub fn persen_keberfungsian(mengalir: i64, terpasang: i64) -> Option<f64> {
    if terpasang <= 0 {
        return None;
    }
    Some((mengalir as f64 * 1000.0 / terpasang as f64).round() / 10.0)
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct KinerjaMasukan {
    pub tahun: Option<i64>,
    pub triwulan: Option<i64>,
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
    pub iuran_terkumpul_rp: Option<i64>,
    pub biaya_om_rp: Option<i64>,
    pub jumlah_pembayar: Option<i64>,
    pub catatan: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct KinerjaIsian {
    pub tahun: i64,
    pub triwulan: i64,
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
    pub iuran_terkumpul_rp: Option<i64>,
    pub biaya_om_rp: Option<i64>,
    pub jumlah_pembayar: Option<i64>,
    pub catatan: Option<String>,
}

fn pasangan_mengalir(
    label: &str,
    terpasang: Option<i64>,
    mengalir: Option<i64>,
) -> Result<(), String> {
    match (terpasang, mengalir) {
        (None, Some(_)) => Err(format!(
            "{label} mengalir tidak bisa diisi sebelum {label} terpasang diisi"
        )),
        (Some(t), Some(m)) if m > t => Err(format!(
            "{label} mengalir ({m}) tidak boleh melebihi {label} terpasang ({t})"
        )),
        _ => Ok(()),
    }
}

impl KinerjaMasukan {
    pub fn validasi(&self) -> Result<KinerjaIsian, String> {
        let tahun = match self.tahun {
            Some(n) if (2000..=2100).contains(&n) => n,
            Some(n) => return Err(format!("tahun kinerja harus antara 2000 dan 2100: {n}")),
            None => return Err("tahun kinerja wajib diisi".into()),
        };
        let triwulan = match self.triwulan {
            Some(n) if (1..=4).contains(&n) => n,
            Some(n) => return Err(format!("triwulan harus antara 1 dan 4: {n}")),
            None => return Err("triwulan wajib diisi".into()),
        };
        let sr_terpasang = angka("SR terpasang", self.sr_terpasang, MAKS_SR)?;
        let sr_mengalir = angka("SR mengalir", self.sr_mengalir, MAKS_SR)?;
        let hu_terpasang = angka("HU terpasang", self.hu_terpasang, MAKS_HU_KU)?;
        let hu_mengalir = angka("HU mengalir", self.hu_mengalir, MAKS_HU_KU)?;
        let ku_terpasang = angka("KU terpasang", self.ku_terpasang, MAKS_HU_KU)?;
        let ku_mengalir = angka("KU mengalir", self.ku_mengalir, MAKS_HU_KU)?;
        pasangan_mengalir("SR", sr_terpasang, sr_mengalir)?;
        pasangan_mengalir("HU", hu_terpasang, hu_mengalir)?;
        pasangan_mengalir("KU", ku_terpasang, ku_mengalir)?;
        let jumlah_pembayar = angka("jumlah pembayar", self.jumlah_pembayar, MAKS_SR)?;
        if let (Some(pembayar), Some(terpasang)) = (jumlah_pembayar, sr_terpasang) {
            if pembayar > terpasang {
                return Err(format!(
                    "jumlah pembayar ({pembayar}) tidak boleh melebihi SR terpasang ({terpasang})"
                ));
            }
        }
        Ok(KinerjaIsian {
            tahun,
            triwulan,
            sr_terpasang,
            sr_mengalir,
            hu_terpasang,
            hu_mengalir,
            ku_terpasang,
            ku_mengalir,
            kk_sr: angka("KK terlayani SR", self.kk_sr, MAKS_KK)?,
            jiwa_sr: angka("jiwa terlayani SR", self.jiwa_sr, MAKS_JIWA)?,
            kk_non_sr: angka("KK terlayani non-SR", self.kk_non_sr, MAKS_KK)?,
            jiwa_non_sr: angka("jiwa terlayani non-SR", self.jiwa_non_sr, MAKS_JIWA)?,
            kontinuitas_jam_per_hari: desimal(
                "kontinuitas jam per hari",
                self.kontinuitas_jam_per_hari,
                24.0,
            )?,
            iuran_terkumpul_rp: angka(
                "iuran terkumpul",
                self.iuran_terkumpul_rp,
                MAKS_RP_TRIWULAN,
            )?,
            biaya_om_rp: angka(
                "biaya operasi dan pemeliharaan",
                self.biaya_om_rp,
                MAKS_RP_TRIWULAN,
            )?,
            jumlah_pembayar,
            catatan: teks_bersih("catatan", &self.catatan, 1000)?,
        })
    }
}

// ---------------------------------------------------------------------------
// Kualitas air
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Default, Deserialize)]
pub struct KualitasAirMasukan {
    pub tanggal_pemeriksaan: Option<String>,
    pub hasil: Option<String>,
    pub parameter_tidak_memenuhi: Option<String>,
    pub catatan: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct KualitasAirIsian {
    pub tanggal_pemeriksaan: String,
    pub hasil: String,
    pub parameter_tidak_memenuhi: Option<String>,
    pub catatan: Option<String>,
}

impl KualitasAirMasukan {
    pub fn validasi(&self) -> Result<KualitasAirIsian, String> {
        let tanggal_pemeriksaan = tanggal("tanggal pemeriksaan", &self.tanggal_pemeriksaan)?
            .ok_or_else(|| "tanggal pemeriksaan wajib diisi".to_string())?;
        let hasil = pilihan(
            "hasil pemeriksaan kualitas air",
            &self.hasil,
            &HASIL_KUALITAS_AIR,
        )?
        .ok_or_else(|| "hasil pemeriksaan kualitas air wajib diisi".to_string())?;
        let parameter = teks_bersih(
            "parameter yang tidak memenuhi",
            &self.parameter_tidak_memenuhi,
            500,
        )?;
        match (hasil.as_str(), &parameter) {
            ("tidak_memenuhi", None) => {
                return Err(
                    "parameter yang tidak memenuhi wajib diisi bila hasil tidak memenuhi".into(),
                )
            }
            ("tidak_memenuhi", Some(_)) => {}
            (_, Some(_)) => {
                return Err(
                    "parameter yang tidak memenuhi hanya diisi bila hasil tidak memenuhi".into(),
                )
            }
            _ => {}
        }
        Ok(KualitasAirIsian {
            tanggal_pemeriksaan,
            hasil,
            parameter_tidak_memenuhi: parameter,
            catatan: teks_bersih("catatan", &self.catatan, 1000)?,
        })
    }
}

// ---------------------------------------------------------------------------
// Sumber air
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Default, Deserialize)]
pub struct SumberAirMasukan {
    pub nama_sumber: Option<String>,
    pub jenis_sumber: Option<String>,
    pub debit_hujan_lps: Option<f64>,
    pub debit_kemarau_lps: Option<f64>,
    pub metode_pengukuran: Option<String>,
    pub tanggal_pengukuran: Option<String>,
    pub status_izin: Option<String>,
    pub ada_konflik: Option<bool>,
    pub keterangan_konflik: Option<String>,
    pub catatan: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SumberAirIsian {
    pub nama_sumber: String,
    pub jenis_sumber: Option<String>,
    pub debit_hujan_lps: Option<f64>,
    pub debit_kemarau_lps: Option<f64>,
    pub metode_pengukuran: Option<String>,
    pub tanggal_pengukuran: Option<String>,
    pub status_izin: Option<String>,
    pub ada_konflik: bool,
    pub keterangan_konflik: Option<String>,
    pub catatan: Option<String>,
}

impl SumberAirMasukan {
    pub fn validasi(&self) -> Result<SumberAirIsian, String> {
        let debit_hujan_lps = desimal("debit musim hujan", self.debit_hujan_lps, MAKS_DEBIT_LPS)?;
        let debit_kemarau_lps = desimal(
            "debit musim kemarau",
            self.debit_kemarau_lps,
            MAKS_DEBIT_LPS,
        )?;
        let metode_pengukuran = teks_bersih("metode pengukuran", &self.metode_pengukuran, 200)?;
        let tanggal_pengukuran = tanggal("tanggal pengukuran", &self.tanggal_pengukuran)?;
        if (debit_hujan_lps.is_some() || debit_kemarau_lps.is_some())
            && (metode_pengukuran.is_none() || tanggal_pengukuran.is_none())
        {
            return Err("debit sumber wajib disertai metode dan tanggal pengukuran".into());
        }
        let ada_konflik = self.ada_konflik.unwrap_or(false);
        let keterangan_konflik = teks_bersih("keterangan konflik", &self.keterangan_konflik, 1000)?;
        if ada_konflik && keterangan_konflik.is_none() {
            return Err("keterangan konflik pemanfaatan wajib diisi bila ada konflik".into());
        }
        Ok(SumberAirIsian {
            nama_sumber: teks_wajib("nama sumber", &self.nama_sumber, 200)?,
            jenis_sumber: pilihan("jenis sumber", &self.jenis_sumber, &JENIS_SUMBER)?,
            debit_hujan_lps,
            debit_kemarau_lps,
            metode_pengukuran,
            tanggal_pengukuran,
            status_izin: pilihan("status izin", &self.status_izin, &STATUS_IZIN_SUMBER)?,
            ada_konflik,
            keterangan_konflik: if ada_konflik {
                keterangan_konflik
            } else {
                None
            },
            catatan: teks_bersih("catatan", &self.catatan, 1000)?,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ambang_keberfungsian_batas_40_dan_80_masuk_sebagian() {
        use StatusKeberfungsian::*;
        // Tepat di bawah 40%: tidak berfungsi.
        assert_eq!(status_keberfungsian(39, 100), TidakBerfungsi);
        assert_eq!(status_keberfungsian(399, 1000), TidakBerfungsi);
        assert_eq!(status_keberfungsian(0, 100), TidakBerfungsi);
        // Tepat 40% dan tepat 80%: berfungsi sebagian.
        assert_eq!(status_keberfungsian(40, 100), BerfungsiSebagian);
        assert_eq!(status_keberfungsian(2, 5), BerfungsiSebagian);
        assert_eq!(status_keberfungsian(80, 100), BerfungsiSebagian);
        assert_eq!(status_keberfungsian(4, 5), BerfungsiSebagian);
        assert_eq!(status_keberfungsian(60, 100), BerfungsiSebagian);
        // Di atas 80%: berfungsi baik.
        assert_eq!(status_keberfungsian(81, 100), BerfungsiBaik);
        assert_eq!(status_keberfungsian(801, 1000), BerfungsiBaik);
        assert_eq!(status_keberfungsian(100, 100), BerfungsiBaik);
        // Tanpa dasar hitung: belum dinilai.
        assert_eq!(status_keberfungsian(0, 0), BelumDinilai);
    }

    #[test]
    fn dasar_keberfungsian_sr_didahulukan_lalu_hu_ku() {
        assert_eq!(
            dasar_keberfungsian(Some(100), Some(50), Some(10), Some(10), None, None),
            Some((50, 100, "sr"))
        );
        // SR terpasang nol: jatuh ke HU+KU.
        assert_eq!(
            dasar_keberfungsian(Some(0), Some(0), Some(6), Some(3), Some(4), Some(1)),
            Some((4, 10, "hu_ku"))
        );
        // SR belum diisi sama sekali: HU+KU.
        assert_eq!(
            dasar_keberfungsian(None, None, Some(5), Some(5), None, None),
            Some((5, 5, "hu_ku"))
        );
        assert_eq!(
            dasar_keberfungsian(None, None, None, None, None, None),
            None
        );
        assert_eq!(
            dasar_keberfungsian(Some(0), Some(0), Some(0), Some(0), None, None),
            None
        );
        assert_eq!(persen_keberfungsian(1, 3), Some(33.3));
        assert_eq!(persen_keberfungsian(0, 0), None);
    }

    #[test]
    fn kinerja_menolak_negatif_dan_mengalir_melebihi_terpasang() {
        let dasar = KinerjaMasukan {
            tahun: Some(2026),
            triwulan: Some(2),
            ..Default::default()
        };
        assert!(dasar.validasi().is_ok());

        let negatif = KinerjaMasukan {
            sr_terpasang: Some(-1),
            ..dasar.clone()
        };
        assert!(negatif
            .validasi()
            .unwrap_err()
            .contains("tidak boleh negatif"));

        let mengalir_lebih = KinerjaMasukan {
            sr_terpasang: Some(100),
            sr_mengalir: Some(101),
            ..dasar.clone()
        };
        assert!(mengalir_lebih
            .validasi()
            .unwrap_err()
            .contains("tidak boleh melebihi"));

        let mengalir_tanpa_terpasang = KinerjaMasukan {
            hu_mengalir: Some(1),
            ..dasar.clone()
        };
        assert!(mengalir_tanpa_terpasang.validasi().is_err());

        let pembayar_lebih = KinerjaMasukan {
            sr_terpasang: Some(10),
            jumlah_pembayar: Some(11),
            ..dasar.clone()
        };
        assert!(pembayar_lebih.validasi().is_err());

        let kontinuitas_lebih = KinerjaMasukan {
            kontinuitas_jam_per_hari: Some(24.5),
            ..dasar.clone()
        };
        assert!(kontinuitas_lebih.validasi().is_err());
        let kontinuitas_pas = KinerjaMasukan {
            kontinuitas_jam_per_hari: Some(24.0),
            ..dasar.clone()
        };
        assert!(kontinuitas_pas.validasi().is_ok());

        let iuran_negatif = KinerjaMasukan {
            iuran_terkumpul_rp: Some(-5),
            ..dasar.clone()
        };
        assert!(iuran_negatif.validasi().is_err());

        for triwulan in [0, 5] {
            let salah = KinerjaMasukan {
                triwulan: Some(triwulan),
                ..dasar.clone()
            };
            assert!(salah.validasi().is_err());
        }
        let tanpa_tahun = KinerjaMasukan {
            tahun: None,
            ..dasar
        };
        assert!(tanpa_tahun.validasi().is_err());
    }

    #[test]
    fn sistem_memvalidasi_kode_simspam_dan_kemendagri() {
        assert!(kode_kemendagri_valid("32.03.01.2001"));
        assert!(!kode_kemendagri_valid("32.03.01.201"));
        assert!(!kode_kemendagri_valid("3203012001"));
        assert!(!kode_kemendagri_valid("32.03.01.200a"));
        assert!(kode_simspam_valid("SIMSPAM-32.03/001"));
        assert!(!kode_simspam_valid("-diawali-strip"));
        assert!(!kode_simspam_valid("ada spasi"));
        assert!(!kode_simspam_valid(""));

        let isian = SistemMasukan {
            kode_simspam: Some("  SPAM-001 ".into()),
            kode_kemendagri_desa: Some("32.03.01.2001".into()),
            bentuk_pengelola: Some("bum_desa".into()),
            status_keaktifan: Some("aktif".into()),
            ..Default::default()
        }
        .validasi()
        .unwrap();
        assert_eq!(isian.kode_simspam.as_deref(), Some("SPAM-001"));

        let bentuk_salah = SistemMasukan {
            bentuk_pengelola: Some("perumdam".into()),
            ..Default::default()
        };
        assert!(bentuk_salah.validasi().is_err());
    }

    #[test]
    fn kualitas_air_parameter_wajib_hanya_bila_tidak_memenuhi() {
        let tanpa_parameter = KualitasAirMasukan {
            tanggal_pemeriksaan: Some("2026-11-01".into()),
            hasil: Some("tidak_memenuhi".into()),
            ..Default::default()
        };
        assert!(tanpa_parameter.validasi().is_err());

        let dengan_parameter = KualitasAirMasukan {
            parameter_tidak_memenuhi: Some("E. coli, kekeruhan".into()),
            ..tanpa_parameter.clone()
        };
        assert!(dengan_parameter.validasi().is_ok());

        let memenuhi_berparameter = KualitasAirMasukan {
            tanggal_pemeriksaan: Some("2026-11-01".into()),
            hasil: Some("memenuhi".into()),
            parameter_tidak_memenuhi: Some("E. coli".into()),
            ..Default::default()
        };
        assert!(memenuhi_berparameter.validasi().is_err());

        let tanggal_salah = KualitasAirMasukan {
            tanggal_pemeriksaan: Some("2026-02-30".into()),
            hasil: Some("belum_diuji".into()),
            ..Default::default()
        };
        assert!(tanggal_salah.validasi().is_err());
    }

    #[test]
    fn sumber_air_debit_wajib_metode_dan_tanggal_konflik_wajib_keterangan() {
        let debit_tanpa_metode = SumberAirMasukan {
            nama_sumber: Some("Mata Air Contoh".into()),
            debit_kemarau_lps: Some(2.5),
            ..Default::default()
        };
        assert!(debit_tanpa_metode.validasi().is_err());

        let lengkap = SumberAirMasukan {
            metode_pengukuran: Some("current meter".into()),
            tanggal_pengukuran: Some("2026-09-15".into()),
            ..debit_tanpa_metode.clone()
        };
        assert!(lengkap.validasi().is_ok());

        let debit_negatif = SumberAirMasukan {
            debit_hujan_lps: Some(-1.0),
            ..lengkap.clone()
        };
        assert!(debit_negatif.validasi().is_err());

        let konflik_tanpa_keterangan = SumberAirMasukan {
            ada_konflik: Some(true),
            ..lengkap.clone()
        };
        assert!(konflik_tanpa_keterangan.validasi().is_err());

        let konflik_lengkap = SumberAirMasukan {
            ada_konflik: Some(true),
            keterangan_konflik: Some("Dipakai juga untuk irigasi".into()),
            ..lengkap
        };
        assert!(konflik_lengkap.validasi().is_ok());
    }
}
