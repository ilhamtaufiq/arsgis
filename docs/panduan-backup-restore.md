# Panduan Backup dan Restore

Yang harus dibackup bukan hanya basis data. Kehilangan volume berkas
sama seriusnya dengan kehilangan tabel.

## Inventaris yang dibackup

| Aset | Isi | Cara |
| --- | --- | --- |
| PostgreSQL/PostGIS (`arsgis-db`) | Seluruh data sistem, aset, pelanggan, keuangan, verifikasi, metadata, cakupan Perumdam | `pg_dump` format custom |
| Volume `arsgis-foto` (`/data/foto`) | Foto gangguan dan foto lapangan | Arsip berkas |
| Volume `arsgis-dokumen` (`/data/dokumen`) | Dokumen profil KPSPAM | Arsip berkas |
| Volume `arsgis-basemap` (`/data/basemap`) | `basemap-cianjur.pmtiles` | Arsip berkas atau ekstrak ulang |
| Folder DEMNAS host (baca-saja) | 13 tile GeoTIFF BIG | Salinan host; dapat diunduh ulang dari Ina-Geoportal |
| Konfigurasi deploy | Variabel lingkungan tanpa nilai rahasia di dokumen; rahasia di brankas kredensial | Catatan deploy |

Jangan menulis nilai `JWT_SECRET`, kata sandi basis data, atau kunci
API ke berkas backup, tiket, dan chat.

## Jadwal yang disarankan

- `pg_dump` harian, simpan minimal 14 hari bergulir dan satu salinan
  bulanan di luar server aplikasi.
- Arsip foto dan dokumen harian mengikuti jadwal yang sama.
- Backup wajib sebelum setiap deploy yang menjalankan migrasi baru,
  sebelum impor besar, dan sebelum perubahan konfigurasi volume.
- Uji restore ke server uji minimal setiap triwulan; backup yang
  belum pernah direstore belum terbukti.

## Backup basis data

Di host yang menjalankan Compose (sesuaikan nama service/kontainer):

```bash
docker compose exec -T db pg_dump -U arsgis -d arsgis -Fc \
  > arsgis-$(date +%F-%H%M).dump
```

Periksa ukuran berkas dan catat hitung baris tabel kunci sebelum
deploy:

```bash
docker compose exec -T db psql -U arsgis -d arsgis -c "
SELECT 'networks' AS tabel, count(*) FROM networks
UNION ALL SELECT 'features', count(*) FROM features
UNION ALL SELECT 'pelanggan', count(*) FROM pelanggan
UNION ALL SELECT 'verifikasi_data', count(*) FROM verifikasi_data
UNION ALL SELECT 'cakupan_perumdam', count(*) FROM cakupan_perumdam;"
```

## Backup berkas

Arsipkan volume foto, dokumen, dan basemap dengan alat backup host
atau salin isi volume ke penyimpanan luar. Contoh pola:

```bash
docker run --rm -v arsgis-foto:/data:ro -v "$PWD":/backup alpine \
  tar czf /backup/arsgis-foto-$(date +%F).tgz -C /data .
```

Ulangi untuk `arsgis-dokumen` dan `arsgis-basemap`. Nama volume dapat
berawalan nama proyek Compose; periksa dengan `docker volume ls`.

## Restore

Restore dilakukan ke lingkungan uji dulu, bukan langsung menimpa
produksi.

1. Siapkan PostgreSQL dengan ekstensi PostGIS
   (`postgis/postgis:16-3.4` atau setara). PostgreSQL biasa tanpa
   PostGIS akan gagal pada migrasi dan restore geometri.
2. Buat basis data kosong, lalu restore:

   ```bash
   docker compose exec -T db pg_restore -U arsgis -d arsgis \
     --clean --if-exists < arsgis-YYYY-MM-DD-HHMM.dump
   ```

3. Pulihkan arsip foto, dokumen, dan basemap ke volume masing-masing.
4. Jalankan aplikasi; migrasi berjalan saat start. Periksa
   `GET /healthz`, masuk dengan akun uji per peran, buka peta,
   dasbor publik, dan satu profil.
5. Bandingkan hitung baris tabel kunci dengan catatan backup.

## Rollback deploy

- Migrasi arsgis bersifat aditif, tetapi rollback sesudah migrasi
  berjalan **tidak dilakukan membabi buta**: versi lama dapat tidak
  mengenal tabel/kolom baru, dan data yang ditulis versi baru dapat
  hilang bila basis data dikembalikan.
- Urutan aman: hentikan penulisan, backup keadaan sekarang, nilai
  apakah masalah cukup diperbaiki dengan deploy perbaikan, dan hanya
  restore backup pra-deploy bila keputusan itu disetujui penanggung
  jawab data dengan kesadaran data sesudah backup hilang.
- Simpan pasangan backup pra-deploy dan catatan hitung baris sampai
  deploy dinyatakan stabil.
