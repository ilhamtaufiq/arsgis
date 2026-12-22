# Panduan Desa / KPSPAM

Untuk pengelola SPAM perdesaan (KPSPAM, BUM Desa, Pokmas, unit desa)
dengan akun `kpspam`. Akun Anda terkunci ke unit tugas; Anda hanya
melihat dan mengubah data unit sendiri.

## Masuk

- Masuk lewat `/masuk` dengan akun dari Dinas. Bila halaman
  menyatakan akun belum ditugaskan unit, hubungi admin Dinas.
- Menu utama: Dasbor, KPSPAM, Neraca & Target, Interoperabilitas,
  Keluaran, Peta, Pelanggan, Operasi & Pemeliharaan, Impor data.

## Mengisi data unit

Di `/kpspam`, tab yang dipakai berkala:

1. **Ringkasan**: jaringan, aset, gangguan, dan panel perlu
   dilengkapi.
2. **SIMAMAD**: identitas sistem (kode SIMSPAM, kode Kemendagri,
   bentuk pengelola), kinerja per triwulan (SR/HU/KU terpasang dan
   mengalir, KK/jiwa, kontinuitas, pembayar), kualitas air, dan
   sumber air beserta debit musim hujan/kemarau, metode, dan tanggal
   pengukuran. Isi apa adanya; kosong berarti belum diisi.
3. **Keuangan**: tarif, baca meter, tagihan, pembayaran, kas, dan
   tunggakan unit Anda. Agregat triwulan turunan keuangan tampil di
   SIMAMAD tanpa diisi ulang.
4. **Profil**: profil pengelola, dokumen, RPAM, alokasi biaya OP,
   dan SDM.
5. **Lapangan**: unduh paket QField/QGIS untuk pendataan tanpa
   sinyal, unggah hasilnya ke staging, periksa pratinjau perbedaan,
   lalu commit. Paket berisi titik SR; jangan dibagikan ke pihak
   tanpa hak. Alur lengkap di
   [panduan QField](panduan-qfield-lapangan.md).

## Mengajukan verifikasi

1. Lengkapi SIMAMAD, peta aset, dan metadata akurasi titik (akurasi
   meter, metode, alat/aplikasi, waktu ambil, foto bercap waktu).
2. Buka tab **Verifikasi**, baca hasil validasi otomatis, perbaiki
   galat keras, lalu ajukan.
3. Bila dikembalikan (perlu perbaikan), baca catatan koreksi
   operator, perbaiki, dan ajukan lagi. Setiap putaran tercatat.
4. Sesudah Dinas menetapkan terverifikasi, data unit masuk agregat
   resmi dan dasbor publik. Berita acara verifikasi ditandatangani
   kepala desa dan ketua pengelola.

Perubahan besar sesudah terverifikasi (mis. impor lapangan) dapat
mengembalikan status ke draf; ajukan verifikasi ulang.

## Melihat keluaran unit

- **Profil sistem/desa PDF** di `/keluaran` untuk dokumen internal;
  profil publik hanya agregat terverifikasi dari `/publik`.
- **Album peta A3** per desa/kecamatan di `/keluaran`: peta vektor
  skematik tanpa basemap raster, SR hanya jumlah agregat.
- **Unduh peta PDF/PNG** di halaman Peta untuk tampilan saat ini.
  Titik SR hanya ikut bila Anda mencentangnya secara eksplisit;
  berkas itu memuat data pribadi pelanggan dan tidak boleh disebar.
- **Dasbor publik** `/publik` dapat dibuka siapa saja tanpa login;
  hanya agregat terverifikasi, tanpa nama pelanggan.

## Aturan data pribadi

Nama pelanggan, nomor HP, dan titik SR adalah data layanan internal.
Jangan mengirim daftar pelanggan atau peta bertitik SR ke grup publik
atau media sosial. Untuk keperluan publik gunakan profil publik,
album, dan dasbor publik yang sudah berupa agregat.
