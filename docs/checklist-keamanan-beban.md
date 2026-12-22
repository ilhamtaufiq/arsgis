# Checklist Uji Keamanan dan Beban Dasar

Checklist ini untuk uji dasar sebelum operasional. Ia bukan pengganti
uji penetrasi profesional. Jalankan di lingkungan uji; jangan
menyerang produksi tanpa izin tertulis dan jendela uji.

## Keamanan fungsional

- [ ] Tanpa login hanya landing, `/publik`, detail desa, GeoJSON aset
      non-SR, dan endpoint publik agregat/metadata/OGC/WFS yang terbuka.
- [ ] Endpoint internal tanpa sesi menjawab 401; peran tanpa izin
      menjawab 403; objek unit lain untuk kpspam menjawab 404.
- [ ] Permintaan layer `sr`/`pelanggan` ke OGC/WFS ditolak; ekspor
      GeoPackage dan album tidak memuat titik SR.
- [ ] Agregat publik, profil publik, dan album tidak memuat nama
      pelanggan, nomor HP, NIK, dan nama pengurus (periksa isi berkas,
      bukan hanya tampilan).
- [ ] Impor Perumdam ditolak untuk non-admin; geometri bukan
      Polygon/MultiPolygon, cincin tidak tertutup, koordinat di luar
      WGS84, tanpa nama wilayah, > 500 fitur, > 200.000 titik, dan
      > 5 MB ditolak dengan pesan jelas.
- [ ] Unduh peta ditolak untuk viewer/kepala desa/bendahara/tanpa
      login; titik SR hanya dengan pilihan eksplisit peran berhak.
- [ ] Kata sandi awal admin diganti; `JWT_SECRET` bukan contoh;
      `COOKIE_SECURE=true` dan HTTPS aktif.
- [ ] Header keamanan tampil pada respons; cookie sesi tidak dapat
      dibaca JavaScript halaman.
- [ ] Endpoint publik menjawab 429 sesudah 120 permintaan/menit/IP.
- [ ] Unggahan berkas besar dan format salah ditolak tanpa membuat
      server tidak responsif.
- [ ] Rahasia tidak muncul di log, berkas ekspor, tangkapan layar,
      dan dokumen serah terima.

## Uji beban dan skala dasar

Skenario acuan KAK: sekitar 46.700 SR, 179 desa sasaran, dan ±343
sistem. Uji berikut membedakan yang sudah terbukti lokal dari yang
wajib diuji pada PostGIS dan server tujuan.

### Sudah diuji lokal di VM pengembangan (22 Desember 2026)

Uji sintesis di `pipa-core` (bukan PostGIS produksi, bukan data
nyata): 467 sistem sintesis x 100 SR = 46.700 SR terpasang, 90
mengalir per sistem, tersebar 179 desa dan 25 kecamatan.

```bash
cargo test --release -p pipa-core skala_46700 -- --nocapture
```

Hasil sebenarnya pada VM pengembangan (4 CPU, RAM 8 GB, Linux):

- Agregat publik 467 sistem: **518 µs**; total terpasang 46.700 dan
  mengalir 42.030 terverifikasi oleh asersi test.
- Ekspor csv 46.700 baris: **859 ms**, berkas 4.555.073 byte,
  46.701 baris termasuk kepala tabel.

Batasnya: uji ini hanya membuktikan logika agregat dan serialisasi
csv pada volume itu di memori satu proses. Ia tidak membuktikan
kinerja query PostGIS, render peta, jaringan, banyak pengguna
bersamaan, atau server Pemda.

### Wajib diuji pada lingkungan tujuan

- [ ] Muat data uji mendekati 46.700 SR dan ±343 sistem ke PostGIS
      uji; catat waktu agregat publik, dasbor target, ekspor SIMAMAD,
      GeoPackage, album kecamatan terbesar, dan profil.
- [ ] Buka peta pada zoom kabupaten dan desa; fitur dimuat per bbox
      dan tidak memuat seluruh kabupaten sekaligus.
- [ ] Uji 10, 25, dan 50 pengguna bersamaan membaca dasbor publik
      dan peta; catat latensi p95 dan galat.
- [ ] Uji unggah paket lapangan dan GeoJSON Perumdam mendekati batas
      ukuran; server tetap responsif dan penolakan jelas.
- [ ] Uji restart aplikasi: sesi, pembatas laju, dan data tetap
      konsisten; `/healthz` pulih.
- [ ] Catat CPU, RAM, disk, dan ukuran basis data selama uji;
      tetapkan ambang lulus tertulis sebelum operasional.

## Pencatatan hasil

Untuk setiap uji catat: tanggal, penguji, versi/commit, lingkungan
(spesifikasi server dan basis data), volume data, perintah atau
langkah, hasil angka sebenarnya, dan keputusan. Klaim kapasitas
hanya boleh memakai angka dari lingkungan yang benar-benar diuji.
