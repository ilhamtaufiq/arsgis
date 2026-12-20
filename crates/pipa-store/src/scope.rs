//! Penugasan unit akun kpspam (`user_networks`) dan lookup jaringan pemilik
//! satu objek, untuk penegakan scope per unit di pipa-api.
//!
//! Konvensi scope di seluruh store: `Option<&[i64]>` berisi daftar network_id
//! yang boleh diakses. `None` berarti global (peran selain kpspam, perilaku
//! lama tidak berubah); `Some(&[])` berarti akun kpspam tanpa penugasan dan
//! tidak boleh melihat data unit mana pun.

use sqlx::Row;

use crate::{Store, StoreError};

impl Store {
    /// Penugasan unit satu pengguna: pasangan (network_id, desa_id jaringan).
    /// Desa ikut dibaca karena sebagian data (pelanggan, Pokmas, cakupan,
    /// pekerjaan) terikat ke desa unit, bukan langsung ke jaringan.
    pub async fn penugasan_pengguna(&self, user_id: i64) -> Result<Vec<(i64, Option<i64>)>, StoreError> {
        let rows = sqlx::query(
            "SELECT un.network_id, n.desa_id FROM user_networks un \
             JOIN networks n ON n.id = un.network_id \
             WHERE un.user_id = $1 ORDER BY un.network_id",
        )
        .bind(user_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.iter().map(|r| (r.get("network_id"), r.get("desa_id"))).collect())
    }

    /// network_ids semua pengguna, untuk daftar admin. Pengguna tanpa
    /// penugasan tidak muncul di hasil.
    pub async fn penugasan_semua_pengguna(&self) -> Result<Vec<(i64, Vec<i64>)>, StoreError> {
        let rows = sqlx::query(
            "SELECT user_id, array_agg(network_id ORDER BY network_id) AS network_ids \
             FROM user_networks GROUP BY user_id",
        )
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.iter().map(|r| (r.get("user_id"), r.get("network_ids"))).collect())
    }

    /// True bila semua id adalah jaringan yang ada. Daftar kosong selalu benar.
    pub async fn jaringan_semua_ada(&self, ids: &[i64]) -> Result<bool, StoreError> {
        if ids.is_empty() {
            return Ok(true);
        }
        let jumlah: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM networks WHERE id = ANY($1)")
            .bind(ids)
            .fetch_one(&self.pool)
            .await?;
        Ok(jumlah as usize == ids.len())
    }

    /// Buat pengguna beserta penugasan unitnya dalam satu transaksi.
    /// Pemanggil memastikan network_ids ada dan hanya terisi untuk peran kpspam.
    pub async fn create_user_dengan_penugasan(
        &self,
        username: &str,
        password_hash: &str,
        role: &str,
        network_ids: &[i64],
    ) -> Result<i64, StoreError> {
        let mut tx = self.pool.begin().await?;
        let id: i64 = sqlx::query_scalar(
            "INSERT INTO users (username, password_hash, role) VALUES ($1, $2, $3) RETURNING id",
        )
        .bind(username)
        .bind(password_hash)
        .bind(role)
        .fetch_one(&mut *tx)
        .await?;
        for network_id in network_ids {
            sqlx::query("INSERT INTO user_networks (user_id, network_id) VALUES ($1, $2)")
                .bind(id)
                .bind(network_id)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
        Ok(id)
    }

    /// Ubah peran/status dan/atau ganti penugasan unit dalam satu transaksi.
    /// `network_ids` None berarti penugasan tidak diubah; Some mengganti
    /// seluruh penugasan (daftar kosong mencabut semua). Mengembalikan false
    /// bila pengguna tidak ada.
    pub async fn update_user_dengan_penugasan(
        &self,
        id: i64,
        role: Option<&str>,
        active: Option<bool>,
        network_ids: Option<&[i64]>,
    ) -> Result<bool, StoreError> {
        let mut tx = self.pool.begin().await?;
        let result = sqlx::query(
            "UPDATE users SET role = COALESCE($2, role), active = COALESCE($3, active) WHERE id = $1",
        )
        .bind(id)
        .bind(role)
        .bind(active)
        .execute(&mut *tx)
        .await?;
        if result.rows_affected() == 0 {
            return Ok(false);
        }
        if let Some(ids) = network_ids {
            sqlx::query("DELETE FROM user_networks WHERE user_id = $1")
                .bind(id)
                .execute(&mut *tx)
                .await?;
            for network_id in ids {
                sqlx::query("INSERT INTO user_networks (user_id, network_id) VALUES ($1, $2)")
                    .bind(id)
                    .bind(network_id)
                    .execute(&mut *tx)
                    .await?;
            }
        }
        tx.commit().await?;
        Ok(true)
    }

    /// Jaringan pemilik satu fitur, termasuk fitur yang sudah dihapus lunak.
    /// None bila fitur tidak ada.
    pub async fn jaringan_fitur(&self, feature_id: i64) -> Result<Option<i64>, StoreError> {
        let id: Option<i64> = sqlx::query_scalar("SELECT network_id FROM features WHERE id = $1")
            .bind(feature_id)
            .fetch_optional(&self.pool)
            .await?;
        Ok(id)
    }

    /// Jaringan titik SR satu pelanggan. None bila pelanggan tidak ada.
    pub async fn jaringan_pelanggan(&self, pelanggan_id: i64) -> Result<Option<i64>, StoreError> {
        let id: Option<i64> = sqlx::query_scalar(
            "SELECT f.network_id FROM pelanggan p JOIN features f ON f.id = p.sr_feature_id WHERE p.id = $1",
        )
        .bind(pelanggan_id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(id)
    }

    /// Desa satu dusun. None bila dusun tidak ada.
    pub async fn desa_dusun(&self, dusun_id: i64) -> Result<Option<i64>, StoreError> {
        let id: Option<i64> = sqlx::query_scalar("SELECT desa_id FROM dusun WHERE id = $1")
            .bind(dusun_id)
            .fetch_optional(&self.pool)
            .await?;
        Ok(id)
    }

    /// Jaringan aset pemilik satu jadwal perawatan. None bila jadwal tidak ada.
    pub async fn jaringan_jadwal(&self, jadwal_id: i64) -> Result<Option<i64>, StoreError> {
        let id: Option<i64> = sqlx::query_scalar(
            "SELECT f.network_id FROM jadwal_perawatan j JOIN features f ON f.id = j.feature_id WHERE j.id = $1",
        )
        .bind(jadwal_id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(id)
    }

    /// Desa satu pekerjaan. Luar None berarti pekerjaan tidak ada/tidak aktif;
    /// dalam None berarti pekerjaan aktif tanpa desa tercatat.
    pub async fn desa_pekerjaan(&self, pekerjaan_id: i64) -> Result<Option<Option<i64>>, StoreError> {
        let row = sqlx::query("SELECT desa_id FROM ref_pekerjaan WHERE id = $1 AND aktif")
            .bind(pekerjaan_id)
            .fetch_optional(&self.pool)
            .await?;
        Ok(row.map(|r| r.get("desa_id")))
    }
}

#[cfg(test)]
mod tests {
    use sqlx::PgPool;

    use pipa_core::Bbox;

    use crate::{FilterPelanggan, Store};

    /// Penugasan kpspam dan saringan lintas unit pada daftar pelanggan, SR,
    /// fitur bbox, aset terhapus, dan impor. Butuh PostgreSQL + PostGIS:
    /// `cargo test -p pipa-store -- --ignored`
    #[ignore = "butuh database PostgreSQL"]
    #[sqlx::test(migrator = "crate::MIGRATOR")]
    async fn scope_kpspam_menyaring_unit_lain(pool: PgPool) {
        let store = Store::from_pool(pool.clone());
        let unit_a: i64 = sqlx::query_scalar("INSERT INTO networks (nama) VALUES ('Unit A') RETURNING id")
            .fetch_one(&pool)
            .await
            .unwrap();
        let unit_b: i64 = sqlx::query_scalar("INSERT INTO networks (nama) VALUES ('Unit B') RETURNING id")
            .fetch_one(&pool)
            .await
            .unwrap();

        // Akun kpspam hanya ditugaskan unit A; peran kpspam lolos CHECK migrasi 0029.
        let user_id = store
            .create_user_dengan_penugasan("kpspam-a", "x", "kpspam", &[unit_a])
            .await
            .unwrap();
        assert_eq!(store.penugasan_pengguna(user_id).await.unwrap(), vec![(unit_a, None)]);
        assert!(store.jaringan_semua_ada(&[unit_a, unit_b]).await.unwrap());
        assert!(!store.jaringan_semua_ada(&[unit_a, 999_999]).await.unwrap());

        // SR + pelanggan di kedua unit.
        for (unit, nama) in [(unit_a, "Pelanggan A"), (unit_b, "Pelanggan B")] {
            let sr: i64 = sqlx::query_scalar(
                "INSERT INTO features (network_id, feature_type, geom) \
                 VALUES ($1, 'sr', ST_SetSRID(ST_MakePoint(107.1, -6.8), 4326)) RETURNING id",
            )
            .bind(unit)
            .fetch_one(&pool)
            .await
            .unwrap();
            sqlx::query(
                "INSERT INTO pelanggan (nama, golongan_tarif, sr_feature_id) VALUES ($1, 'sosial', $2)",
            )
            .bind(nama)
            .bind(sr)
            .execute(&pool)
            .await
            .unwrap();
            sqlx::query(
                "INSERT INTO import_batches (nama_file, status, network_id, laporan, dibuat_oleh) \
                 VALUES ('impor.kml', 'committed', $1, '{}'::jsonb, 'uji')",
            )
            .bind(unit)
            .execute(&pool)
            .await
            .unwrap();
        }
        // Aset terhapus di kedua unit.
        sqlx::query(
            "INSERT INTO features (network_id, feature_type, geom, deleted_at) \
             VALUES ($1, 'valve', ST_SetSRID(ST_MakePoint(107.1, -6.8), 4326), now()), \
                    ($2, 'valve', ST_SetSRID(ST_MakePoint(107.1, -6.8), 4326), now())",
        )
        .bind(unit_a)
        .bind(unit_b)
        .execute(&pool)
        .await
        .unwrap();

        let scope = [unit_a];
        let filter = FilterPelanggan { limit: 10, network_ids: Some(scope.to_vec()), ..Default::default() };
        let pelanggan = store.list_pelanggan(&filter).await.unwrap();
        assert_eq!(pelanggan.len(), 1);
        assert_eq!(pelanggan[0].nama, "Pelanggan A");
        // Global (None) tetap melihat keduanya: perilaku peran lama tidak berubah.
        let semua = FilterPelanggan { limit: 10, ..Default::default() };
        assert_eq!(store.list_pelanggan(&semua).await.unwrap().len(), 2);
        // Tanpa penugasan: daftar kosong.
        let kosong = FilterPelanggan { limit: 10, network_ids: Some(vec![]), ..Default::default() };
        assert!(store.list_pelanggan(&kosong).await.unwrap().is_empty());

        assert_eq!(store.list_sr(None, None, None, Some(&scope)).await.unwrap().len(), 1);

        let bbox = Bbox::parse("107.0,-6.9,107.2,-6.7").unwrap();
        let fitur = store.features_in_bbox(None, bbox, None, Some(&scope)).await.unwrap();
        assert!(fitur.iter().all(|f| f.network_id == unit_a));
        assert_eq!(fitur.len(), 1);

        let (terhapus, total) = store.daftar_terhapus(10, 0, Some(&scope)).await.unwrap();
        assert_eq!((terhapus.len(), total), (1, 1));
        assert_eq!(terhapus[0].network_id, unit_a);

        let impor = store.list_imports(10, Some(&scope)).await.unwrap();
        assert_eq!(impor.len(), 1);
        assert_eq!(impor[0].network_id, Some(unit_a));
        assert_eq!(store.recent_imports(10, Some(&scope)).await.unwrap().len(), 1);

        // Pencabutan penugasan langsung mengosongkan scope.
        store
            .update_user_dengan_penugasan(user_id, None, None, Some(&[]))
            .await
            .unwrap();
        assert!(store.penugasan_pengguna(user_id).await.unwrap().is_empty());
    }
}
