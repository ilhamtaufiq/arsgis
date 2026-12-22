# Panduan Lapangan Offline QField/QGIS

Dokumen ini menjelaskan alur pendataan dan pemutakhiran data SPAM
perdesaan tanpa sinyal memakai paket lapangan arsgis (penyesuaian KAK
Database SPAM Perdesaan 2027 tahap 3; acuan Komponen A butir 4 dan
Komponen C), melalui dua jalur: QFieldCloud dan transfer berkas
manual. Jalur manual selalu tersedia, termasuk setelah langganan
QFieldCloud berakhir, karena paketnya adalah GeoPackage terbuka yang
dapat dibuka QGIS dan QField tanpa layanan berbayar.

## Ringkasan alur

1. Operator/editor, admin, atau akun KPSPAM mengunduh paket lapangan
   satu unit dari tab **Lapangan** di halaman `/kpspam`
   (GeoPackage `.gpkg`, atau GeoJSON bila diperlukan).
2. Petugas membuka paket di QField (ponsel/tablet) dan bekerja tanpa
   sinyal: memeriksa titik dan garis existing, menambah aset/SR/HU
   baru, mengoreksi atribut dan posisi, mencatat akurasi GNSS dan
   foto geotag.
3. Hasil lapangan dikembalikan ke arsgis: diunggah sebagai berkas
   `.gpkg`/`.geojson` di tab Lapangan (jalur manual), atau disinkronkan
   lewat QFieldCloud lalu berkas GeoPackage hasil sinkronisasi diunduh
   dari QFieldCloud dan diunggah dengan cara yang sama.
4. arsgis mengklasifikasikan setiap baris terhadap data server
   (baru, berubah, duplikat, konflik, tidak berubah) dan menampilkan
   pratinjau. Data existing belum berubah pada tahap ini (staging).
5. Pengguna berwenang memeriksa pratinjau lalu **commit**. Hanya baris
   baru dan berubah yang diterapkan; duplikat dan konflik dilewati dan
   dilaporkan. Perubahan yang diterapkan pada unit yang status
   verifikasinya diajukan/terverifikasi mengembalikan status ke draf
   (perlu verifikasi ulang berjenjang tahap 2), tercatat di riwayat
   verifikasi sebagai aksi impor lapangan.
6. Data diajukan ulang melalui alur verifikasi berjenjang
   desa/KPSPAM → fasilitator/operator → Dinas.

## Isi paket lapangan

Paket dibuat per unit SPAM/desa dan berisi layer berikut (GeoPackage;
GeoJSON satu berkas dengan properti `layer` yang sama):

| Layer | Isi | Boleh diubah di lapangan |
|---|---|---|
| `aset` | Titik aset selain SR dan hidran umum (reservoir, bronkaptering, BPT, menara air, intake, pompa, meter induk, valve, tapping, mata air, sumur bor) | Ya |
| `pipa` | Jaringan pipa (garis; di GeoPackage bertipe MultiLineString) | Ya |
| `sr` | Titik sambungan rumah | Ya |
| `hidran_umum` | Titik hidran umum | Ya |
| `batas_desa` | Poligon batas desa unit | Tidak, acuan baca-saja; perubahan layer ini diabaikan saat impor |
| `info_paket` | Keterangan paket: unit, desa, kecamatan, kode SIMSPAM, kode Kemendagri desa, status verifikasi saat ekspor, waktu dan pengunduh paket | Tidak |

Atribut setiap fitur mengikuti model aset dan metadata akurasi yang
sudah ada, antara lain `nama`, `diameter_mm`, `material`, `kondisi`,
`status`, `kapasitas_m3`, `debit_lps`, `fungsi` pipa, atribut pompa
dan sumur bor, serta `akurasi_m`, `metode_akurasi`, `alat_aplikasi`,
`waktu_ambil`, `foto_ref`, `foto_baru`, `foto_bercap_waktu`,
`catatan_lapangan`, dan `batas_akurasi_m` (acuan batas KAK: 5 m untuk
aset utama, 10 m untuk SR/HU; tepat di batas masih memenuhi).

Tiga atribut tidak boleh diubah petugas:

- `arsgis_id` dan `kode_aset`: identitas fitur di server. Kosongkan
  (biarkan kosong) untuk fitur baru.
- `sidik_ekspor`: sidik isi baris saat paket diekspor. Bila data aset
  berubah di server sejak ekspor dan hasil lapangan berbeda dari isi
  server sekarang, baris diklasifikasikan **konflik** dan tidak
  diterapkan, supaya perubahan di server tidak tertimpa diam-diam.
  Solusinya: ekspor paket baru dan periksa ulang di lapangan.

Paket berisi titik SR, jadi hanya peran berwenang yang dapat
mengunduh dan mengunggahnya: `editor` dan `admin` untuk semua unit,
akun `kpspam` hanya unit tugasnya. Bendahara, kepala desa, pengamat,
dan pengunjung tanpa login tidak punya akses, dan paket tidak pernah
dipublikasikan. Data pelanggan perorangan (nama pelanggan, nomor HP,
RT/RW, nomor meter) tidak ikut paket; kelola pelanggan tetap lewat
halaman pelanggan. Simpan berkas paket dan hasil lapangan seperti
data internal: jangan disebar lewat grup publik atau tautan terbuka.

## Langkah petugas lapangan

1. Terima paket `.gpkg` unit yang akan didata. Periksa nama berkas dan
   keterangan paket (`info_paket`) sesuai desa/unit tujuan.
2. Di QField, buka paket sebagai proyek lokal, atau terima proyek dari
   QFieldCloud bila tim memakai jalur itu. Aktifkan GNSS dan tunggu
   akurasi sebaik mungkin sebelum mengambil titik; batasnya 5 m untuk
   aset utama dan 10 m untuk SR/HU. Akurasi yang melebihi batas tetap
   tercatat dan ditandai sebagai peringatan saat impor, bukan ditolak,
   tetapi usahakan mengambil ulang titiknya.
3. Untuk aset existing: datangi titik/garisnya, koreksi posisi dan
   atribut yang berubah (misalnya `kondisi`), isi `akurasi_m` dari
   bacaan GNSS, `waktu_ambil`, dan `catatan_lapangan` bila ada temuan.
4. Untuk aset/SR/HU baru: buat fitur di layer yang sesuai, isi
   atribut wajib jenisnya (pipa: diameter dan material; reservoir/BPT/
   menara air: kapasitas; intake/pompa/valve/sumur bor: debit;
   SR/HU/bronkaptering/tapping/mata air/meter induk: nama). Biarkan
   `arsgis_id`, `kode_aset`, dan `sidik_ekspor` kosong.
5. Foto geotag: ambil foto dengan aplikasi kamera/QField yang
   mencatat lokasi dan waktu, lalu tulis nama atau jalur berkas foto
   pada `foto_baru` fitur terkait (misalnya `DCIM/IMG_20261222_0930.jpg`).
   Berkas foto sendiri tidak ditanam ke GeoPackage; simpan dan serahkan
   berkas fotonya bersama hasil lapangan (folder foto proyek
   QFieldCloud atau transfer manual) supaya referensinya dapat
   ditelusur. Saat commit, referensi foto dan metadata akurasi
   tersimpan menempel pada aset/SR yang sama.
6. Jangan menghapus fitur existing dari paket untuk menyatakan aset
   hilang; catat di `catatan_lapangan` dan ubah `kondisi` menjadi
   `tidak_berfungsi` bila memang demikian. Penghapusan aset tetap
   lewat editor aset di arsgis agar riwayatnya tercatat.
7. Selesai satu unit, kembalikan berkas hasil (`.gpkg`) dan folder
   foto ke operator/KPSPAM untuk diunggah. Satu berkas untuk satu
   unit; jangan menggabungkan beberapa desa dalam satu unggahan.

## Klasifikasi pratinjau dan commit

| Klasifikasi | Arti | Saat commit |
|---|---|---|
| Baru | Fitur tanpa identitas server dan tidak nyaris sama dengan aset existing sejenis | Diterapkan sebagai aset baru (kode aset dibuat server) |
| Berubah | Fitur existing yang isi lapangannya berbeda dari server | Diterapkan; riwayat aset mencatat sebelum/sesudah |
| Duplikat | Baris sama muncul berulang di berkas, atau titik baru nyaris sama (dalam 2 m) dengan aset existing sejenis / pipa bergaris sama persis | Dilewati |
| Konflik | Isian tidak sah, di luar batas desa, rujukan `arsgis_id`/`kode_aset` tidak ditemukan di unit ini, milik unit lain, jenis berubah, atau data berubah di server sejak ekspor | Dilewati; perbaiki lalu impor ulang |
| Tidak berubah | Isi sama dengan data server | Dilewati |

Catatan penting:

- Titik di luar poligon batas desa unit menjadi konflik. Garis pipa
  diterima bila sekurang-kurangnya separuh panjangnya di dalam batas
  (pipa transmisi dapat melintasi desa tetangga), sama seperti impor
  KML existing. Bila poligon batas desa belum tersedia, baris menjadi
  konflik sampai batasnya dimuat.
- Metadata akurasi hasil lapangan yang kosong tidak menghapus metadata
  existing; bidang yang terisi memperbaruinya. Metode dan alat yang
  kosong dilengkapi bawaan `gnss_ponsel` dan `QField` bila akurasi
  terisi. Waktu ambil tanpa zona waktu dianggap WIB (+07:00).
- Batch yang masih menunggu commit dapat dibatalkan. Batch yang sudah
  di-commit tidak dapat dibatalkan dari tab Lapangan; koreksi
  dilakukan lewat editor aset dan verifikasi ulang.
- Mengunggah berkas yang sama berulang aman: baris yang sudah
  diterapkan akan terbaca tidak berubah/duplikat pada unggahan
  berikutnya, bukan diterapkan dua kali.

## Jalur QFieldCloud

QFieldCloud cocok bila tim ingin sinkronisasi dan kolaborasi proyek
tanpa transfer berkas manual. Alur yang disarankan:

1. Operator menyiapkan proyek QGIS dari paket GeoPackage satu unit
   (layer dan formulir atribut dari paket dipakai apa adanya; atur
   widget foto pada `foto_baru` dan pilihan nilai `kondisi`,
   `material`, `metode_akurasi` bila diinginkan), lalu mengunggah
   proyek ke QFieldCloud dan membagikannya hanya ke petugas unit itu.
2. Petugas mengunduh proyek di QField sebelum berangkat, bekerja
   offline, lalu menyinkronkan saat kembali mendapat sinyal. Foto
   ikut tersinkron sebagai berkas proyek.
3. Operator mengunduh GeoPackage hasil sinkronisasi dari QFieldCloud
   dan mengunggahnya ke tab Lapangan arsgis seperti jalur manual.
   Pratinjau, klasifikasi, dan commit tetap di arsgis; QFieldCloud
   tidak menulis langsung ke database arsgis.
4. Setelah commit dan verifikasi, ekspor paket baru untuk putaran
   berikutnya supaya `sidik_ekspor` selalu mutakhir. Jangan memakai
   paket lama untuk putaran baru.

### Keberlanjutan setelah langganan berakhir

Lisensi/langganan QFieldCloud dapat berakhir bersama kontrak
pendataan. Pemutakhiran offline tidak boleh berhenti karena itu:

- Paket dan hasil lapangan adalah GeoPackage/GeoJSON terbuka.
  QField dan QGIS tetap dapat membuka, mengedit, dan menyimpan
  berkasnya tanpa QFieldCloud; yang hilang hanya sinkronisasi dan
  kolaborasi terpusatnya.
- Beralihlah ke transfer berkas manual (di bawah) dengan paket yang
  sama persis. Tidak ada migrasi data dan tidak ada format yang
  terkunci di layanan.
- Sebelum langganan berakhir, unduh seluruh proyek dan foto dari
  QFieldCloud sebagai arsip, dan pastikan setiap hasil lapangan yang
  belum diunggah ke arsgis sudah di-commit atau disimpan sebagai
  berkas `.gpkg` per unit.
- Akun dan proyek QFieldCloud berisi titik SR: batasi anggota proyek
  per unit, cabut akses petugas yang selesai bertugas, dan hapus
  proyek dari layanan setelah arsip dan commit selesai bila kebijakan
  data mengharuskannya.

## Jalur transfer berkas manual

Jalur ini tidak membutuhkan layanan apa pun selain arsgis, QField,
dan cara memindahkan berkas (kabel USB, kartu memori, Bluetooth,
atau penyimpanan bersama internal yang disetujui):

1. Operator mengunduh paket `.gpkg` per unit dari tab Lapangan dan
   menyerahkannya ke petugas (satu berkas per unit, nama berkas
   menyebut unit dan desa).
2. Petugas membuka berkas di QField sebagai proyek lokal, bekerja
   offline, dan menyimpan perubahan pada berkas yang sama.
3. Petugas mengembalikan berkas hasil beserta folder fotonya.
4. Operator/KPSPAM mengunggah berkas di tab Lapangan unit yang sama,
   memeriksa pratinjau klasifikasi bersama petugas bila ada
   duplikat/konflik, lalu commit.
5. Arsipkan berkas paket, berkas hasil, dan foto per unit per putaran
   di penyimpanan internal, supaya setiap commit dapat ditelusur ke
   berkas asalnya (batch di arsgis mencatat nama berkas, hash,
   pengunggah, dan hasil commit per baris).

## Batasan yang diketahui

- Paket tidak membawa peta dasar (basemap) offline; siapkan peta dasar
  offline QField/QGIS secara terpisah bila diperlukan di wilayah tanpa
  sinyal. Layer batas desa di paket hanya acuan posisi.
- Foto tidak tertanam di GeoPackage; yang tercatat adalah referensi
  nama/jalur berkasnya. Pengelolaan berkas foto (penyimpanan,
  penamaan, arsip) mengikuti kesepakatan tim dan jalur yang dipakai.
- Formulir QField (widget, pilihan nilai, aturan isian) disiapkan di
  proyek QGIS/QFieldCloud oleh operator; paket menyediakan layer dan
  atributnya. Validasi akhir tetap di arsgis saat impor.
- Satu unggahan untuk satu unit. Paket unit lain yang diunggah ke unit
  yang salah ditolak atau menjadi konflik per baris.
