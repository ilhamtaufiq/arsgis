//! Aturan keuangan KPSPAM per unit SPAM: tarif dua blok, baca meter, tagihan,
//! denda, alokasi pembayaran, kas, dan laporan.
//!
//! Keputusan desain (juga ditulis di README dan badan PR tahap 4):
//! - Uang selalu integer rupiah (`i64`); pemakaian dan stand meter integer m3.
//!   Stand desimal ditolak di batas API/CSV, tidak dibulatkan diam-diam.
//! - Tagihan = abonemen + blok 1 (m3 pertama sampai batas blok) + blok 2
//!   (kelebihannya). Pemakaian ditagih paling sedikit `pemakaian_minimum_m3`.
//! - Pelanggan tanpa nomor meter tidak punya bacaan; tagihannya abonemen +
//!   pemakaian minimum x tarif blok 1 (minimum 0 berarti abonemen saja).
//! - Tarif berversi menurut `berlaku_mulai` (periode). Versi baru tidak
//!   mengubah tarif lama dan tidak mengubah tagihan yang sudah terbit karena
//!   rincian tagihan adalah snapshot.
//! - Denda dikenai sekali, sebagai baris komponen tercatat pada tagihan,
//!   ketika tanggal berjalan melewati jatuh tempo dan tagihan belum lunas.
//!   Penilaian dilakukan malas (lazy) saat data keuangan unit diakses atau
//!   pembayaran dicatat; total tidak pernah berubah tanpa `denda_rp` dan
//!   `denda_dikenai_pada` tercatat. Jatuh tempo adalah tanggal yang diatur
//!   pada bulan sesudah periode tagihan.
//! - Stand akhir lebih kecil dari stand awal ditolak. Koreksi bacaan yang
//!   sudah tercatat wajib beralasan dan tercatat pelaku/waktunya di store.
//! - Anomali bacaan: pemakaian 0, pemakaian di atas 50 m3, atau lonjakan
//!   lebih dari 3 kali pemakaian tercatat sebelumnya (bila sebelumnya > 0).
//!   Anomali ditandai, bukan ditolak; petugas memeriksa lalu mengoreksi bila
//!   salah catat.
//! - Pembayaran dialokasikan ke tagihan belum lunas tertua lebih dulu;
//!   sebagian boleh. Kelebihan menjadi saldo kredit pelanggan yang otomatis
//!   dipakai tagihan berikutnya (atau tagihan pengganti setelah pembatalan).
//! - Kolektibilitas periode = alokasi aktif ke tagihan periode itu dibagi
//!   total tagihan aktif yang diterbitkan periode itu, dalam persen satu
//!   desimal yang dihitung integer (persepuluh persen).

use serde::{Deserialize, Serialize};

use crate::GolonganTarif;

/// Periode tagihan `YYYY-MM`. Dibandingkan sebagai teks karena bentuknya
/// selalu lebar tetap; parse memvalidasi bentuknya.
pub fn validasi_periode(periode: &str) -> Result<String, String> {
    let p = periode.trim();
    let err = || format!("periode harus berbentuk YYYY-MM, misalnya 2026-12: {periode}");
    let (tahun, bulan) = p.split_once('-').ok_or_else(err)?;
    if tahun.len() != 4 || bulan.len() != 2 {
        return Err(err());
    }
    let tahun_n: i64 = tahun.parse().map_err(|_| err())?;
    let bulan_n: i64 = bulan.parse().map_err(|_| err())?;
    if !(2000..=2100).contains(&tahun_n) || !(1..=12).contains(&bulan_n) {
        return Err(err());
    }
    Ok(format!("{tahun_n:04}-{bulan_n:02}"))
}

/// Periode digeser `delta` bulan (negatif untuk mundur). Masukan harus sudah
/// lolos [`validasi_periode`].
pub fn geser_periode(periode: &str, delta: i64) -> String {
    let tahun: i64 = periode[0..4].parse().unwrap_or(2000);
    let bulan: i64 = periode[5..7].parse().unwrap_or(1);
    let total = tahun * 12 + (bulan - 1) + delta;
    format!(
        "{:04}-{:02}",
        total.div_euclid(12),
        total.rem_euclid(12) + 1
    )
}

/// Selisih bulan `a - b` untuk dua periode valid.
pub fn selisih_bulan(a: &str, b: &str) -> i64 {
    let ke = |p: &str| -> i64 {
        let tahun: i64 = p[0..4].parse().unwrap_or(0);
        let bulan: i64 = p[5..7].parse().unwrap_or(0);
        tahun * 12 + bulan
    };
    ke(a) - ke(b)
}

/// Tanggal jatuh tempo tagihan satu periode: hari yang diatur tarif pada
/// bulan sesudah periode. Hari dibatasi 1-28 supaya selalu ada di semua bulan.
pub fn tanggal_jatuh_tempo(periode: &str, hari: i64) -> String {
    format!("{}-{:02}", geser_periode(periode, 1), hari.clamp(1, 28))
}

/// Jenis denda keterlambatan.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum JenisDenda {
    None,
    Tetap,
    Persen,
}

impl JenisDenda {
    pub fn as_str(self) -> &'static str {
        match self {
            JenisDenda::None => "none",
            JenisDenda::Tetap => "tetap",
            JenisDenda::Persen => "persen",
        }
    }
    pub fn parse(s: &str) -> Result<Self, String> {
        match s.trim() {
            "none" => Ok(JenisDenda::None),
            "tetap" => Ok(JenisDenda::Tetap),
            "persen" => Ok(JenisDenda::Persen),
            other => Err(format!(
                "jenis denda tidak dikenal: {other} (none, tetap, atau persen)"
            )),
        }
    }
}

/// Satu versi tarif satu golongan di satu unit. Semua uang integer rupiah,
/// semua volume integer m3.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Tarif {
    pub golongan_tarif: String,
    pub berlaku_mulai: String,
    pub abonemen_rp: i64,
    pub batas_blok1_m3: i64,
    pub tarif_blok1_rp_per_m3: i64,
    pub tarif_blok2_rp_per_m3: i64,
    pub pemakaian_minimum_m3: i64,
    pub denda_jenis: String,
    /// Rupiah untuk `tetap`, persen (0-100) untuk `persen`, 0 untuk `none`.
    pub denda_nilai: i64,
    pub tanggal_jatuh_tempo: i64,
}

/// Batas wajar isian tarif; penjaga terakhirnya CHECK di migrasi 0032.
pub const MAKS_RP_TARIF: i64 = 100_000_000;
pub const MAKS_M3_TARIF: i64 = 1_000;

pub fn validasi_tarif(t: &Tarif) -> Result<Tarif, String> {
    let golongan = GolonganTarif::parse(t.golongan_tarif.trim())?;
    let berlaku_mulai = validasi_periode(&t.berlaku_mulai)?;
    let denda = JenisDenda::parse(&t.denda_jenis)?;
    for (nama, nilai, maks) in [
        ("abonemen_rp", t.abonemen_rp, MAKS_RP_TARIF),
        (
            "tarif_blok1_rp_per_m3",
            t.tarif_blok1_rp_per_m3,
            MAKS_RP_TARIF,
        ),
        (
            "tarif_blok2_rp_per_m3",
            t.tarif_blok2_rp_per_m3,
            MAKS_RP_TARIF,
        ),
        ("batas_blok1_m3", t.batas_blok1_m3, MAKS_M3_TARIF),
        (
            "pemakaian_minimum_m3",
            t.pemakaian_minimum_m3,
            MAKS_M3_TARIF,
        ),
    ] {
        if !(0..=maks).contains(&nilai) {
            return Err(format!("{nama} harus antara 0 dan {maks}"));
        }
    }
    match denda {
        JenisDenda::None if t.denda_nilai != 0 => {
            return Err("denda_nilai harus 0 bila denda_jenis none".into());
        }
        JenisDenda::Tetap if !(0..=MAKS_RP_TARIF).contains(&t.denda_nilai) => {
            return Err(format!(
                "denda tetap harus antara 0 dan {MAKS_RP_TARIF} rupiah"
            ));
        }
        JenisDenda::Persen if !(0..=100).contains(&t.denda_nilai) => {
            return Err("denda persen harus antara 0 dan 100".into());
        }
        _ => {}
    }
    if !(1..=28).contains(&t.tanggal_jatuh_tempo) {
        return Err("tanggal_jatuh_tempo harus hari 1 sampai 28".into());
    }
    Ok(Tarif {
        golongan_tarif: golongan.as_str().to_string(),
        berlaku_mulai,
        denda_jenis: denda.as_str().to_string(),
        ..t.clone()
    })
}

/// Rincian tagihan hasil hitung, siap disimpan sebagai snapshot.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct RincianTagihan {
    /// Pemakaian tercatat dari bacaan; 0 untuk pelanggan tanpa meter.
    pub pemakaian_m3: i64,
    /// Pemakaian yang ditagih sesudah aturan minimum.
    pub pemakaian_ditagih_m3: i64,
    pub abonemen_rp: i64,
    pub blok1_m3: i64,
    pub blok1_rp: i64,
    pub blok2_m3: i64,
    pub blok2_rp: i64,
    /// Total pokok tanpa denda.
    pub total_pokok_rp: i64,
}

/// Hitung rincian dari tarif dan pemakaian. `pemakaian` None berarti
/// pelanggan tanpa meter: ditagih pemakaian minimum saja.
pub fn hitung_tagihan(tarif: &Tarif, pemakaian: Option<i64>) -> RincianTagihan {
    let tercatat = pemakaian.unwrap_or(0).max(0);
    let ditagih = tercatat.max(tarif.pemakaian_minimum_m3.max(0));
    let blok1_m3 = ditagih.min(tarif.batas_blok1_m3.max(0));
    let blok2_m3 = ditagih - blok1_m3;
    let blok1_rp = blok1_m3.saturating_mul(tarif.tarif_blok1_rp_per_m3);
    let blok2_rp = blok2_m3.saturating_mul(tarif.tarif_blok2_rp_per_m3);
    RincianTagihan {
        pemakaian_m3: tercatat,
        pemakaian_ditagih_m3: ditagih,
        abonemen_rp: tarif.abonemen_rp,
        blok1_m3,
        blok1_rp,
        blok2_m3,
        blok2_rp,
        total_pokok_rp: tarif
            .abonemen_rp
            .saturating_add(blok1_rp)
            .saturating_add(blok2_rp),
    }
}

/// Denda satu tagihan dari snapshot jenis/nilai dan total pokoknya.
/// Persen dibulatkan ke bawah ke rupiah penuh (integer).
pub fn hitung_denda(jenis: &str, nilai: i64, total_pokok_rp: i64) -> i64 {
    match JenisDenda::parse(jenis).unwrap_or(JenisDenda::None) {
        JenisDenda::None => 0,
        JenisDenda::Tetap => nilai.max(0),
        JenisDenda::Persen => total_pokok_rp.max(0).saturating_mul(nilai.clamp(0, 100)) / 100,
    }
}

/// Ambang anomali mutlak pemakaian satu periode.
pub const AMBANG_ANOMALI_M3: i64 = 50;

/// Alasan anomali bacaan; kosong berarti wajar. `sebelumnya` adalah
/// pemakaian tercatat terakhir pelanggan yang sama sebelum periode ini.
pub fn alasan_anomali(pemakaian_m3: i64, sebelumnya: Option<i64>) -> Vec<String> {
    let mut alasan = Vec::new();
    if pemakaian_m3 == 0 {
        alasan.push("pemakaian 0 m3".to_string());
    }
    if pemakaian_m3 > AMBANG_ANOMALI_M3 {
        alasan.push(format!("pemakaian di atas {AMBANG_ANOMALI_M3} m3"));
    }
    if let Some(prev) = sebelumnya {
        if prev > 0 && pemakaian_m3 > prev.saturating_mul(3) {
            alasan.push(format!(
                "lonjakan lebih dari 3 kali pemakaian sebelumnya ({prev} m3)"
            ));
        }
    }
    alasan
}

/// Validasi stand meter integer. Stand desimal ditolak, bukan dibulatkan.
pub fn validasi_stand(nama: &str, nilai: i64) -> Result<i64, String> {
    if !(0..=10_000_000).contains(&nilai) {
        return Err(format!("{nama} harus bilangan bulat antara 0 dan 10000000"));
    }
    Ok(nilai)
}

/// Satu alokasi pembayaran ke satu tagihan.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Alokasi {
    pub tagihan_id: i64,
    pub jumlah_rp: i64,
}

/// Alokasikan pembayaran ke tagihan tertua lebih dulu. `tagihan` adalah
/// pasangan (id, sisa_rp) yang sudah terurut tertua dan sisanya > 0.
/// Mengembalikan alokasi dan sisa kredit (kelebihan bayar).
pub fn alokasi_pembayaran(jumlah_rp: i64, tagihan: &[(i64, i64)]) -> (Vec<Alokasi>, i64) {
    let mut sisa = jumlah_rp.max(0);
    let mut hasil = Vec::new();
    for (id, sisa_tagihan) in tagihan {
        if sisa == 0 {
            break;
        }
        let ambil = sisa.min((*sisa_tagihan).max(0));
        if ambil > 0 {
            hasil.push(Alokasi {
                tagihan_id: *id,
                jumlah_rp: ambil,
            });
            sisa -= ambil;
        }
    }
    (hasil, sisa)
}

/// Status tagihan dari total dan terbayar. `batal` ditangani pemanggil.
pub fn status_tagihan(total_rp: i64, terbayar_rp: i64) -> &'static str {
    if terbayar_rp >= total_rp {
        "lunas"
    } else if terbayar_rp > 0 {
        "sebagian"
    } else {
        "belum_bayar"
    }
}

/// Kolektibilitas dalam persepuluh persen (mis. 875 berarti 87,5%).
/// None bila belum ada tagihan diterbitkan pada periode itu.
pub fn kolektibilitas_persen_x10(terbayar_rp: i64, diterbitkan_rp: i64) -> Option<i64> {
    if diterbitkan_rp <= 0 {
        return None;
    }
    Some(terbayar_rp.max(0).saturating_mul(1000) / diterbitkan_rp)
}

/// Metode pembayaran yang diterima. QRIS dicatat manual (bukan gerbang
/// pembayaran); petugas memastikan dana masuk sebelum mencatat.
pub const METODE_PEMBAYARAN: [&str; 3] = ["tunai", "transfer", "qris_manual"];

pub fn validasi_metode(metode: &str) -> Result<String, String> {
    let m = metode.trim();
    if METODE_PEMBAYARAN.contains(&m) {
        Ok(m.to_string())
    } else {
        Err(format!(
            "metode harus salah satu dari {}",
            METODE_PEMBAYARAN.join(", ")
        ))
    }
}

/// Kategori kas. `iuran` hanya untuk baris otomatis dari pembayaran;
/// pemasukan/pengeluaran manual memakai kategori lain.
pub const KATEGORI_KAS_MANUAL: [&str; 6] = [
    "listrik_pompa",
    "honor_gaji",
    "perbaikan_suku_cadang",
    "bahan_kimia",
    "administrasi",
    "lain_lain",
];

pub fn validasi_kategori_kas_manual(kategori: &str) -> Result<String, String> {
    let k = kategori.trim();
    if k == "iuran" {
        return Err("kategori iuran hanya dibuat otomatis dari pembayaran".into());
    }
    if KATEGORI_KAS_MANUAL.contains(&k) {
        Ok(k.to_string())
    } else {
        Err(format!(
            "kategori kas harus salah satu dari {}",
            KATEGORI_KAS_MANUAL.join(", ")
        ))
    }
}

/// Nomor kwitansi berurutan per unit per tahun; nomor void tidak dipakai ulang
/// karena urutan diambil dari hitungan terbesar yang pernah terbit.
pub fn nomor_kwitansi(network_id: i64, tahun: i64, urut: i64) -> String {
    format!("KWT-{network_id}-{tahun}-{urut:04}")
}

/// Tanggal `YYYY-MM-DD` yang valid secara bentuk dan kalender sederhana.
pub fn validasi_tanggal(tanggal: &str) -> Result<String, String> {
    let t = tanggal.trim();
    let err = || format!("tanggal harus berbentuk YYYY-MM-DD: {tanggal}");
    let mut bagian = t.split('-');
    let (Some(tahun), Some(bulan), Some(hari), None) =
        (bagian.next(), bagian.next(), bagian.next(), bagian.next())
    else {
        return Err(err());
    };
    if tahun.len() != 4 || bulan.len() != 2 || hari.len() != 2 {
        return Err(err());
    }
    let tahun_n: i64 = tahun.parse().map_err(|_| err())?;
    let bulan_n: i64 = bulan.parse().map_err(|_| err())?;
    let hari_n: i64 = hari.parse().map_err(|_| err())?;
    let kabisat = (tahun_n % 4 == 0 && tahun_n % 100 != 0) || tahun_n % 400 == 0;
    let maks_hari = match bulan_n {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if kabisat => 29,
        2 => 28,
        _ => return Err(err()),
    };
    if !(2000..=2100).contains(&tahun_n) || hari_n < 1 || hari_n > maks_hari {
        return Err(err());
    }
    Ok(format!("{tahun_n:04}-{bulan_n:02}-{hari_n:02}"))
}

// --- CSV keuangan (titik-koma + BOM, konsisten dengan CSV pelanggan) ---

/// Satu sel CSV: kutip bila perlu, awalan apostrof untuk sel mirip rumus.
fn sel_csv(nilai: &str) -> String {
    let teks = if nilai.starts_with(['=', '+', '-', '@']) {
        format!("'{nilai}")
    } else {
        nilai.to_string()
    };
    if teks.contains([';', '"', '\n', '\r']) || teks.trim() != teks {
        format!("\"{}\"", teks.replace('"', "\"\""))
    } else {
        teks
    }
}

/// Susun CSV dari header dan baris sel: BOM UTF-8, titik-koma, CRLF.
pub fn buat_csv(header: &[&str], baris: &[Vec<String>]) -> String {
    let mut out = String::from("\u{feff}");
    out.push_str(&header.join(";"));
    out.push_str("\r\n");
    for b in baris {
        out.push_str(&b.iter().map(|v| sel_csv(v)).collect::<Vec<_>>().join(";"));
        out.push_str("\r\n");
    }
    out
}

/// Pecah CSV sederhana (koma atau titik-koma terdeteksi dari header, kutip
/// standar). Mengembalikan header ternormalisasi dan baris (nomor, sel).
#[allow(unused_assignments)]
pub fn parse_csv(
    teks: &str,
) -> Result<(Vec<String>, Vec<(usize, Result<Vec<String>, String>)>), String> {
    let teks = teks.strip_prefix('\u{feff}').unwrap_or(teks);
    if teks.trim().is_empty() {
        return Err("berkas CSV kosong".into());
    }
    let pertama = teks.lines().next().unwrap_or("");
    let delimiter = if pertama.matches(';').count() >= pertama.matches(',').count() {
        ';'
    } else {
        ','
    };
    let mut record: Vec<(usize, Result<Vec<String>, String>)> = Vec::new();
    let mut sel: Vec<String> = Vec::new();
    let mut isi = String::new();
    let mut dalam_kutip = false;
    let mut baris = 1usize;
    let mut baris_awal = 1usize;
    let mut ada_isi = false;
    let mut chars = teks.chars().peekable();
    macro_rules! tutup {
        () => {{
            sel.push(std::mem::take(&mut isi));
            let r = std::mem::take(&mut sel);
            if !(r.len() == 1 && r[0].trim().is_empty()) {
                record.push((baris_awal, Ok(r)));
            }
            ada_isi = false;
        }};
    }
    while let Some(c) = chars.next() {
        if dalam_kutip {
            match c {
                '"' if chars.peek() == Some(&'"') => {
                    chars.next();
                    isi.push('"');
                }
                '"' => dalam_kutip = false,
                '\n' => {
                    baris += 1;
                    isi.push('\n');
                }
                _ => isi.push(c),
            }
            continue;
        }
        match c {
            '"' if isi.is_empty() => {
                dalam_kutip = true;
                ada_isi = true;
            }
            c if c == delimiter => {
                sel.push(std::mem::take(&mut isi));
                ada_isi = true;
            }
            '\r' => {
                if chars.peek() != Some(&'\n') {
                    tutup!();
                    baris += 1;
                    baris_awal = baris;
                }
            }
            '\n' => {
                tutup!();
                baris += 1;
                baris_awal = baris;
            }
            _ => {
                isi.push(c);
                ada_isi = true;
            }
        }
    }
    if dalam_kutip {
        record.push((
            baris_awal,
            Err("kutip tidak tertutup sampai akhir berkas".into()),
        ));
    } else if ada_isi || !sel.is_empty() || !isi.is_empty() {
        tutup!();
    }
    let mut iter = record.into_iter();
    let (_, header_hasil) = iter.next().ok_or("berkas CSV kosong")?;
    let header: Vec<String> = header_hasil?
        .iter()
        .map(|h| h.trim().to_lowercase().replace(' ', "_"))
        .collect();
    let baris: Vec<(usize, Result<Vec<String>, String>)> = iter
        .map(|(nomor, sel)| {
            let sel = sel.and_then(|s| {
                if s.len() == header.len() {
                    Ok(s)
                } else {
                    Err(format!(
                        "jumlah kolom {} tidak sama dengan header ({})",
                        s.len(),
                        header.len()
                    ))
                }
            });
            (nomor, sel)
        })
        .collect();
    if baris.len() > 1000 {
        return Err("berkas berisi lebih dari 1000 baris data".into());
    }
    Ok((header, baris))
}

/// Satu baris impor bacaan hasil parse bentuk. Pencocokan pelanggan dan
/// pemeriksaan stand awal dilakukan di store.
#[derive(Debug, Clone, PartialEq)]
pub struct BarisBacaanCsv {
    pub nomor_baris: usize,
    pub nomor_meter: Option<String>,
    pub nama: Option<String>,
    pub stand_akhir: Option<i64>,
    pub catatan: Option<String>,
    pub alasan: Vec<String>,
}

/// Kolom CSV bacaan untuk ekspor; impor menerima kolom yang sama (kolom
/// selain nomor_meter/nama/stand_akhir/catatan diabaikan saat impor).
pub const KOLOM_CSV_BACAAN: [&str; 7] = [
    "nomor_meter",
    "nama",
    "stand_awal",
    "stand_akhir",
    "pemakaian_m3",
    "status",
    "catatan",
];

pub fn parse_csv_bacaan(teks: &str) -> Result<Vec<BarisBacaanCsv>, String> {
    let (header, baris) = parse_csv(teks)?;
    for h in &header {
        if !KOLOM_CSV_BACAAN.contains(&h.as_str()) {
            return Err(format!(
                "kolom header tidak dikenal: \"{h}\". Kolom yang diterima: {}",
                KOLOM_CSV_BACAAN.join(", ")
            ));
        }
    }
    if !header.iter().any(|h| h == "stand_akhir") {
        return Err("kolom wajib \"stand_akhir\" tidak ada di header".into());
    }
    if !header.iter().any(|h| h == "nomor_meter") && !header.iter().any(|h| h == "nama") {
        return Err("header wajib memuat nomor_meter atau nama".into());
    }
    let ambil = |sel: &[String], kolom: &str| -> String {
        header
            .iter()
            .position(|h| h == kolom)
            .map(|i| sel[i].trim().to_string())
            .unwrap_or_default()
    };
    let opsional = |s: String| -> Option<String> {
        let t = s.strip_prefix('\'').unwrap_or(&s).trim().to_string();
        if t.is_empty() {
            None
        } else {
            Some(t)
        }
    };
    let mut hasil = Vec::new();
    for (nomor_baris, sel) in baris {
        let sel = match sel {
            Ok(s) => s,
            Err(alasan) => {
                hasil.push(BarisBacaanCsv {
                    nomor_baris,
                    nomor_meter: None,
                    nama: None,
                    stand_akhir: None,
                    catatan: None,
                    alasan: vec![alasan],
                });
                continue;
            }
        };
        let mut alasan = Vec::new();
        let nomor_meter = opsional(ambil(&sel, "nomor_meter"));
        let nama = opsional(ambil(&sel, "nama"));
        if nomor_meter.is_none() && nama.is_none() {
            alasan.push("nomor_meter atau nama wajib diisi".into());
        }
        let stand_raw = ambil(&sel, "stand_akhir");
        let stand_akhir = if stand_raw.is_empty() {
            alasan.push("stand_akhir wajib diisi".into());
            None
        } else {
            match stand_raw.parse::<i64>() {
                Ok(v) => match validasi_stand("stand_akhir", v) {
                    Ok(v) => Some(v),
                    Err(e) => {
                        alasan.push(e);
                        None
                    }
                },
                Err(_) => {
                    alasan.push(format!(
                        "stand_akhir harus bilangan bulat m3 (desimal ditolak): {stand_raw}"
                    ));
                    None
                }
            }
        };
        hasil.push(BarisBacaanCsv {
            nomor_baris,
            nomor_meter,
            nama,
            stand_akhir,
            catatan: opsional(ambil(&sel, "catatan")),
            alasan,
        });
    }
    Ok(hasil)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tarif() -> Tarif {
        Tarif {
            golongan_tarif: "rumah_tangga".into(),
            berlaku_mulai: "2026-12".into(),
            abonemen_rp: 5_000,
            batas_blok1_m3: 10,
            tarif_blok1_rp_per_m3: 1_000,
            tarif_blok2_rp_per_m3: 2_000,
            pemakaian_minimum_m3: 5,
            denda_jenis: "persen".into(),
            denda_nilai: 10,
            tanggal_jatuh_tempo: 20,
        }
    }

    #[test]
    fn periode_valid_dan_geser() {
        assert_eq!(validasi_periode("2026-12").unwrap(), "2026-12");
        assert!(validasi_periode("2026-13").is_err());
        assert!(validasi_periode("2026-1").is_err());
        assert!(validasi_periode("Desember 2026").is_err());
        assert_eq!(geser_periode("2026-12", 1), "2027-01");
        assert_eq!(geser_periode("2026-01", -1), "2025-12");
        assert_eq!(geser_periode("2026-12", -5), "2026-07");
        assert_eq!(selisih_bulan("2027-02", "2026-11"), 3);
        assert_eq!(tanggal_jatuh_tempo("2026-12", 20), "2027-01-20");
    }

    #[test]
    fn hitung_dua_blok_abonemen_dan_minimum() {
        let t = tarif();
        // 15 m3: abonemen 5.000 + 10x1.000 + 5x2.000 = 25.000.
        let r = hitung_tagihan(&t, Some(15));
        assert_eq!(
            (r.blok1_m3, r.blok1_rp, r.blok2_m3, r.blok2_rp),
            (10, 10_000, 5, 10_000)
        );
        assert_eq!(r.total_pokok_rp, 25_000);
        // Di bawah minimum: ditagih 5 m3 blok 1.
        let r = hitung_tagihan(&t, Some(2));
        assert_eq!(
            (r.pemakaian_m3, r.pemakaian_ditagih_m3, r.total_pokok_rp),
            (2, 5, 10_000)
        );
        // Tanpa meter: abonemen + minimum x blok 1.
        let r = hitung_tagihan(&t, None);
        assert_eq!(
            (r.pemakaian_m3, r.pemakaian_ditagih_m3, r.total_pokok_rp),
            (0, 5, 10_000)
        );
        // Tepat di batas blok: tidak ada blok 2.
        let r = hitung_tagihan(&t, Some(10));
        assert_eq!((r.blok2_m3, r.total_pokok_rp), (0, 15_000));
    }

    #[test]
    fn denda_tetap_persen_dan_none() {
        assert_eq!(hitung_denda("tetap", 2_500, 25_000), 2_500);
        assert_eq!(hitung_denda("persen", 10, 25_555), 2_555);
        assert_eq!(hitung_denda("none", 0, 25_000), 0);
        assert_eq!(hitung_denda("aneh", 5, 25_000), 0);
    }

    #[test]
    fn validasi_tarif_menolak_negatif_dan_denda_aneh() {
        assert!(validasi_tarif(&tarif()).is_ok());
        let mut t = tarif();
        t.abonemen_rp = -1;
        assert!(validasi_tarif(&t).is_err());
        let mut t = tarif();
        t.batas_blok1_m3 = 10_000;
        assert!(validasi_tarif(&t).is_err());
        let mut t = tarif();
        t.denda_nilai = 101;
        assert!(validasi_tarif(&t).is_err());
        let mut t = tarif();
        t.denda_jenis = "none".into();
        assert!(validasi_tarif(&t).is_err());
        let mut t = tarif();
        t.tanggal_jatuh_tempo = 31;
        assert!(validasi_tarif(&t).is_err());
        let mut t = tarif();
        t.golongan_tarif = "vip".into();
        assert!(validasi_tarif(&t).is_err());
    }

    #[test]
    fn anomali_nol_besar_dan_lonjakan() {
        assert_eq!(alasan_anomali(0, Some(8)).len(), 1);
        assert!(alasan_anomali(12, Some(10)).is_empty());
        assert_eq!(alasan_anomali(51, None).len(), 1);
        assert_eq!(alasan_anomali(31, Some(10)).len(), 1);
        assert!(alasan_anomali(30, Some(10)).is_empty());
        // Sebelumnya 0 tidak memicu lonjakan.
        assert!(alasan_anomali(9, Some(0)).is_empty());
    }

    #[test]
    fn alokasi_tertua_sebagian_dan_kelebihan() {
        let tagihan = [(1, 25_000), (2, 10_000), (3, 7_000)];
        let (alokasi, kredit) = alokasi_pembayaran(30_000, &tagihan);
        assert_eq!(
            alokasi,
            vec![
                Alokasi {
                    tagihan_id: 1,
                    jumlah_rp: 25_000
                },
                Alokasi {
                    tagihan_id: 2,
                    jumlah_rp: 5_000
                },
            ]
        );
        assert_eq!(kredit, 0);
        let (alokasi, kredit) = alokasi_pembayaran(50_000, &tagihan);
        assert_eq!(alokasi.len(), 3);
        assert_eq!(kredit, 8_000);
        let (alokasi, kredit) = alokasi_pembayaran(10_000, &[]);
        assert!(alokasi.is_empty());
        assert_eq!(kredit, 10_000);
    }

    #[test]
    fn status_dan_kolektibilitas_integer() {
        assert_eq!(status_tagihan(10_000, 0), "belum_bayar");
        assert_eq!(status_tagihan(10_000, 4_000), "sebagian");
        assert_eq!(status_tagihan(10_000, 10_000), "lunas");
        assert_eq!(kolektibilitas_persen_x10(87_500, 100_000), Some(875));
        assert_eq!(kolektibilitas_persen_x10(0, 0), None);
    }

    #[test]
    fn kwitansi_metode_kategori_tanggal() {
        assert_eq!(nomor_kwitansi(3, 2026, 7), "KWT-3-2026-0007");
        assert!(validasi_metode("qris_manual").is_ok());
        assert!(validasi_metode("kartu_kredit").is_err());
        assert!(validasi_kategori_kas_manual("listrik_pompa").is_ok());
        assert!(validasi_kategori_kas_manual("iuran").is_err());
        assert_eq!(validasi_tanggal("2028-02-29").unwrap(), "2028-02-29");
        assert!(validasi_tanggal("2026-02-29").is_err());
        assert!(validasi_tanggal("20-12-2026").is_err());
    }

    #[test]
    fn csv_bacaan_titik_koma_bom_dan_desimal_ditolak() {
        let teks = "\u{feff}nomor_meter;nama;stand_akhir;catatan\r\nM-1;Siti;123;ok\r\nM-2;Budi;12,5;\r\n;Tanpa Meter;;\r\n";
        let baris = parse_csv_bacaan(teks).unwrap();
        assert_eq!(baris.len(), 3);
        assert_eq!(baris[0].stand_akhir, Some(123));
        assert!(baris[0].alasan.is_empty());
        assert!(baris[1].alasan[0].contains("desimal ditolak"));
        assert!(baris[2]
            .alasan
            .iter()
            .any(|a| a.contains("stand_akhir wajib")));
        assert!(parse_csv_bacaan("nama;catatan\nSiti;x").is_err());
    }

    #[test]
    fn buat_csv_bom_titik_koma_dan_rumus() {
        let csv = buat_csv(
            &["nama", "jumlah_rp"],
            &[vec!["=SUM(A1)".into(), "25000".into()]],
        );
        assert!(csv.starts_with('\u{feff}'));
        assert!(csv.contains("'=SUM(A1);25000\r\n"));
    }

    #[test]
    fn snapshot_tagihan_tidak_berubah_oleh_tarif_baru() {
        // Rincian adalah nilai salinan; tarif versi baru menghasilkan
        // rincian baru tanpa menyentuh rincian lama.
        let lama = hitung_tagihan(&tarif(), Some(15));
        let mut baru = tarif();
        baru.berlaku_mulai = "2027-01".into();
        baru.tarif_blok1_rp_per_m3 = 9_999;
        let rincian_baru = hitung_tagihan(&baru, Some(15));
        assert_eq!(lama.total_pokok_rp, 25_000);
        assert_ne!(rincian_baru.total_pokok_rp, lama.total_pokok_rp);
    }
}
