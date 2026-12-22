# Panduan Pemasangan di Server Pemda / Domain go.id

Panduan memasang arsgis di server Pemerintah Daerah dengan domain
go.id. Adopsi resmi, kepemilikan kode sumber, dan keputusan tata
kelola adalah keputusan Pemda dan kontrak; kode arsgis berlisensi
MIT dan data mengikuti kewenangan instansi terkait. Panduan ini
tidak mengubah lisensi repo.

## Prasyarat

- Server Linux dengan Docker dan Docker Compose, atau platform
  setara (mis. Coolify) yang menjalankan `docker-compose.yml` repo.
- Domain go.id dan sertifikat HTTPS untuk domain itu; aplikasi wajib
  diakses lewat HTTPS (`COOKIE_SECURE=true`).
- PostgreSQL dengan PostGIS: Compose memakai image PostGIS. Jangan
  mengganti dengan PostgreSQL biasa; migrasi awal akan gagal.
- Ruang disk untuk basis data, basemap PMTiles, foto, dokumen, dan
  tile DEMNAS bila dipakai.
- Backup terjadwal sesuai [panduan backup dan restore](panduan-backup-restore.md).

## Variabel lingkungan

Wajib diisi di platform deploy, tidak di-commit ke repo:

| Variabel | Keterangan |
| --- | --- |
| `POSTGRES_PASSWORD` | Kata sandi basis data Compose |
| `JWT_SECRET` | Rahasia sesi, acak dan panjang; ganti dari contoh apa pun |
| `ADMIN_PASSWORD` | Kata sandi admin awal; ganti sesudah masuk pertama |
| `ADMIN_USERNAME` | Nama pengguna admin awal (bawaan `admin`) |
| `COOKIE_SECURE` | `true` di belakang HTTPS |
| `DATABASE_URL` | Diisi Compose; hanya diubah pada pemasangan non-Compose |
| `ARUMANIS_API_URL`, `ARUMANIS_API_KEY`, `ARUMANIS_TOKEN`, `ARUMANIS_SYNC_MENIT` | Sinkronisasi SPM read-only dari APIAMIS bila dipakai |
| `ARSGIS_ARUMANIS_ADMIN_EMAILS`, `ARSGIS_ARUMANIS_EDITOR_ROLES` | Pemetaan peran SSO portal arumanis bila dipakai |
| `FOTO_DIR`, `DOKUMEN_DIR`, `BASEMAP_DIR`, `ARSGIS_DEMNAS_DIR` | Jalur volume di kontainer; Compose sudah mengisinya |
| `DEMNAS_HOST_DIR` | Folder tile DEMNAS di host, dipasang baca-saja |
| `PORT`, `WEB_DIST`, `RUST_LOG` | Opsional untuk pemasangan khusus |

## Volume

| Volume | Jalur kontainer | Keterangan |
| --- | --- | --- |
| `arsgis-db` | data PostgreSQL | Wajib dibackup dengan `pg_dump` |
| `arsgis-basemap` | `/data/basemap` | Berisi `basemap-cianjur.pmtiles` |
| `arsgis-foto` | `/data/foto` | Foto gangguan/lapangan; wajib agar tidak hilang saat redeploy |
| `arsgis-dokumen` | `/data/dokumen` | Dokumen profil KPSPAM; wajib agar tidak hilang saat redeploy |
| folder DEMNAS host | `/data/demnas` (baca-saja) | 13 tile GeoTIFF BIG; tanpa ini elevasi memakai cadangan dan hillshade kosong |

## Urutan pemasangan

1. Clone repo pada tag/commit yang disetujui untuk serah terima.
   Catat commit-nya di berita acara pemasangan.
2. Isi variabel lingkungan di platform deploy. Periksa tidak ada
   rahasia contoh yang tertinggal.
3. Arahkan domain go.id ke service `app` port 8080 lewat reverse
   proxy HTTPS. Port aplikasi tidak dipublikasikan langsung ke host.
4. Deploy. Migrasi basis data berjalan saat server start; periksa
   log migrasi dan `GET /healthz` harus sehat.
5. Sekali sesudah deploy pertama, muat batas desa dari terminal
   kontainer `app`:

   ```bash
   /app/pipa-api load-batas-desa /app/data/batas-desa-cianjur.geojson
   ```

6. Salin `basemap-cianjur.pmtiles` ke volume basemap dengan nama
   persis itu.
7. Bila memakai DEMNAS, pasang folder tile dan verifikasi:

   ```bash
   /app/pipa-api demnas-cek /data/demnas -6.82 107.14
   ```

   Harus membaca 13 tile dan menampilkan elevasi Kota Cianjur sekitar
   455 m. Atribusi Ina-Geoportal/BIG tampil di aplikasi.
8. Masuk sebagai admin, ganti kata sandi awal, buat akun operator dan
   kpspam beserta penugasan unitnya. Periksa peran satu per satu.
9. Periksa permukaan publik tanpa login: landing, `/publik`,
   `/api/v1/publik/agregat`, metadata, OGC/WFS. Pastikan tidak ada
   titik SR dan data pelanggan.
10. Aktifkan backup terjadwal dan uji restore ke lingkungan uji
    sebelum dinyatakan operasional.

## Urutan deploy pembaruan

1. Baca catatan rilis/PR; catat migrasi baru yang akan berjalan.
2. Backup `pg_dump` dan arsip volume; catat hitung baris tabel kunci.
3. Deploy pada jendela pemeliharaan; migrasi berjalan saat start.
4. Periksa `/healthz`, log, masuk per peran, peta, dasbor publik,
   profil, album, dan endpoint publik.
5. Bandingkan hitung baris; data existing tidak boleh berubah oleh
   migrasi aditif.
6. Simpan backup pra-deploy sampai masa pengamatan selesai.

## Rollback yang aman

Rollback sesudah migrasi berjalan tidak dilakukan membabi buta.
Hentikan penulisan, backup keadaan sekarang, utamakan deploy
perbaikan, dan restore backup pra-deploy hanya dengan persetujuan
penanggung jawab data karena data sesudah backup akan hilang. Lihat
[panduan backup dan restore](panduan-backup-restore.md).

## Keamanan pemasangan

- HTTPS di semua permukaan; jangan membuka domain publik sebelum
  `JWT_SECRET` diganti dan `COOKIE_SECURE=true`.
- Akun hanya dibuat admin; tidak ada registrasi publik.
- Endpoint publik dibatasi laju per IP; pembatas in-memory hilang
  saat restart dan tidak terbagi antar replika, jadi pertimbangkan
  pembatasan tambahan di reverse proxy untuk pemasangan multi-replika.
- Perbarui metadata layer (sumber, penanggung jawab, lisensi,
  atribusi) sesuai instansi pemilik data di server Pemda.
