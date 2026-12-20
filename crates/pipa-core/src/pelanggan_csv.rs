//! Format CSV pelanggan untuk impor per unit dan ekspor unit.
//!
//! Satu format dipakai dua arah supaya berkas ekspor bisa diimpor kembali:
//! kolom [`KOLOM_CSV_PELANGGAN`], delimiter titik-koma (aman dibuka Excel
//! Indonesia), BOM UTF-8, dan kutip standar CSV. Impor menerima delimiter
//! koma maupun titik-koma (dideteksi dari baris header), kutip standar
//! termasuk sel berisi delimiter/baris baru, dan BOM UTF-8.
//!
//! Setiap baris impor wajib menunjuk titik SR-nya, karena model pelanggan
//! mewajibkan `sr_feature_id`: isi pasangan `lat`/`lng` untuk membuat titik
//! SR baru, atau `kode_aset_sr` untuk memakai titik SR existing unit itu.
//! Keduanya boleh terisi (bentuk hasil ekspor): kode dipakai bila titiknya
//! ada di unit tujuan, selain itu titik baru dibuat di koordinatnya. Baris
//! tanpa keduanya ditolak di pratinjau dengan alasan jelas; tidak ada
//! pelanggan tanpa titik yang dibuat diam-diam.

use std::collections::HashMap;

use crate::pelanggan::{validasi_pelanggan_baru, PelangganBaruIsian, PelangganBaruMasukan};

/// Kolom CSV pelanggan, urutan sama untuk templat, impor, dan ekspor.
pub const KOLOM_CSV_PELANGGAN: [&str; 12] = [
    "nama",
    "alamat",
    "dusun",
    "rt",
    "rw",
    "no_hp",
    "nomor_meter",
    "golongan_tarif",
    "status",
    "kode_aset_sr",
    "lat",
    "lng",
];

/// Batas baris data per berkas impor, di luar header.
pub const MAKS_BARIS_IMPOR_PELANGGAN: usize = 1000;
/// Batas ukuran berkas impor dalam byte (2 MiB).
pub const MAKS_UKURAN_IMPOR_PELANGGAN: usize = 2 * 1024 * 1024;

/// Satu baris data hasil parse. `sel` Err berarti baris rusak secara bentuk
/// CSV (mis. kutip tidak tertutup atau jumlah kolom tidak sama dengan header);
/// baris seperti itu dilaporkan di pratinjau, tidak membatalkan seluruh berkas.
#[derive(Debug, Clone, PartialEq)]
pub struct BarisCsv {
    /// Nomor baris fisik di berkas, header adalah baris 1.
    pub nomor_baris: usize,
    pub sel: Result<Vec<String>, String>,
}

/// Berkas CSV yang sudah dipecah menjadi header dan baris data.
#[derive(Debug, Clone, PartialEq)]
pub struct BerkasCsv {
    pub delimiter: char,
    pub header: Vec<String>,
    pub baris: Vec<BarisCsv>,
}

/// Deteksi delimiter dari baris header: yang lebih banyak di luar kutip menang.
/// Templat dan ekspor memakai titik-koma; berkas koma tetap diterima.
fn deteksi_delimiter(baris_pertama: &str) -> char {
    let mut dalam_kutip = false;
    let (mut koma, mut titik_koma) = (0usize, 0usize);
    for c in baris_pertama.chars() {
        match c {
            '"' => dalam_kutip = !dalam_kutip,
            ',' if !dalam_kutip => koma += 1,
            ';' if !dalam_kutip => titik_koma += 1,
            _ => {}
        }
    }
    if titik_koma > koma {
        ';'
    } else {
        ','
    }
}

/// Pecah teks CSV menjadi record. Mengembalikan pasangan (baris awal record,
/// hasil sel). Baris kosong dilewati tetapi tetap dihitung nomor barisnya.
fn pecah_record(teks: &str, delimiter: char) -> Vec<(usize, Result<Vec<String>, String>)> {
    let mut hasil = Vec::new();
    let mut sel: Vec<String> = Vec::new();
    let mut isi = String::new();
    let mut dalam_kutip = false;
    let mut awal_sel = true;
    let mut baris = 1usize;
    let mut baris_awal = 1usize;
    let mut ada_isi = false;
    let mut chars = teks.chars().peekable();

    let tutup_record = |sel: &mut Vec<String>,
                        isi: &mut String,
                        hasil: &mut Vec<(usize, Result<Vec<String>, String>)>,
                        baris_awal: usize| {
        sel.push(std::mem::take(isi));
        let record = std::mem::take(sel);
        // Baris yang benar-benar kosong bukan data dan bukan kesalahan.
        if !(record.len() == 1 && record[0].trim().is_empty()) {
            hasil.push((baris_awal, Ok(record)));
        }
    };

    while let Some(c) = chars.next() {
        if dalam_kutip {
            match c {
                '"' => {
                    if chars.peek() == Some(&'"') {
                        chars.next();
                        isi.push('"');
                    } else {
                        dalam_kutip = false;
                    }
                }
                '\n' => {
                    baris += 1;
                    isi.push('\n');
                }
                _ => isi.push(c),
            }
            continue;
        }
        match c {
            '"' if awal_sel => {
                dalam_kutip = true;
                awal_sel = false;
                ada_isi = true;
            }
            c if c == delimiter => {
                sel.push(std::mem::take(&mut isi));
                awal_sel = true;
                ada_isi = true;
            }
            '\r' => {
                // CRLF ditangani saat '\n' berikutnya; CR tunggal juga akhir baris.
                if chars.peek() != Some(&'\n') {
                    tutup_record(&mut sel, &mut isi, &mut hasil, baris_awal);
                    baris += 1;
                    baris_awal = baris;
                    awal_sel = true;
                    ada_isi = false;
                }
            }
            '\n' => {
                tutup_record(&mut sel, &mut isi, &mut hasil, baris_awal);
                baris += 1;
                baris_awal = baris;
                awal_sel = true;
                ada_isi = false;
            }
            _ => {
                isi.push(c);
                awal_sel = false;
                ada_isi = true;
            }
        }
    }
    if dalam_kutip {
        hasil.push((baris_awal, Err("kutip tidak tertutup sampai akhir berkas".into())));
    } else if ada_isi || !sel.is_empty() || !isi.is_empty() {
        tutup_record(&mut sel, &mut isi, &mut hasil, baris_awal);
    }
    hasil
}

/// Parse berkas CSV pelanggan. Kesalahan bentuk keseluruhan berkas (kosong,
/// header tidak dikenal, kolom wajib hilang) adalah Err; kerusakan per baris
/// masuk ke `BarisCsv.sel` supaya bisa dilaporkan satu per satu.
pub fn parse_csv_pelanggan(teks: &str) -> Result<BerkasCsv, String> {
    let teks = teks.strip_prefix('\u{feff}').unwrap_or(teks);
    if teks.trim().is_empty() {
        return Err("berkas CSV kosong".into());
    }
    let baris_pertama = teks.lines().next().unwrap_or("");
    let delimiter = deteksi_delimiter(baris_pertama);
    let mut record = pecah_record(teks, delimiter).into_iter();
    let Some((_, header_hasil)) = record.next() else {
        return Err("berkas CSV kosong".into());
    };
    let header_mentah = header_hasil.map_err(|e| format!("baris header rusak: {e}"))?;
    let header: Vec<String> = header_mentah.iter().map(|h| h.trim().to_lowercase()).collect();
    for h in &header {
        if !KOLOM_CSV_PELANGGAN.contains(&h.as_str()) {
            return Err(format!(
                "kolom header tidak dikenal: \"{h}\". Kolom yang diterima: {}",
                KOLOM_CSV_PELANGGAN.join(", ")
            ));
        }
    }
    let mut terlihat = Vec::new();
    for h in &header {
        if terlihat.contains(h) {
            return Err(format!("kolom header \"{h}\" muncul lebih dari sekali"));
        }
        terlihat.push(h.clone());
    }
    for wajib in ["nama", "golongan_tarif"] {
        if !header.iter().any(|h| h == wajib) {
            return Err(format!("kolom wajib \"{wajib}\" tidak ada di header"));
        }
    }
    let baris: Vec<BarisCsv> = record
        .map(|(nomor_baris, sel)| {
            let sel = sel.and_then(|sel| {
                if sel.len() == header.len() {
                    Ok(sel)
                } else {
                    Err(format!(
                        "jumlah kolom {} tidak sama dengan header ({})",
                        sel.len(),
                        header.len()
                    ))
                }
            });
            BarisCsv { nomor_baris, sel }
        })
        .collect();
    if baris.len() > MAKS_BARIS_IMPOR_PELANGGAN {
        return Err(format!(
            "berkas berisi {} baris data, melebihi batas {MAKS_BARIS_IMPOR_PELANGGAN} baris per impor",
            baris.len()
        ));
    }
    Ok(BerkasCsv {
        delimiter,
        header,
        baris,
    })
}

/// Dari mana titik SR satu baris impor berasal.
#[derive(Debug, Clone, PartialEq)]
pub enum SumberSrImpor {
    /// Buat titik SR baru di koordinat ini, satu transaksi dengan pelanggan.
    Koordinat { lat: f64, lng: f64 },
    /// Pakai titik SR existing unit tujuan dengan kode aset ini.
    KodeAset(String),
    /// Keduanya terisi, seperti hasil ekspor unit lain: kode dipakai bila
    /// titik SR itu ada di unit tujuan, selain itu titik baru dibuat di
    /// koordinatnya. Dengan begitu berkas ekspor bisa diimpor kembali.
    KodeAtauKoordinat { kode: String, lat: f64, lng: f64 },
}

/// Baris impor yang lolos validasi bentuk dan siap diperiksa ke database
/// (duplikat meter existing, kode SR ada di unit, koordinat dalam batas desa).
#[derive(Debug, Clone, PartialEq)]
pub struct BarisImporValid {
    pub nomor_baris: usize,
    pub isian: PelangganBaruIsian,
    pub sumber_sr: SumberSrImpor,
}

/// Hasil validasi satu baris untuk pratinjau. `valid` terisi hanya bila
/// `alasan` kosong.
#[derive(Debug, Clone, PartialEq)]
pub struct HasilBarisImpor {
    pub nomor_baris: usize,
    pub nama: Option<String>,
    pub nomor_meter: Option<String>,
    pub valid: Option<BarisImporValid>,
    pub alasan: Vec<String>,
}

/// Koordinat dari sel CSV. Menerima titik desimal (`-6.8123`) dan koma
/// desimal ala Excel Indonesia (`-6,8123`, lazim pada berkas titik-koma).
fn parse_koordinat(s: &str) -> Option<f64> {
    let t = s.trim();
    if t.is_empty() {
        return None;
    }
    let normal = if t.contains(',') && !t.contains('.') {
        t.replace(',', ".")
    } else {
        t.to_string()
    };
    normal.parse::<f64>().ok().filter(|v| v.is_finite())
}

/// Sel ekspor yang diawali `=`, `+`, `-`, atau `@` diberi awalan apostrof
/// supaya Excel tidak menjalankannya sebagai rumus. Saat impor, apostrof itu
/// dilepas lagi agar ekspor-impor bolak-balik tidak mengubah nilai.
fn lepas_apostrof_rumus(s: &str) -> &str {
    match s.strip_prefix('\'') {
        Some(sisa) if sisa.starts_with(['=', '+', '-', '@']) => sisa,
        _ => s,
    }
}

fn sel_opsional(v: &str) -> Option<String> {
    let t = lepas_apostrof_rumus(v.trim()).trim();
    if t.is_empty() {
        None
    } else {
        Some(t.to_string())
    }
}

/// Validasi bentuk semua baris, termasuk duplikat nomor meter di dalam berkas.
/// Pemeriksaan terhadap database dilakukan pemanggil (pipa-store/API) dan
/// alasannya ditambahkan ke hasil baris yang sama.
pub fn validasi_baris_impor(berkas: &BerkasCsv) -> Vec<HasilBarisImpor> {
    let indeks: HashMap<&str, usize> = berkas.header.iter().enumerate().map(|(i, h)| (h.as_str(), i)).collect();
    let ambil =
        |sel: &[String], kolom: &str| -> String { indeks.get(kolom).map(|&i| sel[i].clone()).unwrap_or_default() };

    let mut hasil: Vec<HasilBarisImpor> = Vec::with_capacity(berkas.baris.len());
    for baris in &berkas.baris {
        let sel = match &baris.sel {
            Ok(sel) => sel,
            Err(alasan) => {
                hasil.push(HasilBarisImpor {
                    nomor_baris: baris.nomor_baris,
                    nama: None,
                    nomor_meter: None,
                    valid: None,
                    alasan: vec![alasan.clone()],
                });
                continue;
            }
        };
        let nama_tampil = sel_opsional(&ambil(sel, "nama"));
        let meter_tampil = sel_opsional(&ambil(sel, "nomor_meter"));
        let mut alasan: Vec<String> = Vec::new();

        // Golongan dan status dinormalisasi supaya "Rumah Tangga" dan
        // "AKTIF" dari Excel tetap diterima; nilai akhirnya tetap dari daftar.
        let golongan_raw = ambil(sel, "golongan_tarif").trim().to_lowercase().replace(' ', "_");
        if golongan_raw.is_empty() {
            alasan.push("golongan_tarif wajib diisi (sosial, rumah_tangga, niaga, industri, atau khusus)".into());
        }
        let status_raw = ambil(sel, "status").trim().to_lowercase();
        let masukan = PelangganBaruMasukan {
            nama: ambil(sel, "nama"),
            alamat: sel_opsional(&ambil(sel, "alamat")),
            nomor_meter: meter_tampil.clone(),
            golongan_tarif: golongan_raw,
            status: if status_raw.is_empty() { None } else { Some(status_raw) },
            // Desa mengikuti unit tujuan impor, bukan kolom CSV.
            desa_id: None,
            dusun: sel_opsional(&ambil(sel, "dusun")),
            no_hp: sel_opsional(&ambil(sel, "no_hp")),
            rt: sel_opsional(&ambil(sel, "rt")),
            rw: sel_opsional(&ambil(sel, "rw")),
        };
        let isian = match validasi_pelanggan_baru(&masukan) {
            Ok(isian) => Some(isian),
            Err(e) => {
                // Pesan golongan kosong sudah ditambahkan di atas.
                if !e.starts_with("golongan tarif tidak dikenal: ") || !masukan.golongan_tarif.is_empty() {
                    alasan.push(e);
                }
                None
            }
        };

        // Sumber titik SR: tepat satu dari pasangan koordinat atau kode aset.
        let kode_sr = sel_opsional(&ambil(sel, "kode_aset_sr"));
        let lat_raw = ambil(sel, "lat");
        let lng_raw = ambil(sel, "lng");
        let ada_lat = !lat_raw.trim().is_empty();
        let ada_lng = !lng_raw.trim().is_empty();
        let mut sumber_sr = None;
        let kode_valid = match &kode_sr {
            Some(kode)
                if kode.chars().count() > 64
                    || !kode
                        .chars()
                        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.')) =>
            {
                alasan.push("kode_aset_sr tidak valid".into());
                None
            }
            other => other.clone(),
        };
        if kode_valid.is_some() && (ada_lat || ada_lng) {
            // Bentuk hasil ekspor: kode dan koordinat sama-sama terisi.
            if ada_lat != ada_lng {
                alasan.push("lat dan lng harus diisi berpasangan".into());
            } else {
                match (parse_koordinat(&lat_raw), parse_koordinat(&lng_raw)) {
                    (Some(lat), Some(lng))
                        if (-90.0..=90.0).contains(&lat)
                            && (-180.0..=180.0).contains(&lng)
                            && !(lat == 0.0 && lng == 0.0) =>
                    {
                        sumber_sr = Some(SumberSrImpor::KodeAtauKoordinat {
                            kode: kode_valid.clone().unwrap(),
                            lat,
                            lng,
                        });
                    }
                    _ => alasan.push("lat/lng harus angka yang valid, misalnya -6.812345 dan 107.123456".into()),
                }
            }
        } else if let Some(kode) = kode_valid {
            sumber_sr = Some(SumberSrImpor::KodeAset(kode));
        } else if ada_lat != ada_lng {
            alasan.push("lat dan lng harus diisi berpasangan".into());
        } else if ada_lat && ada_lng {
            match (parse_koordinat(&lat_raw), parse_koordinat(&lng_raw)) {
                (Some(lat), Some(lng)) => {
                    if !(-90.0..=90.0).contains(&lat) || !(-180.0..=180.0).contains(&lng) {
                        alasan.push("koordinat di luar rentang lat -90..90 dan lng -180..180".into());
                    } else if lat == 0.0 && lng == 0.0 {
                        alasan.push("koordinat 0,0 tidak valid untuk titik SR".into());
                    } else {
                        sumber_sr = Some(SumberSrImpor::Koordinat { lat, lng });
                    }
                }
                _ => alasan.push("lat/lng harus angka, misalnya -6.812345 dan 107.123456".into()),
            }
        } else {
            alasan.push(
                "titik SR wajib ditunjuk: isi lat dan lng untuk titik SR baru, atau kode_aset_sr untuk SR existing"
                    .into(),
            );
        }

        let valid = match (isian, sumber_sr) {
            (Some(isian), Some(sumber_sr)) if alasan.is_empty() => Some(BarisImporValid {
                nomor_baris: baris.nomor_baris,
                isian,
                sumber_sr,
            }),
            _ => None,
        };
        hasil.push(HasilBarisImpor {
            nomor_baris: baris.nomor_baris,
            nama: nama_tampil,
            nomor_meter: meter_tampil,
            valid,
            alasan,
        });
    }

    // Duplikat nomor meter di dalam berkas: semua baris yang berbagi nomor
    // yang sama ditandai, bukan hanya kemunculan kedua, supaya pengelola
    // memutuskan sendiri baris mana yang benar. Meter kosong bukan duplikat.
    let mut per_meter: HashMap<String, Vec<usize>> = HashMap::new();
    for (i, h) in hasil.iter().enumerate() {
        if let Some(meter) = &h.nomor_meter {
            per_meter.entry(meter.clone()).or_default().push(i);
        }
    }
    for (meter, indeks_baris) in per_meter {
        if indeks_baris.len() < 2 {
            continue;
        }
        let nomor: Vec<String> = indeks_baris.iter().map(|&i| hasil[i].nomor_baris.to_string()).collect();
        for &i in &indeks_baris {
            hasil[i].alasan.push(format!(
                "nomor meter {meter} duplikat di dalam berkas (baris {})",
                nomor.join(", ")
            ));
            hasil[i].valid = None;
        }
    }
    hasil
}

/// Satu sel CSV ekspor: kutip bila perlu, dan awalan apostrof untuk nilai
/// yang akan dijalankan Excel sebagai rumus.
fn sel_csv(nilai: &str) -> String {
    // Angka negatif murni (koordinat lat) aman dan harus tetap terbaca angka;
    // awalan lain yang bisa jadi rumus, termasuk +62 pada nomor HP, dilindungi.
    let angka_negatif = nilai.starts_with('-') && nilai.parse::<f64>().is_ok();
    let perlu_apostrof = !angka_negatif && nilai.starts_with(['=', '+', '-', '@']);
    let teks = if perlu_apostrof {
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

/// Susun CSV pelanggan (templat/ekspor): BOM UTF-8, delimiter titik-koma,
/// akhir baris CRLF. `baris` berisi sel per kolom [`KOLOM_CSV_PELANGGAN`].
pub fn buat_csv_pelanggan(baris: &[Vec<String>]) -> String {
    let mut out = String::from("\u{feff}");
    out.push_str(&KOLOM_CSV_PELANGGAN.join(";"));
    out.push_str("\r\n");
    for b in baris {
        let sel: Vec<String> = b.iter().map(|v| sel_csv(v)).collect();
        out.push_str(&sel.join(";"));
        out.push_str("\r\n");
    }
    out
}

/// Templat impor: header plus satu baris contoh. Baris contoh sengaja tanpa
/// koordinat dan kode SR, jadi bila lupa dihapus ia ditolak di pratinjau
/// dengan alasan jelas, bukan ikut terimpor diam-diam.
pub fn templat_csv_pelanggan() -> String {
    buat_csv_pelanggan(&[vec![
        "Contoh Nama (hapus baris ini)".into(),
        "Jl. Contoh No. 1".into(),
        "Krajan".into(),
        "001".into(),
        "002".into(),
        "081234567890".into(),
        "MTR-0001".into(),
        "rumah_tangga".into(),
        "aktif".into(),
        "".into(),
        "".into(),
        "".into(),
    ]])
}

#[cfg(test)]
mod tests {
    use super::*;

    const HEADER: &str = "nama;alamat;dusun;rt;rw;no_hp;nomor_meter;golongan_tarif;status;kode_aset_sr;lat;lng";

    #[test]
    fn parse_titik_koma_bom_dan_kutip() {
        let teks = format!(
            "\u{feff}{HEADER}\r\n\"Siti; Aminah\";\"Jl. Melati \"\"3\"\"\";Krajan;001;002;081234567890;M-1;rumah_tangga;aktif;;-6.8123;107.1234\r\n"
        );
        let berkas = parse_csv_pelanggan(&teks).unwrap();
        assert_eq!(berkas.delimiter, ';');
        assert_eq!(berkas.baris.len(), 1);
        assert_eq!(berkas.baris[0].nomor_baris, 2);
        let hasil = validasi_baris_impor(&berkas);
        assert!(hasil[0].alasan.is_empty(), "{:?}", hasil[0].alasan);
        let valid = hasil[0].valid.as_ref().unwrap();
        assert_eq!(valid.isian.nama, "Siti; Aminah");
        assert_eq!(valid.isian.alamat.as_deref(), Some("Jl. Melati \"3\""));
        assert_eq!(
            valid.sumber_sr,
            SumberSrImpor::Koordinat {
                lat: -6.8123,
                lng: 107.1234
            }
        );
    }

    #[test]
    fn parse_koma_dan_koordinat_koma_desimal_pada_titik_koma() {
        let koma = "nama,golongan_tarif,lat,lng\nBudi,niaga,-6.81,107.12\n";
        let berkas = parse_csv_pelanggan(koma).unwrap();
        assert_eq!(berkas.delimiter, ',');
        assert!(validasi_baris_impor(&berkas)[0].valid.is_some());

        let titik_koma = format!("{HEADER}\nBudi;;;;;;M-2;Rumah Tangga;AKTIF;;-6,8123;107,1234\n");
        let berkas = parse_csv_pelanggan(&titik_koma).unwrap();
        let hasil = validasi_baris_impor(&berkas);
        assert!(hasil[0].alasan.is_empty(), "{:?}", hasil[0].alasan);
        assert_eq!(
            hasil[0].valid.as_ref().unwrap().sumber_sr,
            SumberSrImpor::Koordinat {
                lat: -6.8123,
                lng: 107.1234
            }
        );
    }

    #[test]
    fn header_tidak_dikenal_dan_kolom_wajib_hilang_ditolak() {
        assert!(parse_csv_pelanggan("nama;kolom_aneh\nBudi;x\n")
            .unwrap_err()
            .contains("tidak dikenal"));
        assert!(parse_csv_pelanggan("alamat;lat\nJl;1\n").unwrap_err().contains("nama"));
        assert!(parse_csv_pelanggan("").is_err());
        assert!(parse_csv_pelanggan("\u{feff}").is_err());
        assert!(parse_csv_pelanggan("nama;nama;golongan_tarif\nBudi;Budi;niaga\n")
            .unwrap_err()
            .contains("lebih dari sekali"));
    }

    #[test]
    fn baris_rusak_dilaporkan_tanpa_membatalkan_berkas() {
        let teks = format!(
            "{HEADER}\nBudi;;;;;;M-1;niaga;aktif;;-6.81;107.12\nRusak;hanya-dua\n\"Tidak tertutup;;;;;;M-3;niaga;aktif;;-6.81;107.12"
        );
        let berkas = parse_csv_pelanggan(&teks).unwrap();
        let hasil = validasi_baris_impor(&berkas);
        assert_eq!(hasil.len(), 3);
        assert!(hasil[0].valid.is_some());
        assert_eq!(hasil[1].nomor_baris, 3);
        assert!(hasil[1].alasan[0].contains("jumlah kolom"), "{:?}", hasil[1].alasan);
        assert_eq!(hasil[2].nomor_baris, 4);
        assert!(
            hasil[2].alasan[0].contains("kutip tidak tertutup"),
            "{:?}",
            hasil[2].alasan
        );
    }

    #[test]
    fn sumber_sr_wajib_ditunjuk() {
        let teks = format!(
            "{HEADER}\nTanpa SR;;;;;;M-1;niaga;aktif;;;\nDua Sumber;;;;;;M-2;niaga;aktif;0012-sr-000001;-6.81;107.12\nKode Saja;;;;;;M-3;niaga;aktif;0012-sr-000002;;\nLat Saja;;;;;;M-4;niaga;aktif;;-6.81;\n"
        );
        let hasil = validasi_baris_impor(&parse_csv_pelanggan(&teks).unwrap());
        assert!(
            hasil[0].alasan.iter().any(|a| a.contains("titik SR wajib")),
            "{:?}",
            hasil[0].alasan
        );
        // Kode + koordinat (bentuk hasil ekspor) diterima; resolusinya di database.
        assert_eq!(
            hasil[1].valid.as_ref().unwrap().sumber_sr,
            SumberSrImpor::KodeAtauKoordinat {
                kode: "0012-sr-000001".into(),
                lat: -6.81,
                lng: 107.12
            }
        );
        assert_eq!(
            hasil[2].valid.as_ref().unwrap().sumber_sr,
            SumberSrImpor::KodeAset("0012-sr-000002".into())
        );
        assert!(
            hasil[3].alasan.iter().any(|a| a.contains("berpasangan")),
            "{:?}",
            hasil[3].alasan
        );
    }

    #[test]
    fn duplikat_meter_di_berkas_semua_ditandai_meter_kosong_tidak() {
        let teks = format!(
            "{HEADER}\nSatu;;;;;;M-1;niaga;aktif;;-6.81;107.12\nDua;;;;;;M-1;niaga;aktif;;-6.82;107.13\nTiga;;;;;;;niaga;aktif;;-6.83;107.14\nEmpat;;;;;;;niaga;aktif;;-6.84;107.15\n"
        );
        let hasil = validasi_baris_impor(&parse_csv_pelanggan(&teks).unwrap());
        for i in [0, 1] {
            assert!(hasil[i].valid.is_none());
            assert!(
                hasil[i]
                    .alasan
                    .iter()
                    .any(|a| a.contains("duplikat di dalam berkas (baris 2, 3)")),
                "{:?}",
                hasil[i].alasan
            );
        }
        assert!(hasil[2].valid.is_some() && hasil[3].valid.is_some());
    }

    #[test]
    fn validasi_baris_memakai_aturan_pelanggan() {
        let teks = format!("{HEADER}\nBudi;;;RT 1;;12345;M-1;golongan_aneh;aktif;;-6.81;107.12\n");
        let hasil = validasi_baris_impor(&parse_csv_pelanggan(&teks).unwrap());
        assert!(hasil[0].valid.is_none());
        assert!(!hasil[0].alasan.is_empty());
    }

    #[test]
    fn ekspor_bom_titik_koma_dan_apostrof_rumus_bolak_balik() {
        let csv = buat_csv_pelanggan(&[vec![
            "Siti; Aminah".into(),
            "Jl. \"Melati\"".into(),
            "Krajan".into(),
            "001".into(),
            "002".into(),
            "+6281234567890".into(),
            "M-1".into(),
            "rumah_tangga".into(),
            "aktif".into(),
            "0012-sr-000001".into(),
            "-6.812300".into(),
            "107.123400".into(),
        ]]);
        assert!(csv.starts_with('\u{feff}'));
        assert!(csv.contains("'+6281234567890"), "{csv}");
        assert!(csv.contains("\"Siti; Aminah\""), "{csv}");
        // Berkas ekspor bisa diimpor kembali: apostrof rumus dilepas dan
        // kode+koordinat diterima sebagai satu sumber SR.
        let berkas = parse_csv_pelanggan(&csv).unwrap();
        assert_eq!(berkas.delimiter, ';');
        let hasil = validasi_baris_impor(&berkas);
        assert!(hasil[0].alasan.is_empty(), "{:?}", hasil[0].alasan);
        let valid = hasil[0].valid.as_ref().unwrap();
        assert_eq!(valid.isian.nama, "Siti; Aminah");
        assert_eq!(valid.isian.no_hp.as_deref(), Some("+6281234567890"));
        assert!(matches!(valid.sumber_sr, SumberSrImpor::KodeAtauKoordinat { .. }));
    }

    #[test]
    fn templat_baris_contoh_ditolak_pratinjau() {
        let berkas = parse_csv_pelanggan(&templat_csv_pelanggan()).unwrap();
        let hasil = validasi_baris_impor(&berkas);
        assert_eq!(hasil.len(), 1);
        assert!(hasil[0].valid.is_none());
        assert!(
            hasil[0].alasan.iter().any(|a| a.contains("titik SR wajib")),
            "{:?}",
            hasil[0].alasan
        );
    }

    #[test]
    fn batas_jumlah_baris() {
        let mut teks = String::from("nama;golongan_tarif;lat;lng\n");
        for i in 0..=MAKS_BARIS_IMPOR_PELANGGAN {
            teks.push_str(&format!("Nama {i};niaga;-6.81;107.12\n"));
        }
        assert!(parse_csv_pelanggan(&teks).unwrap_err().contains("melebihi batas"));
    }
}
