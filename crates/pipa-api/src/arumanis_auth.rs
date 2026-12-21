//! Masuk dengan akun arumanis: kredensial divalidasi server-side ke apiamis
//! (`POST {ARUMANIS_API_URL}/auth/login`, kontrak yang sama dengan frontend
//! arumanis), lalu arsgis menerbitkan cookie sesinya sendiri. Kata sandi
//! arumanis tidak pernah disimpan di arsgis; akun bayangan lokal memakai
//! penanda hash yang tidak bisa dipakai masuk lewat jalur lokal.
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
struct LoginApiamis {
    user: PenggunaApiamis,
}

#[derive(Debug, Deserialize)]
struct PenggunaApiamis {
    email: String,
    #[serde(default)]
    roles: Vec<String>,
}

/// Hasil validasi kredensial ke apiamis.
pub enum HasilValidasi {
    /// Kredensial benar; email dan peran dari apiamis.
    Sah { email: String, roles: Vec<String> },
    /// Kredensial salah (apiamis menjawab 401/403/422).
    Ditolak,
    /// apiamis tidak terjangkau / menjawab tidak terduga.
    Gangguan,
}

/// Validasi email+password ke apiamis. Password hanya diteruskan dalam
/// permintaan ini, tidak disimpan dan tidak dicatat ke log.
pub async fn validasi(konfig: &KonfigArumanis, email: &str, password: &str) -> HasilValidasi {
    let klien = match reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
    {
        Ok(k) => k,
        Err(_) => return HasilValidasi::Gangguan,
    };
    let url = format!("{}/auth/login", konfig.base_url);
    let resp = klien
        .post(&url)
        .header("accept", "application/json")
        .json(&serde_json::json!({ "email": email, "password": password }))
        .send()
        .await;
    let resp = match resp {
        Ok(r) => r,
        Err(e) => {
            tracing::warn!(error = %e.without_url(), "apiamis tidak terjangkau untuk login arumanis");
            return HasilValidasi::Gangguan;
        }
    };
    match resp.status().as_u16() {
        200 => match resp.json::<LoginApiamis>().await {
            Ok(body) if body.user.email.trim().eq_ignore_ascii_case(email.trim()) => {
                HasilValidasi::Sah { email: body.user.email.trim().to_lowercase(), roles: body.user.roles }
            }
            _ => HasilValidasi::Gangguan,
        },
        401 | 403 | 422 => HasilValidasi::Ditolak,
        kode => {
            tracing::warn!(kode, "apiamis menjawab tidak terduga untuk login arumanis");
            HasilValidasi::Gangguan
        }
    }
}

/// Pembatas percobaan masuk per email: maks 10 per 5 menit. Di memori proses;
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
    fn pembatas_percobaan() {
        let p = Pembatas::default();
        for _ in 0..10 {
            assert!(p.boleh("a@contoh.id"));
        }
        assert!(!p.boleh("a@contoh.id"));
        assert!(p.boleh("b@contoh.id"));
    }
}
