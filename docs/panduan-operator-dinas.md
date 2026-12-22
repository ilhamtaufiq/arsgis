# Panduan Operator Dinas

Untuk akun `editor` (operator/teknisi) dan `admin` Dinas. Panduan
desa/KPSPAM ada di [panduan-desa-kpspam.md](panduan-desa-kpspam.md);
alur lengkap di [SOP pemutakhiran dan verifikasi](sop-pemutakhiran-verifikasi.md).

## Masuk dan peran

- Masuk lewat `/masuk` (akun lokal atau SSO portal arumanis).
- `editor` mengelola aset, pelanggan, impor, SIMAMAD, pemeriksaan
  verifikasi, paket lapangan, dan keluaran semua unit; membaca
  keuangan dan profil semua unit tanpa mengubahnya.
- `admin` ditambah: menetapkan terverifikasi, mengelola pengguna dan
  penugasan unit, katalog, sinkronisasi, asumsi/target neraca,
  metadata layer, dan impor cakupan Perumdam.
- Akun hanya dibuat admin; tidak ada registrasi publik. Segera ganti
  kata sandi awal dan jangan berbagi akun.

## Pekerjaan rutin operator

1. **Unit dan akun** (admin): buat unit SPAM, buat akun `kpspam`,
   tugaskan unitnya di halaman Admin. Akun tanpa penugasan tidak
   melihat data unit mana pun.
2. **Isi data sistem yang belum punya pengelola**: tab SIMAMAD di
   `/kpspam` — identitas, kinerja triwulan, kualitas air, sumber air.
3. **Periksa verifikasi**: tab Verifikasi — baca hasil validasi
   otomatis, kembalikan dengan catatan koreksi yang spesifik atau
   teruskan ke Dinas. Admin menetapkan terverifikasi dan mencatat
   berita acara.
4. **Peta dan lapangan**: edit aset di `/peta`, impor KML/KMZ di
   `/impor`, paket QField/QGIS di tab Lapangan (lihat
   [panduan QField](panduan-qfield-lapangan.md)). Paket lapangan
   berisi titik SR; jangan kirim ke pihak tanpa hak.
5. **Neraca dan target**: `/dasbor-target` — rekap resmi hanya data
   terverifikasi; admin mengatur asumsi dan target Jakstrada/SPM
   RPJMD/RISPAM beserta sumber dan tahunnya.
6. **Interoperabilitas**: `/interoperabilitas` — ekspor SIMAMAD
   csv/xlsx, GeoPackage terverifikasi, tautan API publik dan
   OGC/WFS; admin memperbarui metadata layer.
7. **Keluaran**: `/keluaran` — profil desa/sistem PDF internal,
   album peta A3, dan layer Perumdam. Dasbor publik di `/publik`.
   Unduh peta PDF/PNG tampilan saat ini ada di halaman Peta; titik SR
   hanya bila dipilih eksplisit dan berkasnya diperlakukan sebagai
   data pribadi.

## Impor cakupan Perumdam (admin)

1. Siapkan GeoJSON FeatureCollection Polygon/MultiPolygon dari
   Perumdam; nama wilayah pada `properties.nama_wilayah` atau
   `properties.nama`. Batas 500 fitur, 200.000 titik sudut, 5 MB.
2. Di `/keluaran`, isi sumber dan tanggal data, pilih berkas, lalu
   **Pratinjau validasi**. Perbaiki galat (bukan poligon, cincin
   tidak tertutup, koordinat salah, tanpa nama) di berkas sumber.
3. **Simpan impor** sesudah pratinjau benar. Periksa layer Cakupan
   Perumdam di peta dan ringkasannya di `/publik`.
4. Wilayah yang keliru dihapus lunak dengan alasan; riwayat unggah
   tetap tercatat.

## Menjaga data pribadi

- Titik SR, nama pelanggan, nomor HP, dan nama pengurus hanya untuk
  peran berhak dan keperluan layanan.
- Keluaran publik tidak memuat data itu; jangan menambahkan tangkapan
  layar peta berisi titik SR ke dokumen publik.
- Unduhan peta dengan titik SR diberi peringatan data pribadi di
  berkasnya; simpan dan kirim hanya lewat kanal internal.

## Bila ada masalah

- Data tidak muncul di publik: periksa status verifikasi sistem;
  hanya terverifikasi yang masuk agregat resmi.
- Angka kosong: field memang belum diisi; isi di sumbernya, jangan
  mengarang angka pengganti.
- Akun kpspam tidak melihat unit: periksa penugasan unit oleh admin.
- Layanan publik dibatasi 120 permintaan per menit per IP; jawaban
  429 berarti tunggu sesaat.
