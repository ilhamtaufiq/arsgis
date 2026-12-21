//! Masuk dengan akun arumanis memakai SSO handoff yang sama seperti
//! arumanis-pengawasan: pengguna masuk di portal arumanis, portal membuat
//! kode handoff sekali pakai (`POST /auth/handoff` di apiamis) dan
//! mengarahkan pengguna ke arsgis dengan `?code=...`. Backend arsgis
//! menukar kode itu server-side (`POST {ARUMANIS_API_URL}/auth/handoff/exchange`)
//! lalu menerbitkan cookie sesinya sendiri. Kata sandi arumanis tidak
//! pernah melewati arsgis; akun bayangan lokal memakai penanda hash yang
//! tidak bisa dipakai masuk lewat jalur lokal.
//!
//! Pemetaan peran (paling sempit secara bawaan):
//! - email pada `ARSGIS_ARUMANIS_ADMIN_EMAILS` -> admin arsgis;
//! - peran apiamis pada `ARSGIS_ARUMANIS_EDITOR_ROLES`
//!   (bawaan `operator,pengawas`) -> editor;
//! - selain itu -> viewer. Admin arumanis TIDAK otomatis admin arsgis;
//!   peran `admin` apiamis hanya menjadi editor kecuali emailnya didaftarkan.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use pipa_core::Role;
use serde::Deserialize;

/// Penanda `password_hash` akun bayangan arumanis: bukan hash argon2 yang
/// valid, jadi jalur masuk lokal selalu menolaknya.
pub const PENANDA_ARUMANIS: &str = "!arumanis!";

#[derive(Debug, Clone)]
pub struct KonfigArumanis {
    pub base_url: String,
    pub admin_emails: Vec<String>,
    pub editor_roles: Vec<String>,
}

impl KonfigArumanis {
    pub fn dari_env() -> Self {
        let daftar = |nama: &str, bawaan: &str| -> Vec<String> {
            std::env::var(nama)
                .unwrap_or_else(|_| bawaan.to_string())
                .split(',')
                .map(|s| s.trim().to_lowercase())
                .filter(|s| !s.is_empty())
                .collect()
        };
        Self {
            base_url: std::env::var("ARUMANIS_API_URL")
                .unwrap_or_else(|_| "https://apiamis.cianjur.space/api".into())
                .trim_end_matches('/')
                .to_string(),
            admin_emails: daftar("ARSGIS_ARUMANIS_ADMIN_EMAILS", ""),
            editor_roles: daftar("ARSGIS_ARUMANIS_EDITOR_ROLES", "operator,pengawas"),
        }
    }
}

/// Petakan pengguna apiamis ke peran arsgis. Murni, diuji unit.
pub fn petakan_peran(konfig: &KonfigArumanis, email: &str, roles: &[String]) -> Role {
    let email = email.trim().to_lowercase();
    if konfig.admin_emails.iter().any(|e| e == &email) {
        return Role::Admin;
    }
    let roles: Vec<String> = roles.iter().map(|r| r.trim().to_lowercase()).collect();
    if roles.iter().any(|r| konfig.editor_roles.contains(r)) {
        return Role::Editor;
    }
    // Admin arumanis tanpa pendaftaran email: editor, bukan admin arsgis.
    if roles.iter().any(|r| r == "admin") {
        return Role::Editor;
    }
    Role::Viewer
}

#[derive(Debug, Deserialize)]
struct PenggunaApiamis {
    email: String,
    #[serde(default, deserialize_with = "peran_fleksibel")]
    roles: Vec<String>,
}

/// Peran apiamis datang sebagai daftar string atau daftar objek `{name}`
/// (bentuk yang dipakai pengawasan); terima keduanya.
fn peran_fleksibel<'de, D>(deserializer: D) -> Result<Vec<String>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Peran {
        Nama(String),
        Objek { name: String },
    }
    let daftar = Vec::<Peran>::deserialize(deserializer)?;
    Ok(daftar
        .into_iter()
        .map(|p| match p {
            Peran::Nama(n) => n,
            Peran::Objek { name } => name,
        })
        .collect())
}

/// Ambil pengguna dari jawaban exchange apiamis, yang bisa berbentuk
/// `{user: {...}}` maupun terbungkus envelope `{data: {user: {...}}}`.
fn pengguna_dari_jawaban(body: &serde_json::Value) -> Option<PenggunaApiamis> {
    let calon = [
        body.get("user"),
        body.get("data").and_then(|d| d.get("user")),
        body.get("data"),
        Some(body),
    ];
    calon
        .into_iter()
        .flatten()
        .find_map(|v| serde_json::from_value::<PenggunaApiamis>(v.clone()).ok())
}

/// Hasil penukaran kode handoff ke apiamis.
pub enum HasilValidasi {
    /// Kode sah; email dan peran dari apiamis.
    Sah { email: String, roles: Vec<String> },
    /// Kode tidak sah/kedaluwarsa (apiamis menjawab 401/403/422).
    Ditolak,
    /// apiamis tidak terjangkau / menjawab tidak terduga.
    Gangguan,
}

/// Tukar kode handoff SSO ke apiamis. Kode hanya diteruskan dalam
/// permintaan ini dan tidak dicatat ke log.
pub async fn tukar_kode(konfig: &KonfigArumanis, code: &str) -> HasilValidasi {
    let klien = match reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
    {
        Ok(k) => k,
        Err(_) => return HasilValidasi::Gangguan,
    };
    let url = format!("{}/auth/handoff/exchange", konfig.base_url);
    let resp = klien
        .post(&url)
        .header("accept", "application/json")
        .json(&serde_json::json!({ "code": code }))
        .send()
        .await;
    let resp = match resp {
        Ok(r) => r,
        Err(e) => {
            tracing::warn!(error = %e.without_url(), "apiamis tidak terjangkau untuk SSO arumanis");
            return HasilValidasi::Gangguan;
        }
    };
    match resp.status().as_u16() {
        200 => match resp.json::<serde_json::Value>().await {
            Ok(body) => match pengguna_dari_jawaban(&body) {
                Some(u) if !u.email.trim().is_empty() => HasilValidasi::Sah {
                    email: u.email.trim().to_lowercase(),
                    roles: u.roles,
                },
                _ => {
                    tracing::warn!("jawaban exchange apiamis tidak memuat pengguna");
                    HasilValidasi::Gangguan
                }
            },
            Err(_) => HasilValidasi::Gangguan,
        },
        401 | 403 | 422 => HasilValidasi::Ditolak,
        kode => {
            tracing::warn!(kode, "apiamis menjawab tidak terduga untuk SSO arumanis");
            HasilValidasi::Gangguan
        }
    }
}

/// Pembatas percobaan tukar kode per kode: maks 10 per 5 menit. Di memori proses;
/// cukup untuk menahan tebakan kata sandi tanpa tabel baru.
pub struct Pembatas {
    percobaan: Mutex<HashMap<String, Vec<Instant>>>,
}

impl Default for Pembatas {
    fn default() -> Self {
        Self { percobaan: Mutex::new(HashMap::new()) }
    }
}

impl Pembatas {
    /// Catat satu percobaan; false bila sudah melewati batas.
    pub fn boleh(&self, email: &str) -> bool {
        let kini = Instant::now();
        let mut peta = self.percobaan.lock().unwrap_or_else(|e| e.into_inner());
        let daftar = peta.entry(email.trim().to_lowercase()).or_default();
        daftar.retain(|t| kini.duration_since(*t) < Duration::from_secs(300));
        if daftar.len() >= 10 {
            return false;
        }
        daftar.push(kini);
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn konfig() -> KonfigArumanis {
        KonfigArumanis {
            base_url: "http://127.0.0.1".into(),
            admin_emails: vec!["kepala@contoh.id".into()],
            editor_roles: vec!["operator".into(), "pengawas".into()],
        }
    }

    #[test]
    fn pemetaan_peran_paling_sempit() {
        let k = konfig();
        assert_eq!(petakan_peran(&k, "kepala@contoh.id", &[]), Role::Admin);
        assert_eq!(petakan_peran(&k, "KEPALA@contoh.id", &["user".into()]), Role::Admin);
        // Admin arumanis tidak otomatis admin arsgis.
        assert_eq!(petakan_peran(&k, "lain@contoh.id", &["admin".into()]), Role::Editor);
        assert_eq!(petakan_peran(&k, "a@contoh.id", &["operator".into()]), Role::Editor);
        assert_eq!(petakan_peran(&k, "a@contoh.id", &["pengawas".into()]), Role::Editor);
        assert_eq!(petakan_peran(&k, "a@contoh.id", &["user".into()]), Role::Viewer);
        assert_eq!(petakan_peran(&k, "a@contoh.id", &[]), Role::Viewer);
    }

    #[test]
    fn jawaban_exchange_peran_objek_dan_envelope() {
        // Bentuk pengawasan: roles objek {name}; ini yang membuat jalur
        // kata sandi PR #51 gagal parse dan menjawab 502.
        let body = serde_json::json!({"user": {"email": "A@Contoh.id", "roles": [{"id": 1, "name": "operator"}]}});
        let u = pengguna_dari_jawaban(&body).expect("pengguna terbaca");
        assert_eq!(u.roles, vec!["operator".to_string()]);
        let body = serde_json::json!({"data": {"user": {"email": "b@contoh.id", "roles": ["pengawas"]}}});
        let u = pengguna_dari_jawaban(&body).expect("envelope terbaca");
        assert_eq!(u.email, "b@contoh.id");
        assert!(pengguna_dari_jawaban(&serde_json::json!({"message": "x"})).is_none());
    }

    #[test]
    fn pembatas_percobaan() {
        let p = Pembatas::default();
        for _ in 0..10 {
            assert!(p.boleh("a@contoh.id"));
        }
        assert!(!p.boleh("a@contoh.id"));
        assert!(p.boleh("b@contoh.id"));
    }
}
