# SOP Pemutakhiran dan Verifikasi Berjenjang

SOP ini untuk pemutakhiran data SPAM perdesaan di arsgis sesudah
pendataan awal: siapa mengisi, siapa memeriksa, kapan data dianggap
resmi, dan bagaimana koreksi dilakukan tanpa mengubah data existing
secara diam-diam.

## Peran

| Peran | Tugas pada SOP ini |
| --- | --- |
| `kpspam` (pengelola unit) | Mengisi dan mengajukan data unit tugasnya |
| `editor` (fasilitator/operator Dinas) | Mengisi unit yang belum punya akun pengelola, memeriksa pengajuan, mengembalikan dengan catatan atau meneruskan |
| `admin` (Dinas) | Menetapkan terverifikasi, mengelola akun dan penugasan unit, mengimpor cakupan Perumdam, mengatur target dan metadata |
| `bendahara` | Membaca agregat dan keuangan; tidak mengubah data sistem |
| `viewer`, `kepala_desa` | Melihat halaman aplikasi dan cakupan; tanpa akses data sistem internal |

Akun `kpspam` terkunci ke unit tugasnya di backend. Permintaan unit
lain ditolak; objek unit lain menjawab tidak ditemukan.

## Alur pemutakhiran berkala

1. **Isi kinerja triwulan** di tab SIMAMAD `/kpspam`: SR/HU/KU
   terpasang dan mengalir, KK/jiwa, kontinuitas, pembayar, dan
   agregat iuran/biaya O/M manual hanya untuk periode historis.
   Turunan keuangan transaksional tampil berdampingan dan tidak
   diisi ulang.
2. **Perbarui identitas dan sumber** bila berubah: kode SIMSPAM,
   kode Kemendagri, bentuk pengelola, kualitas air terakhir, debit
   sumber beserta metode dan tanggal pengukuran.
3. **Perbarui peta** lewat edit aset, impor KML/KMZ, atau paket
   lapangan QField/QGIS (tab Lapangan). Isi metadata akurasi titik:
   akurasi meter, metode, alat/aplikasi, waktu ambil, foto bercap
   waktu. Batas KAK 5 m aset utama dan 10 m SR/HU.
4. **Ajukan verifikasi** di tab Verifikasi. Sistem menjalankan
   validasi otomatis dan menampilkan galat keras serta peringatan.
5. **Pemeriksaan operator**: editor memeriksa, lalu mengembalikan
   dengan catatan koreksi per putaran (status perlu perbaikan) atau
   meneruskan ke Dinas.
6. **Penetapan Dinas**: admin menetapkan terverifikasi hanya bila
   tidak ada galat keras. Berita acara verifikasi per desa dicatat
   dan ditandatangani kepala desa serta ketua pengelola.
7. Data terverifikasi otomatis masuk agregat resmi, dasbor publik,
   profil publik, album, dan layanan OGC/WFS. Data yang belum
   terverifikasi tidak masuk keluaran publik.

## Validasi otomatis

Galat keras menghalangi penetapan terverifikasi, antara lain: kinerja
atau debit sumber belum diisi, mengalir melebihi terpasang, pembayar
melebihi sambungan, titik di luar batas desa, debit tanpa metode.

Peringatan hanya ditandai: SR melebihi jumlah KK desa referensi,
akurasi melebihi batas KAK, metadata akurasi belum diisi, poligon
batas desa belum tersedia. Peringatan dibaca pemeriksa dan dicatat
keputusannya pada catatan verifikasi.

## Koreksi sesudah terverifikasi

- Perubahan data unit berstatus diajukan/terverifikasi lewat impor
  lapangan mengembalikan status ke draf dan wajib verifikasi ulang.
- Koreksi manual sesudah terverifikasi: ajukan ulang lewat alur yang
  sama; jangan mengedit langsung tanpa pengajuan baru, karena
  keluaran publik membaca status terverifikasi.
- Setiap perubahan tercatat di riwayat (snapshot sebelum/sesudah,
  pelaku, waktu). Penghapusan kualitas air, sumber air, berita
  acara, target, dan cakupan Perumdam adalah hapus lunak beralasan.
- Data existing tidak ditulis ulang oleh migrasi; perbaikan data
  dilakukan sebagai perubahan baru yang tercatat.

## Jadwal yang disarankan

- Kinerja: setiap triwulan, paling lambat satu bulan sesudah triwulan
  berakhir.
- Kualitas air: mengikuti jadwal pemeriksaan yang berlaku; hasil
  terbaru selalu dicatat.
- Debit sumber: minimal musim hujan dan musim kemarau.
- Peta dan akurasi: setiap ada pembangunan/perubahan jaringan, atau
  peninjauan tahunan.
- Cakupan Perumdam: setiap Perumdam menerbitkan data cakupan baru;
  admin mengimpor dengan pratinjau validasi dan mencatat sumber serta
  tanggal data.

## Pemeriksaan sebelum publikasi keluaran

1. Pastikan status sistem terverifikasi dan berita acara tercatat.
2. Buka dasbor publik `/publik` tanpa login dan periksa agregatnya.
3. Unduh profil publik dan album contoh; pastikan tidak ada titik SR,
   nama pelanggan, nomor HP, atau nama pengurus.
4. Periksa metadata layer di halaman Interoperabilitas masih sesuai
   sumber, penanggung jawab, lisensi, dan atribusi.
