//! Aturan profil KPSPAM per unit SPAM: isian profil pengelola, dokumen
//! khusus dan kelembagaan, RPAM dan audit, alokasi biaya OP, struktur SDM,
//! dan kelengkapan profil. Tidak bergantung pada HTTP atau database.
//!
//! Keputusan desain (juga ditulis di README dan badan PR tahap 5):
//! - Profil adalah data arsgis per unit (`profil_kpspam`), terpisah dari data
//!   sinkron APIAMIS. Nama Pokmas dan desa unit hasil sinkron hanya menjadi
//!   prefill tampilan bila profil kosong; menyimpan profil tidak pernah
//!   menulis atau menimpa data sinkron.
//! - `tarif_laporan_rp_per_m3` adalah nilai laporan pada profil. Tarif yang
//!   dipakai menghitung tagihan tetap tarif keuangan berversi per golongan
//!   (tahap 4); keduanya ditampilkan berdampingan, tidak saling menimpa.
//! - Nilai uang 0 atau kosong berarti belum diisi dan disimpan NULL, supaya
//!   tampilan menulis "Belum diisi", bukan Rp0 yang menyesatkan.
//! - Berkas dokumen hanya PDF/JPG/PNG maksimal 10 MiB, dikenali dari magic
//!   bytes dan dicocokkan dengan ekstensi serta content-type yang dikirim.
//!   Nama berkas di server selalu acak buatan server; nama asli hanya
//!   metadata untuk unduhan.
//! - Kelengkapan profil dihitung dari delapan butir: profil inti, Renbis,
//!   Peraturan Klasifikasi Pelanggan, RPAM, audit internal, audit eksternal,
//!   alokasi biaya OP tahun berjalan, dan SDM minimal satu jabatan.

use serde::{Deserialize, Serialize};

use crate::tanggal::Tanggal;

/// Batas ukuran satu berkas dokumen profil: 10 MiB.
pub const MAKS_DOKUMEN_BYTES: usize = 10 * 1024 * 1024;
/// Tahun wajar untuk pengesahan RPAM, audit, periode Renbis, dan alokasi OP.
pub const TAHUN_MIN_PROFIL: i64 = 1990;
pub const TAHUN_MAKS_PROFIL: i64 = 2100;
/// Batas wajar nilai rupiah profil dan pagu alokasi OP.
pub const MAKS_RP_PROFIL: i64 = 1_000_000_000_000;

pub const JENIS_PENGELOLA: [&str; 5] = [
    "kelompok_masyarakat",
    "bumdes",
    "koperasi",
    "pemerintah_desa",
    "lainnya",
];

pub const KONDISI_KINERJA: [&str; 4] = ["sehat", "kurang_sehat", "tidak_sehat", "belum_dinilai"];

/// Pendamping penyusunan RPAM.
pub const PENDAMPING_RPAM: [&str; 6] = [
    "dinas",
    "pdam",
    "konsultan",
    "swadaya",
    "tidak_ada",
    "belum",
];

pub const SUMBER_DANA_OP: [&str; 5] = ["apbd", "apbdes", "iuran", "swadaya", "lainnya"];

/// Dokumen khusus satu per unit. Renbis dan Peraturan Klasifikasi Pelanggan
/// memakai status ada/tidak beserta legalitas; dokumen audit internal dan
/// eksternal melekat pada bagian RPAM dan keberadaannya ditentukan berkas.
pub const JENIS_DOKUMEN_KHUSUS: [&str; 4] = [
    "renbis",
    "peraturan_klasifikasi",
    "audit_internal",
    "audit_eksternal",
];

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

/// Uang profil: kosong atau 0 berarti belum diisi (NULL), negatif ditolak.
fn uang_opsional(label: &str, nilai: Option<i64>) -> Result<Option<i64>, String> {
    match nilai {
        None | Some(0) => Ok(None),
        Some(n) if (1..=MAKS_RP_PROFIL).contains(&n) => Ok(Some(n)),
        Some(_) => Err(format!(
            "{label} harus antara 1 dan {MAKS_RP_PROFIL} rupiah, atau kosong"
        )),
    }
}

pub fn validasi_tahun(label: &str, nilai: Option<i64>) -> Result<Option<i64>, String> {
    match nilai {
        None => Ok(None),
        Some(n) if (TAHUN_MIN_PROFIL..=TAHUN_MAKS_PROFIL).contains(&n) => Ok(Some(n)),
        Some(n) => Err(format!(
            "{label} harus antara {TAHUN_MIN_PROFIL} dan {TAHUN_MAKS_PROFIL}: {n}"
        )),
    }
}

pub fn validasi_tanggal_opsional(
    label: &str,
    nilai: &Option<String>,
) -> Result<Option<String>, String> {
    let Some(teks) = teks_bersih(label, nilai, 10)? else {
        return Ok(None);
    };
    Tanggal::parse(&teks)
        .map_err(|_| format!("{label} harus tanggal valid berformat YYYY-MM-DD: {teks}"))?;
    Ok(Some(teks))
}

/// Isian Edit Profil dari klien. Semua bidang opsional supaya profil bisa
/// dilengkapi bertahap; kelengkapan dihitung terpisah.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct ProfilMasukan {
    pub jenis_pengelola: Option<String>,
    pub nama_pengelola: Option<String>,
    pub kondisi_kinerja: Option<String>,
    pub alamat: Option<String>,
    pub kabupaten: Option<String>,
    pub desa_id: Option<i64>,
    pub nama_penanggung_jawab: Option<String>,
    pub email: Option<String>,
    pub no_handphone: Option<String>,
    pub pemilik_aset: Option<String>,
    pub tarif_laporan_rp_per_m3: Option<i64>,
    pub kebutuhan_biaya_op_tahunan_rp: Option<i64>,
}

/// Isian profil yang sudah dibersihkan dan lolos validasi.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ProfilIsian {
    pub jenis_pengelola: Option<String>,
    pub nama_pengelola: Option<String>,
    pub kondisi_kinerja: Option<String>,
    pub alamat: Option<String>,
    pub kabupaten: Option<String>,
    pub desa_id: Option<i64>,
    pub nama_penanggung_jawab: Option<String>,
    pub email: Option<String>,
    pub no_handphone: Option<String>,
    pub pemilik_aset: Option<String>,
    pub tarif_laporan_rp_per_m3: Option<i64>,
    pub kebutuhan_biaya_op_tahunan_rp: Option<i64>,
}

impl ProfilMasukan {
    pub fn validasi(&self) -> Result<ProfilIsian, String> {
        let email = teks_bersih("email", &self.email, 200)?;
        if let Some(e) = &email {
            let (lokal, domain) = e
                .split_once('@')
                .ok_or_else(|| format!("email tidak valid: {e}"))?;
            if lokal.is_empty()
                || !domain.contains('.')
                || domain.starts_with('.')
                || domain.ends_with('.')
                || e.chars().any(|c| c.is_whitespace())
            {
                return Err(format!("email tidak valid: {e}"));
            }
        }
        let no_handphone = teks_bersih("nomor handphone", &self.no_handphone, 30)?;
        if let Some(hp) = &no_handphone {
            let angka = hp.chars().filter(|c| c.is_ascii_digit()).count();
            if angka < 9
                || !hp
                    .chars()
                    .all(|c| c.is_ascii_digit() || matches!(c, '+' | '-' | ' ' | '(' | ')'))
            {
                return Err(format!("nomor handphone tidak valid: {hp}"));
            }
        }
        if let Some(desa_id) = self.desa_id {
            if desa_id <= 0 {
                return Err("desa tidak valid".into());
            }
        }
        Ok(ProfilIsian {
            jenis_pengelola: pilihan("jenis pengelola", &self.jenis_pengelola, &JENIS_PENGELOLA)?,
            nama_pengelola: teks_bersih("nama pengelola", &self.nama_pengelola, 200)?,
            kondisi_kinerja: pilihan("kondisi kinerja", &self.kondisi_kinerja, &KONDISI_KINERJA)?,
            alamat: teks_bersih("alamat", &self.alamat, 500)?,
            kabupaten: teks_bersih("kabupaten", &self.kabupaten, 100)?,
            desa_id: self.desa_id,
            nama_penanggung_jawab: teks_bersih(
                "nama penanggung jawab",
                &self.nama_penanggung_jawab,
                200,
            )?,
            email,
            no_handphone,
            pemilik_aset: teks_bersih("pemilik aset", &self.pemilik_aset, 200)?,
            tarif_laporan_rp_per_m3: uang_opsional(
                "tarif laporan per m3",
                self.tarif_laporan_rp_per_m3,
            )?,
            kebutuhan_biaya_op_tahunan_rp: uang_opsional(
                "kebutuhan biaya OP tahunan",
                self.kebutuhan_biaya_op_tahunan_rp,
            )?,
        })
    }
}

/// Profil inti dianggap terisi bila identitas pengelola dan kontak penanggung
/// jawab lengkap. Dipakai kelengkapan, bukan memblokir penyimpanan bertahap.
pub fn profil_inti_lengkap(p: &ProfilIsian) -> bool {
    p.jenis_pengelola.is_some()
        && p.nama_pengelola.is_some()
        && p.kondisi_kinerja.is_some()
        && p.alamat.is_some()
        && p.desa_id.is_some()
        && p.nama_penanggung_jawab.is_some()
        && p.no_handphone.is_some()
        && p.pemilik_aset.is_some()
}

/// Isian RPAM dan audit dari klien.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct RpamMasukan {
    pub pendamping_penyusunan_rpam: Option<String>,
    pub tahun_pengesahan_rpam: Option<i64>,
    pub tahun_audit_internal: Option<i64>,
    pub tahun_audit_eksternal: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RpamIsian {
    pub pendamping_penyusunan_rpam: Option<String>,
    pub tahun_pengesahan_rpam: Option<i64>,
    pub tahun_audit_internal: Option<i64>,
    pub tahun_audit_eksternal: Option<i64>,
}

impl RpamMasukan {
    pub fn validasi(&self) -> Result<RpamIsian, String> {
        Ok(RpamIsian {
            pendamping_penyusunan_rpam: pilihan(
                "pendamping penyusunan RPAM",
                &self.pendamping_penyusunan_rpam,
                &PENDAMPING_RPAM,
            )?,
            tahun_pengesahan_rpam: validasi_tahun(
                "tahun pengesahan RPAM",
                self.tahun_pengesahan_rpam,
            )?,
            tahun_audit_internal: validasi_tahun(
                "tahun audit internal",
                self.tahun_audit_internal,
            )?,
            tahun_audit_eksternal: validasi_tahun(
                "tahun audit eksternal",
                self.tahun_audit_eksternal,
            )?,
        })
    }
}

/// Metadata dokumen khusus dari klien (tanpa berkas; berkas lewat unggahan).
#[derive(Debug, Clone, Default, Deserialize)]
pub struct DokumenKhususMasukan {
    pub ada: bool,
    pub legalitas: Option<String>,
    pub periode_awal: Option<i64>,
    pub periode_akhir: Option<i64>,
    pub tanggal_dokumen: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DokumenKhususIsian {
    pub jenis: String,
    pub ada: bool,
    pub legalitas: Option<String>,
    pub periode_awal: Option<i64>,
    pub periode_akhir: Option<i64>,
    pub tanggal_dokumen: Option<String>,
}

/// Aturan dokumen khusus. `punya_berkas` adalah keberadaan berkas aktif
/// (sudah tersimpan atau sedang diunggah pada permintaan yang sama).
///
/// - Renbis ada: legalitas, periode awal dan akhir (awal <= akhir), tanggal
///   dokumen, dan berkas semuanya wajib.
/// - Peraturan Klasifikasi Pelanggan ada: legalitas, tanggal, berkas wajib.
/// - Dokumen audit: keberadaan ditentukan berkas; legalitas dan periode
///   tidak dipakai.
/// - Tidak ada: metadata dikosongkan supaya tidak ada sisa isian lama.
pub fn validasi_dokumen_khusus(
    jenis: &str,
    masukan: &DokumenKhususMasukan,
    punya_berkas: bool,
) -> Result<DokumenKhususIsian, String> {
    if !JENIS_DOKUMEN_KHUSUS.contains(&jenis) {
        return Err(format!("jenis dokumen khusus tidak dikenal: {jenis}"));
    }
    let audit = jenis.starts_with("audit_");
    if audit {
        return Ok(DokumenKhususIsian {
            jenis: jenis.to_string(),
            ada: punya_berkas,
            legalitas: None,
            periode_awal: None,
            periode_akhir: None,
            tanggal_dokumen: validasi_tanggal_opsional(
                "tanggal dokumen audit",
                &masukan.tanggal_dokumen,
            )?,
        });
    }
    let label = if jenis == "renbis" {
        "Renbis"
    } else {
        "Peraturan Klasifikasi Pelanggan"
    };
    if !masukan.ada {
        return Ok(DokumenKhususIsian {
            jenis: jenis.to_string(),
            ada: false,
            legalitas: None,
            periode_awal: None,
            periode_akhir: None,
            tanggal_dokumen: None,
        });
    }
    let legalitas = teks_bersih("legalitas", &masukan.legalitas, 300)?
        .ok_or_else(|| format!("legalitas {label} wajib diisi bila dokumen ada"))?;
    let tanggal_dokumen =
        validasi_tanggal_opsional("tanggal dokumen", &masukan.tanggal_dokumen)?
            .ok_or_else(|| format!("tanggal dokumen {label} wajib diisi bila dokumen ada"))?;
    if !punya_berkas {
        return Err(format!("berkas {label} wajib diunggah bila dokumen ada"));
    }
    let (periode_awal, periode_akhir) = if jenis == "renbis" {
        let awal = validasi_tahun("tahun periode awal Renbis", masukan.periode_awal)?
            .ok_or_else(|| "tahun periode awal Renbis wajib diisi bila dokumen ada".to_string())?;
        let akhir = validasi_tahun("tahun periode akhir Renbis", masukan.periode_akhir)?
            .ok_or_else(|| "tahun periode akhir Renbis wajib diisi bila dokumen ada".to_string())?;
        if awal > akhir {
            return Err(format!(
                "tahun periode Renbis tidak valid: awal {awal} sesudah akhir {akhir}"
            ));
        }
        (Some(awal), Some(akhir))
    } else {
        (None, None)
    };
    Ok(DokumenKhususIsian {
        jenis: jenis.to_string(),
        ada: true,
        legalitas: Some(legalitas),
        periode_awal,
        periode_akhir,
        tanggal_dokumen: Some(tanggal_dokumen),
    })
}

/// Metadata dokumen kelembagaan dari klien.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct DokumenKelembagaanMasukan {
    pub jenis_dokumen: Option<String>,
    pub keterangan: Option<String>,
    pub tanggal: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DokumenKelembagaanIsian {
    pub jenis_dokumen: String,
    pub keterangan: Option<String>,
    pub tanggal: Option<String>,
}

impl DokumenKelembagaanMasukan {
    pub fn validasi(&self) -> Result<DokumenKelembagaanIsian, String> {
        Ok(DokumenKelembagaanIsian {
            jenis_dokumen: teks_bersih("jenis dokumen", &self.jenis_dokumen, 200)?
                .ok_or_else(|| "jenis dokumen wajib diisi".to_string())?,
            keterangan: teks_bersih("keterangan", &self.keterangan, 1000)?,
            tanggal: validasi_tanggal_opsional("tanggal dokumen", &self.tanggal)?,
        })
    }
}

/// Tipe berkas dokumen dari magic bytes, bukan dari header klien.
pub fn deteksi_tipe_dokumen(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"%PDF-") {
        Some("application/pdf")
    } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some("image/jpeg")
    } else if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        Some("image/png")
    } else {
        None
    }
}

pub fn ekstensi_dokumen(mime: &str) -> Option<&'static str> {
    match mime {
        "application/pdf" => Some("pdf"),
        "image/jpeg" => Some("jpg"),
        "image/png" => Some("png"),
        _ => None,
    }
}

/// Periksa berkas unggahan: tidak kosong, maksimal 10 MiB, magic bytes
/// PDF/JPG/PNG, dan ekstensi nama asli serta content-type (bila dikirim dan
/// bukan octet-stream) harus cocok dengan isi berkas.
pub fn periksa_berkas_dokumen(
    bytes: &[u8],
    nama_asli: Option<&str>,
    content_type: Option<&str>,
) -> Result<&'static str, String> {
    if bytes.is_empty() {
        return Err("berkas kosong".into());
    }
    if bytes.len() > MAKS_DOKUMEN_BYTES {
        return Err(format!(
            "ukuran berkas maksimal {} MiB",
            MAKS_DOKUMEN_BYTES / 1024 / 1024
        ));
    }
    let mime = deteksi_tipe_dokumen(bytes)
        .ok_or_else(|| "berkas harus berformat PDF, JPG, atau PNG".to_string())?;
    if let Some(nama) = nama_asli.map(str::trim).filter(|n| !n.is_empty()) {
        let ext = nama
            .rsplit_once('.')
            .map(|(_, e)| e.to_ascii_lowercase())
            .unwrap_or_default();
        let cocok = match mime {
            "application/pdf" => ext == "pdf",
            "image/jpeg" => ext == "jpg" || ext == "jpeg",
            "image/png" => ext == "png",
            _ => false,
        };
        if !cocok {
            return Err(format!(
                "ekstensi berkas .{ext} tidak cocok dengan isi berkas ({mime})"
            ));
        }
    }
    if let Some(ct) = content_type.map(str::trim).filter(|c| !c.is_empty()) {
        let ct = ct
            .split(';')
            .next()
            .unwrap_or("")
            .trim()
            .to_ascii_lowercase();
        if ct != "application/octet-stream" && ct != mime {
            return Err(format!(
                "content-type {ct} tidak cocok dengan isi berkas ({mime})"
            ));
        }
    }
    Ok(mime)
}

/// Nama unduhan aman untuk Content-Disposition: buang path, kutip, dan
/// karakter kontrol; batasi panjang; jaga ekstensi yang cocok dengan mime.
pub fn nama_unduhan_aman(nama_asli: Option<&str>, mime: &str) -> String {
    let ext = ekstensi_dokumen(mime).unwrap_or("bin");
    let mentah = nama_asli.unwrap_or("dokumen");
    let dasar = mentah.rsplit(['/', '\\']).next().unwrap_or("dokumen");
    let stem = dasar.rsplit_once('.').map(|(s, _)| s).unwrap_or(dasar);
    let bersih: String = stem
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '"' | '\'' | ';' | '/' | '\\') {
                '_'
            } else {
                c
            }
        })
        .collect();
    let bersih = bersih.trim().trim_matches('.').trim();
    let bersih: String = bersih.chars().take(80).collect();
    let bersih = if bersih.is_empty() {
        "dokumen".to_string()
    } else {
        bersih
    };
    format!("{bersih}.{ext}")
}

/// Isian alokasi biaya OP satu baris.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct AlokasiOpMasukan {
    pub tahun_anggaran: Option<i64>,
    pub sumber_dana: Option<String>,
    pub pagu_rp: Option<i64>,
    pub catatan: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AlokasiOpIsian {
    pub tahun_anggaran: i64,
    pub sumber_dana: String,
    pub pagu_rp: i64,
    pub catatan: Option<String>,
}

impl AlokasiOpMasukan {
    pub fn validasi(&self) -> Result<AlokasiOpIsian, String> {
        let tahun_anggaran = validasi_tahun("tahun anggaran", self.tahun_anggaran)?
            .ok_or_else(|| "tahun anggaran wajib diisi".to_string())?;
        let sumber_dana = pilihan("sumber dana", &self.sumber_dana, &SUMBER_DANA_OP)?
            .ok_or_else(|| "sumber dana wajib dipilih".to_string())?;
        let pagu_rp = match self.pagu_rp {
            Some(n) if (0..=MAKS_RP_PROFIL).contains(&n) => n,
            Some(_) => return Err(format!("pagu harus antara 0 dan {MAKS_RP_PROFIL} rupiah")),
            None => return Err("pagu wajib diisi".into()),
        };
        Ok(AlokasiOpIsian {
            tahun_anggaran,
            sumber_dana,
            pagu_rp,
            catatan: teks_bersih("catatan", &self.catatan, 500)?,
        })
    }
}

/// Perbandingan hanya-baca kebutuhan OP, total pagu alokasi, dan realisasi
/// pengeluaran kas keuangan pada tahun yang sama. Selisih positif berarti
/// pagu/realisasi masih di bawah kebutuhan.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PerbandinganOp {
    pub tahun: i64,
    pub kebutuhan_rp: Option<i64>,
    pub total_pagu_rp: i64,
    pub realisasi_kas_keluar_rp: i64,
    pub selisih_kebutuhan_pagu_rp: Option<i64>,
    pub selisih_pagu_realisasi_rp: i64,
}

pub fn perbandingan_op(
    tahun: i64,
    kebutuhan_rp: Option<i64>,
    pagu_per_baris: &[i64],
    realisasi_kas_keluar_rp: i64,
) -> PerbandinganOp {
    let total_pagu_rp: i64 = pagu_per_baris.iter().sum();
    PerbandinganOp {
        tahun,
        kebutuhan_rp,
        total_pagu_rp,
        realisasi_kas_keluar_rp,
        selisih_kebutuhan_pagu_rp: kebutuhan_rp.map(|k| k - total_pagu_rp),
        selisih_pagu_realisasi_rp: total_pagu_rp - realisasi_kas_keluar_rp,
    }
}

/// Isian jabatan SDM.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct SdmMasukan {
    pub jabatan: Option<String>,
    pub nama_lengkap: Option<String>,
    pub atasan_id: Option<i64>,
    pub urutan: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SdmIsian {
    pub jabatan: String,
    pub nama_lengkap: Option<String>,
    pub atasan_id: Option<i64>,
    pub urutan: i64,
}

impl SdmMasukan {
    pub fn validasi(&self) -> Result<SdmIsian, String> {
        if let Some(atasan_id) = self.atasan_id {
            if atasan_id <= 0 {
                return Err("atasan tidak valid".into());
            }
        }
        let urutan = self.urutan.unwrap_or(0);
        if !(0..=10_000).contains(&urutan) {
            return Err("urutan harus antara 0 dan 10000".into());
        }
        Ok(SdmIsian {
            jabatan: teks_bersih("jabatan", &self.jabatan, 200)?
                .ok_or_else(|| "jabatan wajib diisi".to_string())?,
            nama_lengkap: teks_bersih("nama lengkap", &self.nama_lengkap, 200)?,
            atasan_id: self.atasan_id,
            urutan,
        })
    }
}

/// True bila menjadikan `atasan_baru` atasan dari `id` membentuk siklus,
/// termasuk atasan adalah dirinya sendiri. `relasi` adalah pasangan
/// (id, atasan_id) jabatan aktif satu unit. Jalan ke atas dari atasan baru;
/// berhenti aman bila data lama sudah mengandung siklus.
pub fn membentuk_siklus_sdm(
    relasi: &[(i64, Option<i64>)],
    id: i64,
    atasan_baru: Option<i64>,
) -> bool {
    let mut kini = atasan_baru;
    let mut langkah = 0usize;
    while let Some(atasan) = kini {
        if atasan == id {
            return true;
        }
        langkah += 1;
        if langkah > relasi.len() + 1 {
            return true;
        }
        kini = relasi
            .iter()
            .find(|(j, _)| *j == atasan)
            .and_then(|(_, a)| *a);
    }
    false
}

/// Satu jabatan untuk pengurutan pohon.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SdmPohon {
    pub id: i64,
    pub atasan_id: Option<i64>,
    pub urutan: i64,
    pub jabatan: String,
}

/// Urutan tampil pohon struktur: kedalaman dulu (atasan sebelum bawahan),
/// saudara diurutkan menurut urutan lalu jabatan lalu id. Jabatan yang
/// atasannya tidak ada di daftar (mis. terhapus) tampil sebagai posisi atas.
/// Mengembalikan pasangan (id, tingkat) dengan tingkat mulai 0.
pub fn urut_pohon_sdm(daftar: &[SdmPohon]) -> Vec<(i64, usize)> {
    fn saudara<'a>(daftar: &'a [SdmPohon], atasan: Option<i64>) -> Vec<&'a SdmPohon> {
        let mut hasil: Vec<&SdmPohon> = daftar
            .iter()
            .filter(|j| match j.atasan_id {
                Some(a) => Some(a) == atasan && daftar.iter().any(|x| x.id == a),
                None => atasan.is_none(),
            })
            .collect();
        // Atasan yang tidak ditemukan diperlakukan sebagai akar.
        if atasan.is_none() {
            hasil.extend(daftar.iter().filter(|j| {
                j.atasan_id
                    .is_some_and(|a| !daftar.iter().any(|x| x.id == a))
            }));
        }
        hasil.sort_by(|a, b| {
            a.urutan
                .cmp(&b.urutan)
                .then_with(|| a.jabatan.cmp(&b.jabatan))
                .then_with(|| a.id.cmp(&b.id))
        });
        hasil.dedup_by_key(|j| j.id);
        hasil
    }
    fn jalan(
        daftar: &[SdmPohon],
        atasan: Option<i64>,
        tingkat: usize,
        hasil: &mut Vec<(i64, usize)>,
        terlihat: &mut Vec<i64>,
    ) {
        for j in saudara(daftar, atasan) {
            if terlihat.contains(&j.id) {
                continue;
            }
            terlihat.push(j.id);
            hasil.push((j.id, tingkat));
            jalan(daftar, Some(j.id), tingkat + 1, hasil, terlihat);
        }
    }
    let mut hasil = Vec::new();
    let mut terlihat = Vec::new();
    jalan(daftar, None, 0, &mut hasil, &mut terlihat);
    // Sisa yang tidak terjangkau (siklus data lama) tetap ditampilkan di atas
    // supaya tidak hilang diam-diam dari daftar.
    for j in daftar {
        if !terlihat.contains(&j.id) {
            hasil.push((j.id, 0));
        }
    }
    hasil
}

/// Keadaan delapan butir kelengkapan profil.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct KelengkapanMasukan {
    pub profil_inti: bool,
    pub renbis: bool,
    pub peraturan_klasifikasi: bool,
    pub rpam: bool,
    pub audit_internal: bool,
    pub audit_eksternal: bool,
    pub alokasi_op_tahun_berjalan: bool,
    pub sdm: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct KelengkapanProfil {
    /// Persen butir terpenuhi, dibulatkan ke bawah (7 dari 8 = 87).
    pub persen: i64,
    pub terpenuhi: i64,
    pub total: i64,
    /// Label butir yang belum lengkap, urutan tetap.
    pub belum_lengkap: Vec<String>,
}

pub fn hitung_kelengkapan(m: KelengkapanMasukan) -> KelengkapanProfil {
    let butir: [(&str, bool); 8] = [
        ("Profil inti pengelola", m.profil_inti),
        ("Dokumen Renbis", m.renbis),
        ("Peraturan Klasifikasi Pelanggan", m.peraturan_klasifikasi),
        ("RPAM (tahun pengesahan)", m.rpam),
        ("Dokumen audit internal", m.audit_internal),
        ("Dokumen audit eksternal", m.audit_eksternal),
        (
            "Alokasi biaya OP tahun berjalan",
            m.alokasi_op_tahun_berjalan,
        ),
        ("Informasi SDM (minimal satu jabatan)", m.sdm),
    ];
    let terpenuhi = butir.iter().filter(|(_, ok)| *ok).count() as i64;
    let total = butir.len() as i64;
    KelengkapanProfil {
        persen: terpenuhi * 100 / total,
        terpenuhi,
        total,
        belum_lengkap: butir
            .iter()
            .filter(|(_, ok)| !*ok)
            .map(|(label, _)| label.to_string())
            .collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn profil_lengkap() -> ProfilMasukan {
        ProfilMasukan {
            jenis_pengelola: Some("kelompok_masyarakat".into()),
            nama_pengelola: Some("Kelompok Contoh".into()),
            kondisi_kinerja: Some("sehat".into()),
            alamat: Some("Jalan Contoh RT 01 RW 02".into()),
            kabupaten: Some("Cianjur".into()),
            desa_id: Some(7),
            nama_penanggung_jawab: Some("Nama Contoh".into()),
            email: Some("contoh@example.invalid".into()),
            no_handphone: Some("081200000000".into()),
            pemilik_aset: Some("Pemerintah Desa Contoh".into()),
            tarif_laporan_rp_per_m3: Some(1500),
            kebutuhan_biaya_op_tahunan_rp: Some(12_000_000),
        }
    }

    #[test]
    fn profil_valid_dan_inti_lengkap() {
        let isian = profil_lengkap().validasi().unwrap();
        assert!(profil_inti_lengkap(&isian));
        assert_eq!(isian.tarif_laporan_rp_per_m3, Some(1500));
    }

    #[test]
    fn uang_nol_berarti_belum_diisi_bukan_rp0() {
        let mut m = profil_lengkap();
        m.tarif_laporan_rp_per_m3 = Some(0);
        m.kebutuhan_biaya_op_tahunan_rp = None;
        let isian = m.validasi().unwrap();
        assert_eq!(isian.tarif_laporan_rp_per_m3, None);
        assert_eq!(isian.kebutuhan_biaya_op_tahunan_rp, None);
        m.tarif_laporan_rp_per_m3 = Some(-1);
        assert!(m.validasi().is_err());
    }

    #[test]
    fn profil_menolak_pilihan_email_dan_handphone_tidak_valid() {
        let mut m = profil_lengkap();
        m.jenis_pengelola = Some("perusahaan".into());
        assert!(m.validasi().unwrap_err().contains("jenis pengelola"));
        let mut m = profil_lengkap();
        m.kondisi_kinerja = Some("baik".into());
        assert!(m.validasi().is_err());
        let mut m = profil_lengkap();
        m.email = Some("bukan-email".into());
        assert!(m.validasi().is_err());
        let mut m = profil_lengkap();
        m.no_handphone = Some("123".into());
        assert!(m.validasi().is_err());
    }

    #[test]
    fn rpam_memvalidasi_pendamping_dan_tahun() {
        let ok = RpamMasukan {
            pendamping_penyusunan_rpam: Some("dinas".into()),
            tahun_pengesahan_rpam: Some(2024),
            tahun_audit_internal: Some(2025),
            tahun_audit_eksternal: None,
        }
        .validasi()
        .unwrap();
        assert_eq!(ok.tahun_pengesahan_rpam, Some(2024));
        assert!(RpamMasukan {
            tahun_pengesahan_rpam: Some(1800),
            ..Default::default()
        }
        .validasi()
        .is_err());
        assert!(RpamMasukan {
            pendamping_penyusunan_rpam: Some("tetangga".into()),
            ..Default::default()
        }
        .validasi()
        .is_err());
    }

    fn renbis_ada() -> DokumenKhususMasukan {
        DokumenKhususMasukan {
            ada: true,
            legalitas: Some("SK Contoh Nomor 1 Tahun 2024".into()),
            periode_awal: Some(2024),
            periode_akhir: Some(2028),
            tanggal_dokumen: Some("2024-02-01".into()),
        }
    }

    #[test]
    fn renbis_ada_mewajibkan_legalitas_periode_tanggal_dan_berkas() {
        assert!(validasi_dokumen_khusus("renbis", &renbis_ada(), true).is_ok());
        // Tanpa berkas ditolak walaupun metadata lengkap.
        assert!(validasi_dokumen_khusus("renbis", &renbis_ada(), false)
            .unwrap_err()
            .contains("berkas"));
        let mut tanpa_legalitas = renbis_ada();
        tanpa_legalitas.legalitas = Some("  ".into());
        assert!(validasi_dokumen_khusus("renbis", &tanpa_legalitas, true).is_err());
        let mut tanpa_tanggal = renbis_ada();
        tanpa_tanggal.tanggal_dokumen = None;
        assert!(validasi_dokumen_khusus("renbis", &tanpa_tanggal, true).is_err());
        let mut tanpa_periode = renbis_ada();
        tanpa_periode.periode_akhir = None;
        assert!(validasi_dokumen_khusus("renbis", &tanpa_periode, true).is_err());
    }

    #[test]
    fn periode_renbis_awal_tidak_boleh_sesudah_akhir() {
        let mut m = renbis_ada();
        m.periode_awal = Some(2029);
        assert!(validasi_dokumen_khusus("renbis", &m, true)
            .unwrap_err()
            .contains("periode"));
        // Tahun yang sama sah.
        m.periode_awal = Some(2028);
        assert!(validasi_dokumen_khusus("renbis", &m, true).is_ok());
    }

    #[test]
    fn peraturan_ada_mewajibkan_legalitas_tanggal_berkas_tanpa_periode() {
        let m = DokumenKhususMasukan {
            ada: true,
            legalitas: Some("Perdes Contoh".into()),
            periode_awal: Some(2020),
            periode_akhir: Some(2019),
            tanggal_dokumen: Some("2023-05-10".into()),
        };
        let isian = validasi_dokumen_khusus("peraturan_klasifikasi", &m, true).unwrap();
        assert_eq!(isian.periode_awal, None);
        assert!(validasi_dokumen_khusus("peraturan_klasifikasi", &m, false).is_err());
    }

    #[test]
    fn dokumen_tidak_ada_mengosongkan_metadata() {
        let isian = validasi_dokumen_khusus("renbis", &renbis_ada(), true).unwrap();
        assert!(isian.ada);
        let mut tidak = renbis_ada();
        tidak.ada = false;
        let isian = validasi_dokumen_khusus("renbis", &tidak, false).unwrap();
        assert!(!isian.ada);
        assert_eq!(isian.legalitas, None);
        assert_eq!(isian.periode_awal, None);
    }

    #[test]
    fn dokumen_audit_keberadaannya_dari_berkas() {
        let kosong = DokumenKhususMasukan::default();
        assert!(
            !validasi_dokumen_khusus("audit_internal", &kosong, false)
                .unwrap()
                .ada
        );
        assert!(
            validasi_dokumen_khusus("audit_eksternal", &kosong, true)
                .unwrap()
                .ada
        );
        assert!(validasi_dokumen_khusus("lainnya", &kosong, true).is_err());
    }

    #[test]
    fn berkas_hanya_pdf_jpg_png_dari_magic_bytes() {
        assert_eq!(
            periksa_berkas_dokumen(b"%PDF-1.7 isi", Some("renbis.pdf"), Some("application/pdf"))
                .unwrap(),
            "application/pdf"
        );
        assert_eq!(
            periksa_berkas_dokumen(
                &[0xFF, 0xD8, 0xFF, 0xE0],
                Some("foto.jpeg"),
                Some("image/jpeg")
            )
            .unwrap(),
            "image/jpeg"
        );
        assert_eq!(
            periksa_berkas_dokumen(
                &[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A],
                Some("pindai.png"),
                None
            )
            .unwrap(),
            "image/png"
        );
        // Isi bukan PDF/JPG/PNG ditolak walau nama dan header mengaku PDF.
        assert!(periksa_berkas_dokumen(
            b"MZ program",
            Some("dokumen.pdf"),
            Some("application/pdf")
        )
        .is_err());
        assert!(periksa_berkas_dokumen(b"", Some("dokumen.pdf"), None).is_err());
    }

    #[test]
    fn berkas_menolak_ekstensi_dan_content_type_tidak_cocok() {
        assert!(periksa_berkas_dokumen(b"%PDF-1.7", Some("dokumen.jpg"), None).is_err());
        assert!(periksa_berkas_dokumen(b"%PDF-1.7", Some("dokumen"), None).is_err());
        assert!(
            periksa_berkas_dokumen(b"%PDF-1.7", Some("dokumen.pdf"), Some("image/png")).is_err()
        );
        // Octet-stream dari peramban yang tidak tahu tipe tetap diterima.
        assert!(periksa_berkas_dokumen(
            b"%PDF-1.7",
            Some("dokumen.pdf"),
            Some("application/octet-stream")
        )
        .is_ok());
    }

    #[test]
    fn berkas_di_atas_10_mib_ditolak() {
        let mut besar = b"%PDF-".to_vec();
        besar.resize(MAKS_DOKUMEN_BYTES + 1, b'x');
        assert!(periksa_berkas_dokumen(&besar, Some("besar.pdf"), None)
            .unwrap_err()
            .contains("10 MiB"));
        besar.truncate(MAKS_DOKUMEN_BYTES);
        assert!(periksa_berkas_dokumen(&besar, Some("besar.pdf"), None).is_ok());
    }

    #[test]
    fn nama_unduhan_aman_dari_path_kutip_dan_kontrol() {
        assert_eq!(
            nama_unduhan_aman(Some("../../etc/passwd.pdf"), "application/pdf"),
            "passwd.pdf"
        );
        assert_eq!(
            nama_unduhan_aman(Some("Renbis \"2024\".docx"), "application/pdf"),
            "Renbis _2024_.pdf"
        );
        assert_eq!(
            nama_unduhan_aman(Some("a\r\nb.png"), "image/png"),
            "a__b.png"
        );
        assert_eq!(nama_unduhan_aman(None, "image/jpeg"), "dokumen.jpg");
        assert_eq!(
            nama_unduhan_aman(Some(""), "application/pdf"),
            "dokumen.pdf"
        );
    }

    #[test]
    fn alokasi_op_memvalidasi_tahun_sumber_dan_pagu() {
        let ok = AlokasiOpMasukan {
            tahun_anggaran: Some(2026),
            sumber_dana: Some("apbdes".into()),
            pagu_rp: Some(5_000_000),
            catatan: Some("Contoh".into()),
        }
        .validasi()
        .unwrap();
        assert_eq!(ok.pagu_rp, 5_000_000);
        assert!(AlokasiOpMasukan {
            pagu_rp: Some(-1),
            ..Default::default()
        }
        .validasi()
        .is_err());
        assert!(AlokasiOpMasukan {
            tahun_anggaran: Some(2026),
            sumber_dana: Some("hibah".into()),
            pagu_rp: Some(1),
            catatan: None,
        }
        .validasi()
        .is_err());
    }

    #[test]
    fn perbandingan_op_menghitung_total_dan_selisih() {
        let p = perbandingan_op(2026, Some(12_000_000), &[5_000_000, 3_000_000], 6_500_000);
        assert_eq!(p.total_pagu_rp, 8_000_000);
        assert_eq!(p.selisih_kebutuhan_pagu_rp, Some(4_000_000));
        assert_eq!(p.selisih_pagu_realisasi_rp, 1_500_000);
        let tanpa_kebutuhan = perbandingan_op(2026, None, &[], 0);
        assert_eq!(tanpa_kebutuhan.selisih_kebutuhan_pagu_rp, None);
        assert_eq!(tanpa_kebutuhan.total_pagu_rp, 0);
    }

    #[test]
    fn siklus_sdm_ditolak_termasuk_diri_sendiri_dan_rantai_panjang() {
        // 1 ketua, 2 di bawah 1, 3 di bawah 2.
        let relasi = vec![(1, None), (2, Some(1)), (3, Some(2))];
        assert!(membentuk_siklus_sdm(&relasi, 1, Some(1)));
        assert!(membentuk_siklus_sdm(&relasi, 1, Some(3)));
        assert!(membentuk_siklus_sdm(&relasi, 2, Some(3)));
        assert!(!membentuk_siklus_sdm(&relasi, 3, Some(1)));
        assert!(!membentuk_siklus_sdm(&relasi, 3, None));
        // Jabatan baru (id belum ada) tidak membentuk siklus.
        assert!(!membentuk_siklus_sdm(&relasi, 99, Some(3)));
    }

    #[test]
    fn pohon_sdm_terurut_dengan_tingkat_dan_yatim_jadi_akar() {
        let daftar = vec![
            SdmPohon {
                id: 3,
                atasan_id: Some(2),
                urutan: 1,
                jabatan: "Teknisi".into(),
            },
            SdmPohon {
                id: 1,
                atasan_id: None,
                urutan: 1,
                jabatan: "Ketua".into(),
            },
            SdmPohon {
                id: 2,
                atasan_id: Some(1),
                urutan: 2,
                jabatan: "Sekretaris".into(),
            },
            SdmPohon {
                id: 4,
                atasan_id: Some(1),
                urutan: 1,
                jabatan: "Bendahara".into(),
            },
            SdmPohon {
                id: 5,
                atasan_id: Some(999),
                urutan: 9,
                jabatan: "Yatim".into(),
            },
        ];
        assert_eq!(
            urut_pohon_sdm(&daftar),
            vec![(1, 0), (4, 1), (2, 1), (3, 2), (5, 0)]
        );
    }

    #[test]
    fn kelengkapan_menghitung_persen_dan_daftar_belum() {
        let kosong = hitung_kelengkapan(KelengkapanMasukan::default());
        assert_eq!(kosong.persen, 0);
        assert_eq!(kosong.belum_lengkap.len(), 8);
        let hampir = hitung_kelengkapan(KelengkapanMasukan {
            profil_inti: true,
            renbis: true,
            peraturan_klasifikasi: true,
            rpam: true,
            audit_internal: true,
            audit_eksternal: false,
            alokasi_op_tahun_berjalan: true,
            sdm: true,
        });
        assert_eq!(hampir.persen, 87);
        assert_eq!(
            hampir.belum_lengkap,
            vec!["Dokumen audit eksternal".to_string()]
        );
        let penuh = hitung_kelengkapan(KelengkapanMasukan {
            profil_inti: true,
            renbis: true,
            peraturan_klasifikasi: true,
            rpam: true,
            audit_internal: true,
            audit_eksternal: true,
            alokasi_op_tahun_berjalan: true,
            sdm: true,
        });
        assert_eq!(penuh.persen, 100);
        assert!(penuh.belum_lengkap.is_empty());
    }
}
