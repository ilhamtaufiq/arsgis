//! Pemeriksaan izin per endpoint. Handler yang butuh izin menulis `Diizinkan<Syarat>` sebagai parameter,
//! sehingga peran diperiksa sebelum handler berjalan dan tidak bisa terlewat. Matriks izin ada di
//! `pipa_core::Role::punya`; file ini hanya menghubungkannya ke permintaan HTTP.
//!
//! Scope unit akun kpspam: peran, status aktif, dan penugasan unit dibaca dari
//! database pada setiap permintaan (bukan dari klaim JWT), sehingga pencabutan
//! penugasan, perubahan peran, dan penonaktifan langsung berlaku tanpa menunggu
//! token kedaluwarsa. JWT hanya membuktikan identitas (username).
//!
//! Pilihan status lintas unit, konsisten di semua handler:
//! - Unit/desa tujuan yang disebut eksplisit di permintaan (path/query/body)
//!   tetapi bukan unit/desa tugas: 403, sama seperti penolakan izin lain.
//! - Objek per id (aset, pelanggan, batch impor, gangguan, foto, simulasi,
//!   jadwal, dusun) milik unit lain: 404, seolah tidak ditemukan, supaya
//!   keberadaannya tidak bocor.
//! - Daftar dan agregat: tersaring ke unit tugas; akun tanpa penugasan
//!   menerima daftar kosong.

use std::marker::PhantomData;

use axum::{
    extract::FromRequestParts,
    http::{request::Parts, StatusCode},
};
use pipa_core::{Izin, Role};

use crate::{
    auth::{session_cookie, verify_token, CurrentUser},
    ApiError, AppState,
};

/// Izin yang dibutuhkan satu endpoint. Diwujudkan sebagai tipe kosong supaya bisa dipakai di signature handler.
pub trait Syarat {
    const IZIN: Izin;
}

/// Batas akses satu pengguna yang sudah login.
///
/// `network_ids`/`desa_ids` None berarti global (semua peran selain kpspam,
/// perilaku lama tidak berubah). Untuk kpspam keduanya Some: daftar unit tugas
/// dan desa unit-unit itu, bisa kosong bila belum ditugaskan.
#[derive(Debug, Clone, PartialEq)]
pub struct Scope {
    pub user: CurrentUser,
    pub network_ids: Option<Vec<i64>>,
    pub desa_ids: Option<Vec<i64>>,
}

impl Scope {
    /// Scope global untuk peran selain kpspam.
    pub fn global(user: CurrentUser) -> Self {
        Self { user, network_ids: None, desa_ids: None }
    }

    /// Scope kpspam dari penugasan (network_id, desa_id) hasil baca database.
    pub fn kpspam(user: CurrentUser, penugasan: Vec<(i64, Option<i64>)>) -> Self {
        let network_ids: Vec<i64> = penugasan.iter().map(|(id, _)| *id).collect();
        let mut desa_ids: Vec<i64> = penugasan.iter().filter_map(|(_, desa)| *desa).collect();
        desa_ids.sort_unstable();
        desa_ids.dedup();
        Self { user, network_ids: Some(network_ids), desa_ids: Some(desa_ids) }
    }

    /// True untuk akun kpspam (terbatas per unit), termasuk yang belum ditugaskan.
    pub fn terbatas(&self) -> bool {
        self.network_ids.is_some()
    }

    pub fn boleh_network(&self, network_id: i64) -> bool {
        match &self.network_ids {
            None => true,
            Some(ids) => ids.contains(&network_id),
        }
    }

    pub fn boleh_desa(&self, desa_id: i64) -> bool {
        match &self.desa_ids {
            None => true,
            Some(ids) => ids.contains(&desa_id),
        }
    }

    /// Daftar unit untuk filter SQL store; None berarti global.
    pub fn network_scope(&self) -> Option<&[i64]> {
        self.network_ids.as_deref()
    }

    /// Daftar desa untuk filter SQL store; None berarti global.
    pub fn desa_scope(&self) -> Option<&[i64]> {
        self.desa_ids.as_deref()
    }

    /// 403 bila unit tujuan eksplisit bukan unit tugas akun kpspam.
    pub fn wajib_network(&self, network_id: i64) -> Result<(), ApiError> {
        if self.boleh_network(network_id) {
            Ok(())
        } else {
            Err(ApiError(StatusCode::FORBIDDEN, "unit ini bukan unit tugas akun ini".into()))
        }
    }

    /// 403 bila desa tujuan eksplisit bukan desa unit tugas akun kpspam.
    pub fn wajib_desa(&self, desa_id: i64) -> Result<(), ApiError> {
        if self.boleh_desa(desa_id) {
            Ok(())
        } else {
            Err(ApiError(StatusCode::FORBIDDEN, "desa ini bukan desa unit tugas akun ini".into()))
        }
    }

    /// 404 bila objek per id milik unit lain (atau tidak ada), supaya
    /// keberadaan objek unit lain tidak bocor. `pesan` sama dengan pesan
    /// tidak ditemukan endpoint tersebut.
    pub fn wajib_objek_network(&self, network_id: Option<i64>, pesan: &str) -> Result<i64, ApiError> {
        match network_id {
            Some(id) if self.boleh_network(id) => Ok(id),
            _ => Err(ApiError(StatusCode::NOT_FOUND, pesan.into())),
        }
    }
}

/// Baca peran, status aktif, dan penugasan pengguna dari database.
/// Pengguna yang sudah dihapus atau dinonaktifkan ditolak 401 walaupun
/// tokennya masih berlaku.
pub async fn muat_scope(state: &AppState, token_user: &CurrentUser) -> Result<Scope, ApiError> {
    let row = state
        .store
        .find_user(&token_user.username)
        .await?
        .filter(|u| u.active)
        .ok_or_else(ApiError::unauthorized)?;
    let role = Role::parse(&row.role)
        .map_err(|e| ApiError(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    let user = CurrentUser { username: row.username, role };
    if role == Role::Kpspam {
        let penugasan = state.store.penugasan_pengguna(row.id).await?;
        Ok(Scope::kpspam(user, penugasan))
    } else {
        Ok(Scope::global(user))
    }
}

/// Scope untuk handler publik yang menerima pengunjung tanpa login.
/// Tanpa login: None. Login: scope segar dari database.
pub async fn scope_opsional(
    state: &AppState,
    user: Option<CurrentUser>,
) -> Result<Option<Scope>, ApiError> {
    match user {
        None => Ok(None),
        Some(u) => Ok(Some(muat_scope(state, &u).await?)),
    }
}

/// Pengguna dari cookie sesi beserta scope segarnya. Tanpa sesi: 401.
pub async fn scope_dari_parts(parts: &Parts, state: &AppState) -> Result<Scope, ApiError> {
    let token_user = session_cookie(parts)
        .and_then(|t| verify_token(t, &state.jwt_secret))
        .ok_or_else(ApiError::unauthorized)?;
    muat_scope(state, &token_user).await
}

/// Pengguna yang sudah login dan punya izin `S`, beserta scope unitnya.
/// Tanpa login: 401. Login tapi tanpa izin: 403.
pub struct Diizinkan<S: Syarat> {
    pub user: CurrentUser,
    pub scope: Scope,
    _syarat: PhantomData<S>,
}

#[derive(Debug, PartialEq)]
pub enum Penolakan {
    TanpaSesi,
    TanpaIzin,
}

/// Inti pemeriksaan izin dari token saja, dipisah supaya bisa diuji tanpa
/// database. Extractor di bawah memeriksa ulang peran dari database.
pub fn periksa_izin(token: Option<&str>, secret: &[u8], izin: Izin) -> Result<CurrentUser, Penolakan> {
    let user = token.and_then(|t| verify_token(t, secret)).ok_or(Penolakan::TanpaSesi)?;
    if user.role.punya(izin) {
        Ok(user)
    } else {
        Err(Penolakan::TanpaIzin)
    }
}

impl<S: Syarat> FromRequestParts<AppState> for Diizinkan<S> {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Self::Rejection> {
        let scope = scope_dari_parts(parts, state).await?;
        if !scope.user.role.punya(S::IZIN) {
            return Err(ApiError(
                StatusCode::FORBIDDEN,
                "peran ini tidak punya izin untuk tindakan ini".into(),
            ));
        }
        Ok(Self { user: scope.user.clone(), scope, _syarat: PhantomData })
    }
}

macro_rules! syarat {
    ($($(#[$doc:meta])* $nama:ident => $izin:ident),* $(,)?) => {
        $(
            $(#[$doc])*
            pub struct $nama;
            impl Syarat for $nama {
                const IZIN: Izin = Izin::$izin;
            }
        )*
    };
}

syarat! {
    /// Membaca data pelanggan dan riwayatnya.
    PelangganBaca => BacaDataPelanggan,
    /// Mengubah pelanggan dan menghubungkan SR ke dusun.
    PelangganKelola => KelolaPelanggan,
    /// Mengubah aset, impor, koreksi Pokmas, dan dusun.
    DataKelola => KelolaData,
    /// Membaca nama pengurus Pokmas dan riwayat koreksinya.
    NamaPokmasBaca => BacaNamaPokmas,
    /// Membaca ringkasan cakupan per dusun dan desa.
    CakupanBaca => BacaCakupan,
    /// Membaca keuangan KPSPAM (editor dan bendahara baca-saja).
    KeuanganBaca => BacaKeuangan,
    /// Mengubah keuangan KPSPAM (hanya kpspam unit tugas dan admin).
    KeuanganKelola => KelolaKeuangan,
    /// Membaca profil KPSPAM (editor baca-saja; bendahara tanpa akses).
    ProfilBaca => BacaProfil,
    /// Mengubah profil KPSPAM (hanya kpspam unit tugas dan admin).
    ProfilKelola => KelolaProfil,
    /// Membaca model SIMAMAD dan kinerja periodik (bendahara baca-saja).
    SimamadBaca => BacaSimamad,
    /// Mengubah model SIMAMAD (editor/admin semua unit, kpspam unit tugas).
    SimamadKelola => KelolaSimamad,
    /// Membaca verifikasi berjenjang (bendahara baca-saja).
    VerifikasiBaca => BacaVerifikasi,
    /// Transisi dan isian verifikasi; peran per aksi di pipa-core.
    VerifikasiKelola => KelolaVerifikasi,
    /// Paket lapangan QField/QGIS (berisi titik SR): unduh paket,
    /// unggah hasil ke staging, commit. Editor/admin semua unit,
    /// kpspam unit tugas; bendahara/viewer/kepala desa tanpa akses.
    LapanganKelola => KelolaLapangan,
    /// Membaca neraca air dan dasbor target internal (agregat per
    /// sistem/desa/kecamatan; bendahara baca-saja, kpspam unit tugas).
    NeracaBaca => BacaNeraca,
    /// Mengatur asumsi neraca dan target capaian (hanya admin).
    TargetNeracaKelola => KelolaTargetNeraca,
    /// Ekspor GeoPackage layer terverifikasi tanpa titik SR
    /// (editor/admin semua unit, kpspam unit tugas; bendahara,
    /// viewer, kepala desa tanpa akses).
    EksporGeospasialBaca => EksporGeospasial,
    /// Mengubah metadata per layer (hanya admin).
    MetadataLayerKelola => KelolaMetadataLayer,
    /// Mengimpor dan menghapus lunak layer cakupan Perumdam (hanya admin).
    PerumdamKelola => KelolaPerumdam,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::issue_token;
    use pipa_core::Role;

    const SECRET: &[u8] = b"uji-rahasia-yang-cukup-panjang-untuk-test";

    fn token(role: Role) -> String {
        issue_token("uji", role, SECRET).unwrap()
    }

    #[test]
    fn tanpa_sesi_ditolak_sebagai_tanpa_sesi() {
        assert_eq!(periksa_izin(None, SECRET, Izin::BacaCakupan), Err(Penolakan::TanpaSesi));
        assert_eq!(periksa_izin(Some("bukan-token"), SECRET, Izin::BacaCakupan), Err(Penolakan::TanpaSesi));
    }

    #[test]
    fn kepala_desa_dan_viewer_hanya_lolos_cakupan() {
        for role in [Role::KepalaDesa, Role::Viewer] {
            let t = token(role);
            assert!(periksa_izin(Some(&t), SECRET, Izin::BacaCakupan).is_ok(), "{role:?}");
            assert_eq!(periksa_izin(Some(&t), SECRET, Izin::BacaDataPelanggan), Err(Penolakan::TanpaIzin));
            assert_eq!(periksa_izin(Some(&t), SECRET, Izin::KelolaPelanggan), Err(Penolakan::TanpaIzin));
            assert_eq!(periksa_izin(Some(&t), SECRET, Izin::KelolaData), Err(Penolakan::TanpaIzin));
        }
    }

    #[test]
    fn bendahara_membaca_pelanggan_tapi_tidak_mengubah() {
        let t = token(Role::Bendahara);
        assert!(periksa_izin(Some(&t), SECRET, Izin::BacaDataPelanggan).is_ok());
        assert_eq!(periksa_izin(Some(&t), SECRET, Izin::KelolaPelanggan), Err(Penolakan::TanpaIzin));
        assert_eq!(periksa_izin(Some(&t), SECRET, Izin::KelolaData), Err(Penolakan::TanpaIzin));
        assert_eq!(periksa_izin(Some(&t), SECRET, Izin::BacaNamaPokmas), Err(Penolakan::TanpaIzin));
    }

    #[test]
    fn operator_dan_admin_sesuai_matriks() {
        let op = token(Role::Editor);
        assert!(periksa_izin(Some(&op), SECRET, Izin::KelolaPelanggan).is_ok());
        assert!(periksa_izin(Some(&op), SECRET, Izin::KelolaData).is_ok());
        assert_eq!(periksa_izin(Some(&op), SECRET, Izin::KelolaPengguna), Err(Penolakan::TanpaIzin));
        let admin = token(Role::Admin);
        assert!(periksa_izin(Some(&admin), SECRET, Izin::KelolaPengguna).is_ok());
    }

    #[test]
    fn kpspam_lolos_izin_editor_tapi_tidak_kelola_pengguna() {
        let t = token(Role::Kpspam);
        for izin in [Izin::BacaDataPelanggan, Izin::KelolaPelanggan, Izin::KelolaData, Izin::BacaNamaPokmas, Izin::BacaCakupan] {
            assert!(periksa_izin(Some(&t), SECRET, izin).is_ok(), "{izin:?}");
        }
        assert_eq!(periksa_izin(Some(&t), SECRET, Izin::KelolaPengguna), Err(Penolakan::TanpaIzin));
    }

    fn pengguna(role: Role) -> CurrentUser {
        CurrentUser { username: "uji".into(), role }
    }

    #[test]
    fn scope_global_boleh_semua_unit_dan_desa() {
        let scope = Scope::global(pengguna(Role::Editor));
        assert!(!scope.terbatas());
        assert!(scope.boleh_network(999));
        assert!(scope.boleh_desa(999));
        assert_eq!(scope.network_scope(), None);
        assert_eq!(scope.wajib_objek_network(Some(999), "x").unwrap(), 999);
    }

    #[test]
    fn scope_kpspam_hanya_unit_dan_desa_tugas() {
        // Dua unit di desa yang sama dan satu unit tanpa desa tercatat.
        let scope = Scope::kpspam(pengguna(Role::Kpspam), vec![(3, Some(10)), (5, Some(10)), (7, None)]);
        assert!(scope.terbatas());
        assert!(scope.boleh_network(3) && scope.boleh_network(5) && scope.boleh_network(7));
        assert!(!scope.boleh_network(4));
        assert!(scope.boleh_desa(10));
        assert!(!scope.boleh_desa(11));
        assert_eq!(scope.desa_scope(), Some(&[10][..]));
        // Unit/desa eksplisit lintas tugas: 403.
        assert_eq!(scope.wajib_network(4).unwrap_err().0, StatusCode::FORBIDDEN);
        assert_eq!(scope.wajib_desa(11).unwrap_err().0, StatusCode::FORBIDDEN);
        assert!(scope.wajib_network(3).is_ok());
        // Objek unit lain dan objek tidak ada sama-sama 404.
        assert_eq!(scope.wajib_objek_network(Some(4), "tidak ditemukan").unwrap_err().0, StatusCode::NOT_FOUND);
        assert_eq!(scope.wajib_objek_network(None, "tidak ditemukan").unwrap_err().0, StatusCode::NOT_FOUND);
        assert_eq!(scope.wajib_objek_network(Some(5), "tidak ditemukan").unwrap(), 5);
    }

    #[test]
    fn scope_kpspam_tanpa_penugasan_tidak_boleh_apa_pun() {
        let scope = Scope::kpspam(pengguna(Role::Kpspam), vec![]);
        assert!(scope.terbatas());
        assert!(!scope.boleh_network(1));
        assert!(!scope.boleh_desa(1));
        assert_eq!(scope.network_scope(), Some(&[][..]));
    }

    /// Lewat extractor sungguhan dengan pool malas ke port mati: tanpa sesi
    /// ditolak 401 sebelum database, sedangkan token valid gagal tertutup
    /// (500) karena peran dan penugasan wajib dibaca dari database.
    #[tokio::test]
    async fn extractor_tanpa_sesi_401_dan_token_valid_butuh_database() {
        use axum::extract::FromRequestParts;
        use axum::http::{header::COOKIE, Request, StatusCode};

        use crate::auth::COOKIE_NAME;
        use crate::sync::{SyncConfig, Syncer};

        let store = pipa_store::Store::connect_lazy("postgres://uji@127.0.0.1:1/uji").unwrap();
        let syncer = Syncer::new(
            store.clone(),
            SyncConfig { base_url: "http://127.0.0.1:1".into(), token: None, api_key: None, interval_menit: 0 },
        );
        let state = AppState { store, syncer, jwt_secret: SECRET.to_vec(), cookie_secure: false, foto_dir: std::env::temp_dir(), dokumen_dir: std::env::temp_dir(), demnas: std::sync::Arc::new(crate::demnas::Demnas::buka(&std::env::temp_dir().join("arsgis-demnas-uji-tidak-ada"))), arumanis: crate::arumanis_auth::KonfigArumanis::dari_env(), pembatas_login: std::sync::Arc::new(crate::arumanis_auth::Pembatas::default()), pembatas_publik: std::sync::Arc::new(pipa_core::interop::PembatasLaju::default()) };

        async fn kode<S: Syarat>(state: &AppState, token: Option<String>) -> Option<StatusCode>
        where
            Diizinkan<S>: FromRequestParts<AppState, Rejection = ApiError>,
        {
            let mut req = Request::builder();
            if let Some(t) = token {
                req = req.header(COOKIE, format!("{COOKIE_NAME}={t}"));
            }
            let (mut parts, _) = req.body(()).unwrap().into_parts();
            match Diizinkan::<S>::from_request_parts(&mut parts, state).await {
                Ok(_) => None,
                Err(ApiError(code, _)) => Some(code),
            }
        }

        assert_eq!(kode::<PelangganBaca>(&state, None).await, Some(StatusCode::UNAUTHORIZED));
        assert_eq!(kode::<PelangganBaca>(&state, Some("bukan-token".into())).await, Some(StatusCode::UNAUTHORIZED));
        // Token valid tidak cukup: database tidak terjangkau berarti gagal tertutup, bukan lolos.
        assert_eq!(
            kode::<PelangganBaca>(&state, Some(token(Role::Kpspam))).await,
            Some(StatusCode::INTERNAL_SERVER_ERROR)
        );
    }

    #[test]
    fn token_dengan_rahasia_lain_ditolak() {
        let t = token(Role::Admin);
        assert_eq!(
            periksa_izin(Some(&t), b"rahasia-lain-yang-juga-cukup-panjang-sekali", Izin::BacaCakupan),
            Err(Penolakan::TanpaSesi)
        );
    }
}
