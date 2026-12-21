//! Aturan isian pelanggan: nama, alamat, nomor meter, golongan tarif, dan status. Setiap pelanggan terhubung
//! ke satu titik SR (fitur `sr`). Pemeriksaan bahwa SR itu ada dan berjenis `sr` dilakukan di pipa-store.

use serde::{Deserialize, Serialize};

pub const MAKS_NAMA_PELANGGAN: usize = 120;
pub const MAKS_ALAMAT: usize = 255;
pub const MAKS_NOMOR_METER: usize = 32;
/// Panjang teks nomor HP termasuk `+`, spasi, dan tanda hubung.
pub const MAKS_NO_HP: usize = 20;
/// RT/RW teks pendek alfanumerik, misalnya `001` atau `02A`.
pub const MAKS_RT_RW: usize = 6;

/// Golongan tarif. Nilai teks sama dengan CHECK `pelanggan.golongan_tarif` di migrasi 0015.
/// Daftar ini masih perlu dikonfirmasi dengan tarif resmi PDAM setempat.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GolonganTarif {
    Sosial,
    RumahTangga,
    Niaga,
    Industri,
    Khusus,
}

impl GolonganTarif {
    pub const ALL: [GolonganTarif; 5] = [
        GolonganTarif::Sosial,
        GolonganTarif::RumahTangga,
        GolonganTarif::Niaga,
        GolonganTarif::Industri,
        GolonganTarif::Khusus,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            GolonganTarif::Sosial => "sosial",
            GolonganTarif::RumahTangga => "rumah_tangga",
            GolonganTarif::Niaga => "niaga",
            GolonganTarif::Industri => "industri",
            GolonganTarif::Khusus => "khusus",
        }
    }

    pub fn parse(s: &str) -> Result<Self, String> {
        Self::ALL
            .into_iter()
            .find(|g| g.as_str() == s)
            .ok_or_else(|| format!("golongan tarif tidak dikenal: {s}"))
    }
}

/// Status pelanggan. `putus` berarti sambungan diputus. Data pelanggan tidak dihapus, sehingga riwayat tetap ada.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StatusPelanggan {
    Aktif,
    Putus,
}

impl StatusPelanggan {
    pub fn as_str(self) -> &'static str {
        match self {
            StatusPelanggan::Aktif => "aktif",
            StatusPelanggan::Putus => "putus",
        }
    }

    pub fn parse(s: &str) -> Result<Self, String> {
        match s {
            "aktif" => Ok(StatusPelanggan::Aktif),
            "putus" => Ok(StatusPelanggan::Putus),
            other => Err(format!("status pelanggan tidak dikenal: {other}")),
        }
    }
}

/// Isian pelanggan dari body HTTP, sebelum divalidasi.
#[derive(Debug, Clone, Deserialize)]
pub struct PelangganMasukan {
    pub nama: String,
    #[serde(default)]
    pub alamat: Option<String>,
    #[serde(default)]
    pub nomor_meter: Option<String>,
    pub golongan_tarif: String,
    /// Bila tidak diisi, status dianggap `aktif`.
    #[serde(default)]
    pub status: Option<String>,
    pub sr_feature_id: i64,
    /// Desa pelanggan (ref_desa), dipilih berjenjang kecamatan lalu desa di form.
    #[serde(default)]
    pub desa_id: Option<i64>,
    /// Nama dusun teks bebas, sesudah pilihan desa.
    #[serde(default)]
    pub dusun: Option<String>,
    /// Nomor HP pelanggan; pola nomor Indonesia, boleh kosong.
    #[serde(default)]
    pub no_hp: Option<String>,
    /// RT teks pendek alfanumerik, boleh kosong.
    #[serde(default)]
    pub rt: Option<String>,
    /// RW teks pendek alfanumerik, boleh kosong.
    #[serde(default)]
    pub rw: Option<String>,
}

/// Isian pelanggan baru yang titik SR-nya belum ada: titik dibuat bersama
/// pelanggan dalam satu transaksi (peta) atau per baris impor CSV.
#[derive(Debug, Clone, Deserialize)]
pub struct PelangganBaruMasukan {
    pub nama: String,
    #[serde(default)]
    pub alamat: Option<String>,
    #[serde(default)]
    pub nomor_meter: Option<String>,
    pub golongan_tarif: String,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub desa_id: Option<i64>,
    #[serde(default)]
    pub dusun: Option<String>,
    #[serde(default)]
    pub no_hp: Option<String>,
    #[serde(default)]
    pub rt: Option<String>,
    #[serde(default)]
    pub rw: Option<String>,
}

/// Isian pelanggan yang sudah lolos validasi bentuk. Keberadaan SR diperiksa di database.
#[derive(Debug, Clone, PartialEq)]
pub struct PelangganIsian {
    pub nama: String,
    pub alamat: Option<String>,
    pub nomor_meter: Option<String>,
    pub golongan_tarif: GolonganTarif,
    pub status: StatusPelanggan,
    pub sr_feature_id: i64,
    pub desa_id: Option<i64>,
    pub dusun: Option<String>,
    pub no_hp: Option<String>,
    pub rt: Option<String>,
    pub rw: Option<String>,
}

/// Isian pelanggan baru yang sudah lolos validasi, sebelum titik SR dibuat.
#[derive(Debug, Clone, PartialEq)]
pub struct PelangganBaruIsian {
    pub nama: String,
    pub alamat: Option<String>,
    pub nomor_meter: Option<String>,
    pub golongan_tarif: GolonganTarif,
    pub status: StatusPelanggan,
    pub desa_id: Option<i64>,
    pub dusun: Option<String>,
    pub no_hp: Option<String>,
    pub rt: Option<String>,
    pub rw: Option<String>,
}

impl PelangganBaruIsian {
    /// Pasangkan isian ini dengan titik SR yang baru dibuat dalam transaksi yang sama.
    pub fn ke_isian(self, sr_feature_id: i64) -> PelangganIsian {
        PelangganIsian {
            nama: self.nama,
            alamat: self.alamat,
            nomor_meter: self.nomor_meter,
            golongan_tarif: self.golongan_tarif,
            status: self.status,
            sr_feature_id,
            desa_id: self.desa_id,
            dusun: self.dusun,
            no_hp: self.no_hp,
            rt: self.rt,
            rw: self.rw,
        }
    }
}

fn teks_opsional(v: &Option<String>, maks: usize, label: &str) -> Result<Option<String>, String> {
    let Some(raw) = v else { return Ok(None) };
    let t = raw.trim();
    if t.is_empty() {
        return Ok(None);
    }
    if t.chars().count() > maks {
        return Err(format!("{label} maksimal {maks} karakter"));
    }
    if t.chars().any(char::is_control) {
        return Err(format!("{label} tidak boleh berisi karakter kontrol"));
    }
    Ok(Some(t.to_string()))
}

/// Nomor meter: huruf, angka, tanda hubung, garis miring, dan titik. Spasi di ujung dihapus.
fn periksa_nomor_meter(s: &str) -> Result<(), String> {
    if s.chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '/' | '.'))
    {
        Ok(())
    } else {
        Err("nomor meter hanya boleh berisi huruf, angka, '-', '/', atau '.'".into())
    }
}

/// Nomor HP Indonesia yang wajar: diawali `0` (mis. `0812…`, `0263…`) atau
/// `+62`/`62`, hanya digit dengan spasi atau tanda hubung sebagai pemisah,
/// total 9–15 digit. Nilai disimpan apa adanya sesudah spasi ujung dihapus,
/// supaya format yang dikenal pengelola tidak berubah diam-diam.
fn periksa_no_hp(s: &str) -> Result<(), String> {
    let pesan = "nomor HP harus nomor Indonesia yang wajar, misalnya 081234567890 atau +6281234567890";
    if s.chars().count() > MAKS_NO_HP {
        return Err(format!("nomor HP maksimal {MAKS_NO_HP} karakter"));
    }
    let tanpa_plus = s.strip_prefix('+').unwrap_or(s);
    if tanpa_plus.contains('+')
        || !tanpa_plus.chars().all(|c| c.is_ascii_digit() || matches!(c, ' ' | '-'))
        || !tanpa_plus.chars().next().is_some_and(|c| c.is_ascii_digit())
        || !tanpa_plus.chars().last().is_some_and(|c| c.is_ascii_digit())
    {
        return Err(pesan.into());
    }
    // Pemisah ganda atau berurutan menandakan salah ketik, bukan format lazim.
    if tanpa_plus.contains("  ") || tanpa_plus.contains("--") || tanpa_plus.contains(" -") || tanpa_plus.contains("- ")
    {
        return Err(pesan.into());
    }
    let digit: String = tanpa_plus.chars().filter(char::is_ascii_digit).collect();
    if !(9..=15).contains(&digit.len()) {
        return Err(pesan.into());
    }
    let awalan_ok = if s.starts_with('+') {
        digit.starts_with("62")
    } else {
        digit.starts_with('0') || digit.starts_with("62")
    };
    if !awalan_ok {
        return Err(pesan.into());
    }
    Ok(())
}

/// RT/RW: teks pendek alfanumerik seperti `001`, `02`, atau `02A`.
fn periksa_rt_rw(s: &str, label: &str) -> Result<(), String> {
    if s.chars().count() > MAKS_RT_RW || !s.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err(format!(
            "{label} harus teks alfanumerik maksimal {MAKS_RT_RW} karakter, misalnya 001"
        ));
    }
    Ok(())
}

/// Bagian isian yang sama untuk pelanggan dengan SR existing dan pelanggan baru.
struct IsianUmum {
    nama: String,
    alamat: Option<String>,
    nomor_meter: Option<String>,
    golongan_tarif: GolonganTarif,
    status: StatusPelanggan,
    desa_id: Option<i64>,
    dusun: Option<String>,
    no_hp: Option<String>,
    rt: Option<String>,
    rw: Option<String>,
}

#[allow(clippy::too_many_arguments)]
fn validasi_umum(
    nama_raw: &str,
    alamat: &Option<String>,
    nomor_meter: &Option<String>,
    golongan_tarif: &str,
    status: &Option<String>,
    desa_id: Option<i64>,
    dusun: &Option<String>,
    no_hp: &Option<String>,
    rt: &Option<String>,
    rw: &Option<String>,
) -> Result<IsianUmum, String> {
    let nama = nama_raw.trim();
    if nama.chars().count() < 2 {
        return Err("nama pelanggan minimal 2 karakter".into());
    }
    if nama.chars().count() > MAKS_NAMA_PELANGGAN {
        return Err(format!("nama pelanggan maksimal {MAKS_NAMA_PELANGGAN} karakter"));
    }
    if nama.chars().any(char::is_control) {
        return Err("nama pelanggan tidak boleh berisi karakter kontrol".into());
    }
    let alamat = teks_opsional(alamat, MAKS_ALAMAT, "alamat")?;
    let nomor_meter = teks_opsional(nomor_meter, MAKS_NOMOR_METER, "nomor meter")?;
    if let Some(n) = &nomor_meter {
        periksa_nomor_meter(n)?;
    }
    let golongan_tarif = GolonganTarif::parse(golongan_tarif)?;
    let status = match status.as_deref() {
        None => StatusPelanggan::Aktif,
        Some(s) => StatusPelanggan::parse(s)?,
    };
    if desa_id.is_some_and(|d| d <= 0) {
        return Err("desa pelanggan tidak valid".into());
    }
    let dusun = teks_opsional(dusun, 100, "dusun")?;
    let no_hp = teks_opsional(no_hp, MAKS_NO_HP, "nomor HP")?;
    if let Some(n) = &no_hp {
        periksa_no_hp(n)?;
    }
    let rt = teks_opsional(rt, MAKS_RT_RW, "RT")?;
    if let Some(v) = &rt {
        periksa_rt_rw(v, "RT")?;
    }
    let rw = teks_opsional(rw, MAKS_RT_RW, "RW")?;
    if let Some(v) = &rw {
        periksa_rt_rw(v, "RW")?;
    }
    Ok(IsianUmum {
        nama: nama.to_string(),
        alamat,
        nomor_meter,
        golongan_tarif,
        status,
        desa_id,
        dusun,
        no_hp,
        rt,
        rw,
    })
}

impl From<IsianUmum> for PelangganBaruIsian {
    fn from(u: IsianUmum) -> Self {
        PelangganBaruIsian {
            nama: u.nama,
            alamat: u.alamat,
            nomor_meter: u.nomor_meter,
            golongan_tarif: u.golongan_tarif,
            status: u.status,
            desa_id: u.desa_id,
            dusun: u.dusun,
            no_hp: u.no_hp,
            rt: u.rt,
            rw: u.rw,
        }
    }
}

/// Validasi bentuk isian pelanggan. Nama wajib, golongan wajib dari daftar, SR harus positif.
pub fn validasi_pelanggan(m: &PelangganMasukan) -> Result<PelangganIsian, String> {
    if m.sr_feature_id <= 0 {
        return Err("titik SR wajib dipilih".into());
    }
    let umum = validasi_umum(
        &m.nama,
        &m.alamat,
        &m.nomor_meter,
        &m.golongan_tarif,
        &m.status,
        m.desa_id,
        &m.dusun,
        &m.no_hp,
        &m.rt,
        &m.rw,
    )?;
    Ok(PelangganBaruIsian::from(umum).ke_isian(m.sr_feature_id))
}

/// Validasi isian pelanggan baru yang titik SR-nya dibuat dalam transaksi yang sama.
pub fn validasi_pelanggan_baru(m: &PelangganBaruMasukan) -> Result<PelangganBaruIsian, String> {
    let umum = validasi_umum(
        &m.nama,
        &m.alamat,
        &m.nomor_meter,
        &m.golongan_tarif,
        &m.status,
        m.desa_id,
        &m.dusun,
        &m.no_hp,
        &m.rt,
        &m.rw,
    )?;
    Ok(PelangganBaruIsian::from(umum))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn masukan() -> PelangganMasukan {
        PelangganMasukan {
            nama: "  Siti Aminah ".into(),
            alamat: Some(" Jl. Melati 3 ".into()),
            nomor_meter: Some("MTR-0042/A".into()),
            golongan_tarif: "rumah_tangga".into(),
            status: None,
            sr_feature_id: 17,
            desa_id: None,
            dusun: None,
            no_hp: None,
            rt: None,
            rw: None,
        }
    }

    #[test]
    fn isian_normal_lolos_dan_dirapikan() {
        let p = validasi_pelanggan(&masukan()).unwrap();
        assert_eq!(p.nama, "Siti Aminah");
        assert_eq!(p.alamat.as_deref(), Some("Jl. Melati 3"));
        assert_eq!(p.golongan_tarif, GolonganTarif::RumahTangga);
        assert_eq!(p.status, StatusPelanggan::Aktif);
    }

    #[test]
    fn desa_dan_dusun_opsional_dan_dirapikan() {
        let mut m = masukan();
        m.desa_id = Some(12);
        m.dusun = Some("  Krajan ".into());
        let p = validasi_pelanggan(&m).unwrap();
        assert_eq!(p.desa_id, Some(12));
        assert_eq!(p.dusun.as_deref(), Some("Krajan"));
        m.desa_id = Some(0);
        assert!(validasi_pelanggan(&m).is_err());
        m.desa_id = None;
        m.dusun = Some("   ".into());
        assert_eq!(validasi_pelanggan(&m).unwrap().dusun, None);
    }

    #[test]
    fn nomor_meter_dan_alamat_boleh_kosong() {
        let mut m = masukan();
        m.nomor_meter = Some("   ".into());
        m.alamat = None;
        let p = validasi_pelanggan(&m).unwrap();
        assert_eq!(p.nomor_meter, None);
        assert_eq!(p.alamat, None);
    }

    #[test]
    fn nama_wajib_dan_batasnya() {
        let mut m = masukan();
        m.nama = " A ".into();
        assert!(validasi_pelanggan(&m).is_err());
        m.nama = "a".repeat(MAKS_NAMA_PELANGGAN + 1);
        assert!(validasi_pelanggan(&m).is_err());
        m.nama = "Budi\u{0000}".into();
        assert!(validasi_pelanggan(&m).is_err());
    }

    #[test]
    fn golongan_harus_dari_daftar() {
        let mut m = masukan();
        m.golongan_tarif = "Rumah Tangga".into();
        assert!(validasi_pelanggan(&m).is_err());
        for g in GolonganTarif::ALL {
            m.golongan_tarif = g.as_str().into();
            assert!(validasi_pelanggan(&m).is_ok(), "{g:?}");
        }
    }

    #[test]
    fn status_default_aktif_dan_hanya_dua_nilai() {
        let mut m = masukan();
        m.status = Some("putus".into());
        assert_eq!(validasi_pelanggan(&m).unwrap().status, StatusPelanggan::Putus);
        m.status = Some("nonaktif".into());
        assert!(validasi_pelanggan(&m).is_err());
    }

    #[test]
    fn nomor_meter_hanya_karakter_aman() {
        let mut m = masukan();
        m.nomor_meter = Some("12 34".into());
        assert!(validasi_pelanggan(&m).is_err());
        m.nomor_meter = Some("'; DROP".into());
        assert!(validasi_pelanggan(&m).is_err());
        m.nomor_meter = Some("x".repeat(MAKS_NOMOR_METER + 1));
        assert!(validasi_pelanggan(&m).is_err());
    }

    #[test]
    fn sr_wajib_positif() {
        let mut m = masukan();
        m.sr_feature_id = 0;
        assert!(validasi_pelanggan(&m).is_err());
    }

    #[test]
    fn no_hp_indonesia_wajar_dan_bentuk_lain_ditolak() {
        let mut m = masukan();
        for ok in [
            "081234567890",
            "+6281234567890",
            "0812-3456-7890",
            "0812 3456 789",
            "0263 123456",
            "6281234567890",
        ] {
            m.no_hp = Some(ok.into());
            assert_eq!(validasi_pelanggan(&m).unwrap().no_hp.as_deref(), Some(ok), "{ok}");
        }
        for salah in [
            "81234567890",        // tanpa awalan 0/62
            "+1 415 555 0132",    // bukan Indonesia
            "0812",               // terlalu pendek
            "081234567890123456", // terlalu panjang
            "08abc4567890",       // huruf
            "0812--34567890",     // pemisah ganda
            "-081234567890",      // diawali pemisah
            "081234567890-",      // diakhiri pemisah
            "++6281234567890",
        ] {
            m.no_hp = Some(salah.into());
            assert!(validasi_pelanggan(&m).is_err(), "{salah}");
        }
        m.no_hp = Some("   ".into());
        assert_eq!(validasi_pelanggan(&m).unwrap().no_hp, None);
    }

    #[test]
    fn rt_rw_teks_pendek_alfanumerik() {
        let mut m = masukan();
        m.rt = Some(" 001 ".into());
        m.rw = Some("02A".into());
        let p = validasi_pelanggan(&m).unwrap();
        assert_eq!(p.rt.as_deref(), Some("001"));
        assert_eq!(p.rw.as_deref(), Some("02A"));
        for salah in ["RT 001", "001/002", "1234567", "01-A"] {
            m.rt = Some(salah.into());
            assert!(validasi_pelanggan(&m).is_err(), "{salah}");
        }
        m.rt = Some("".into());
        m.rw = None;
        let p = validasi_pelanggan(&m).unwrap();
        assert_eq!((p.rt, p.rw), (None, None));
    }

    #[test]
    fn pelanggan_baru_tanpa_sr_memakai_aturan_yang_sama() {
        let baru = PelangganBaruMasukan {
            nama: "Budi Santoso".into(),
            alamat: None,
            nomor_meter: None,
            golongan_tarif: "niaga".into(),
            status: None,
            desa_id: None,
            dusun: Some("Krajan".into()),
            no_hp: Some("085712345678".into()),
            rt: Some("003".into()),
            rw: Some("001".into()),
        };
        let isian = validasi_pelanggan_baru(&baru).unwrap();
        assert_eq!(isian.no_hp.as_deref(), Some("085712345678"));
        let lengkap = isian.ke_isian(42);
        assert_eq!(lengkap.sr_feature_id, 42);
        assert_eq!(lengkap.rt.as_deref(), Some("003"));
        let mut salah = baru;
        salah.no_hp = Some("12345".into());
        assert!(validasi_pelanggan_baru(&salah).is_err());
    }

    #[test]
    fn golongan_dan_status_roundtrip_teks() {
        for g in GolonganTarif::ALL {
            assert_eq!(GolonganTarif::parse(g.as_str()).unwrap(), g);
        }
        assert_eq!(StatusPelanggan::parse("aktif").unwrap().as_str(), "aktif");
    }
}
