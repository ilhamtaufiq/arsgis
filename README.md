# arsgis — arumanis Geographic Information System

**arsgis** (**arumanis Geographic Information System**) adalah sistem informasi geografis untuk pemetaan jaringan perpipaan SPAM (Sistem Penyediaan Air Minum) Kabupaten Cianjur: peta jaringan dan aset per unit SPAM, impor data lapangan, data pelanggan dan cakupan layanan, serta operasi dan pemeliharaan (O&M). Geometri jaringan dikelola di PostgreSQL + PostGIS milik arsgis sendiri, terpisah dari basis data APIAMIS; data desa, unit SPAM, dan capaian SPM disinkronkan baca-saja dari APIAMIS.

- Produksi: [arsgis.cianjur.space](https://arsgis.cianjur.space) — peta di [`/peta`](https://arsgis.cianjur.space/peta), masuk di `/masuk`
- Repo terkait: lihat [tabel di bawah](#repo-terkait)

## Fitur utama

- **Peta jaringan** (`/peta`, di balik login): layer per jenis aset — pipa transmisi dan distribusi, valve, reservoir, bronkaptering, bak pelepas tekan (BPT), menara air, hidran umum, intake, pompa, meter induk, tapping, mata air, sumur bor, dan sambungan rumah (SR) untuk peran yang berhak. Fitur dimuat sebagai GeoJSON per bounding box (bbox) area tampil, di atas basemap PMTiles yang di-host sendiri, dengan batas desa dan lapisan cakupan. Termasuk pencarian unit/desa/aset dan cek titik layanan (desa, unit SPAM, dan jaringan terpetakan terdekat dari satu titik klik).
- **Edit aset di peta** (editor, admin): tambah, ubah, dan hapus lunak aset beserta riwayat perubahannya; aset terhapus dapat dipulihkan setelah validasi ulang.
- **Impor KML/KMZ** (`/impor`, editor dan admin): unggahan per unit SPAM masuk ke staging, diperiksa terhadap batas desa unit tersebut, lalu di-commit atau dibatalkan. Berkas yang sama dengan batch yang sudah ter-commit terdeteksi lewat hash SHA-256. Impor dapat dikaitkan ke paket pekerjaan.
- **Dasbor** (`/dashboard`): statistik aset semua unit atau satu unit (`?unit=<id>`), kelengkapan data per desa (editor, admin), dan jadwal perawatan yang jatuh tempo.
- **KPSPAM** (`/kpspam`, kpspam, editor, admin; bendahara untuk tab Keuangan baca-saja): dasbor jaringan existing satu unit SPAM — panjang pipa per diameter, SR dan pelanggan aktif/putus, aset per jenis, panel perlu dilengkapi (SR tanpa pelanggan, pelanggan tanpa nomor meter, aset rusak, gangguan terbuka, kelengkapan profil), gangguan terbaru, dan daftar aset yang bisa dicari dan disaring per jenis dan kondisi. Akun `kpspam` terkunci ke unit tugasnya; editor dan admin memilih unit. Peta memakai halaman `/peta` dengan unit terkunci (`/peta?unit=<id>`, aset tersorot lewat `&aset=<id>`). Jenis aset `sumur_bor` berdiri sendiri (impor KML/KMZ mengenali nama "sumur bor" dan pola SB; data intake lama tidak dipindah), dengan atribut kedalaman dan jenis pompa; pompa punya atribut head dan daya.
- **Keuangan KPSPAM** (tab Keuangan di `/kpspam`, per unit SPAM): tarif per golongan berversi menurut periode berlaku (abonemen + blok 1 sampai batas m³ + blok 2, pemakaian minimum, denda tetap/persen/tanpa denda, tanggal jatuh tempo 1–28 pada bulan sesudah periode; nilai awal kosong, tidak ada tarif yang di-seed), baca meter per periode (stand awal mengikuti stand akhir sebelumnya, bacaan pertama manual, stand akhir di bawah stand awal ditolak, koreksi beralasan tercatat, anomali pemakaian 0 / di atas 50 m³ / lonjakan lebih dari 3 kali sebelumnya ditandai, impor-ekspor CSV titik-koma BOM), generate tagihan dengan pratinjau (tanpa tarif/bacaan dilewati beralasan, tidak dobel per pelanggan-periode, rincian snapshot sehingga tarif baru tidak mengubah tagihan lama, pelanggan tanpa meter dikenai abonemen + pemakaian minimum × blok 1), denda dikenai sekali sebagai komponen tercatat sesudah jatuh tempo bila belum lunas, pembayaran dialokasikan ke tagihan tertua (sebagian boleh, kelebihan menjadi saldo kredit tagihan berikutnya) dengan kwitansi berurutan per unit siap cetak dan void beralasan, buku kas satu pintu (iuran otomatis unik per pembayaran; pemasukan lain dan pengeluaran listrik pompa, honor/gaji, perbaikan/suku cadang, bahan kimia, administrasi, lain-lain; koreksi lewat void/pembalik tercatat), serta KPI, grafik kas 6 bulan, tunggakan per pelanggan dan per dusun, dan laporan bulanan 12 bulan dengan ekspor CSV. Semua uang integer rupiah dan pemakaian/stand integer m³ (desimal ditolak). Mengubah keuangan hanya akun `kpspam` unit tugas dan admin; `editor` dan `bendahara` membaca keuangan semua unit tanpa mengubah; `viewer` dan `kepala_desa` tidak punya akses. Kolektibilitas periode adalah alokasi aktif ke tagihan periode itu dibagi total tagihan aktif yang diterbitkan periode itu.
- **Profil KPSPAM** (tab Profil di `/kpspam`, per unit SPAM): Edit Profil pengelola (jenis pengelola Kelompok Masyarakat/BUMDes/Koperasi/Pemerintah Desa/Lainnya, nama pengelola, kondisi kinerja Sehat/Kurang Sehat/Tidak Sehat/Belum Dinilai, alamat, kabupaten/kecamatan/desa berjenjang dari data desa existing dengan desa unit sebagai bawaan, penanggung jawab, email, nomor handphone, pemilik aset, tarif laporan Rp/m³, dan kebutuhan biaya OP per tahun non BUMN/BUMD), Dokumen (Renbis dan Peraturan Klasifikasi Pelanggan dengan status ada/tidak — bila ada, legalitas, tanggal dokumen, dan berkas wajib, Renbis ditambah tahun periode awal–akhir; dokumen kelembagaan tambah/daftar/unduh/hapus lunak beralasan), RPAM & Audit RPAM (pendamping penyusunan Dinas/PDAM/Konsultan/Swadaya/Tidak Ada/Belum, tahun pengesahan, tahun audit internal dan eksternal, unggah dokumen audit), Alokasi Biaya OP per tahun anggaran dan sumber dana (APBD/APBDes/iuran/swadaya/lainnya) dengan total per tahun dan perbandingan hanya-baca kebutuhan OP terhadap total pagu dan realisasi pengeluaran kas keuangan tahun berjalan (dibaca dari buku kas, tidak dicatat ulang), serta Informasi SDM (jabatan, nama, atasan, urutan; pohon struktur berindentasi, siklus atasan ditolak, jabatan ber-bawahan tidak bisa dihapus). Kelengkapan profil (persen dan daftar belum lengkap dari delapan butir: profil inti, Renbis, Peraturan Klasifikasi, RPAM, audit internal, audit eksternal, alokasi OP tahun berjalan, SDM) tampil di tab Profil dan panel Perlu dilengkapi beranda unit. Nama Pokmas dan desa unit hasil sinkron APIAMIS hanya prefill tampilan bila profil kosong; menyimpan profil adalah data arsgis per unit dan tidak menulis atau menimpa data sinkron, perubahan tercatat siapa/kapan terakhir beserta riwayat snapshot. Tarif laporan profil adalah nilai laporan; tagihan tetap dihitung dari tarif keuangan berversi per golongan yang ditampilkan hanya-baca di Edit Profil dengan tautan ke tab Keuangan bagian Tarif. Nilai uang kosong atau 0 berarti belum diisi dan tampil "Belum diisi", bukan Rp0. Berkas dokumen hanya PDF/JPG/PNG maksimal 10 MiB (magic bytes dicocokkan dengan ekstensi dan content-type), disimpan di volume `DOKUMEN_DIR` dengan nama acak buatan server, tidak disajikan statis publik, dan diunduh lewat endpoint terautentikasi ter-scope unit; berkas dokumen khusus yang diganti atau dinyatakan tidak ada dihapus lunak tercatat. Mengubah profil hanya akun `kpspam` unit tugas dan admin; `editor` membaca profil semua unit tanpa mengubah; `bendahara`, `viewer`, dan `kepala_desa` tidak punya akses profil maupun dokumen.
- **SIMAMAD dan kinerja periodik** (tab SIMAMAD di `/kpspam`, per unit SPAM; penyesuaian KAK Database SPAM Perdesaan 2027 tahap 1): identitas sistem (kode/ID SIMSPAM unik antar unit, pemetaan kode wilayah Kemendagri desa berformat provinsi.kabupaten.kecamatan.desa berdampingan kode BPS existing yang tidak diubah, bentuk pengelola KPSPAM/BUM Desa/Pokmas/unit desa/lainnya, dasar dan tahun pembentukan, status keaktifan), kinerja per triwulan (SR serta HU/KU terpasang dan mengalir, KK dan jiwa terlayani SR dan non-SR, kontinuitas jam per hari, jumlah pembayar, dan agregat iuran serta biaya operasi dan pemeliharaan manual untuk data historis) dengan status keberfungsian terhitung ambang KAK dan tidak disimpan (di bawah 40% tidak berfungsi, 40–80% berfungsi sebagian, di atas 80% berfungsi baik; dasarnya SR mengalir terhadap SR terpasang, atau HU/KU bila sistem tidak punya SR), pemeriksaan kualitas air (tanggal, hasil memenuhi/tidak memenuhi/belum diuji, parameter yang tidak memenuhi wajib bila tidak memenuhi), dan sumber air (debit musim hujan dan kemarau dalam liter per detik beserta metode dan tanggal pengukuran yang wajib bila debit terisi, status izin, konflik pemanfaatan beserta keterangannya). Turunan triwulan dari keuangan transaksional existing (kas iuran, kas keluar, pembayaran, dan pembayar; baris void tidak dihitung) ditampilkan berdampingan agregat manual dan dihitung saat dibaca, tidak ditulis ganda, sehingga kolom manual hanya untuk periode historis. Seluruh data agregat per sistem, tanpa data pelanggan perorangan. Mengubah SIMAMAD: `editor` dan `admin` semua unit serta `kpspam` unit tugasnya (berbeda dari profil dan keuangan yang editornya baca-saja, karena operator Dinas mengisi data sistem yang belum punya akun pengelola); `bendahara` membaca tanpa mengubah; `viewer` dan `kepala_desa` tidak punya akses. Setiap perubahan tercatat di riwayat snapshot sebelum/sesudah beserta pelaku dan waktunya; kualitas air dan sumber air dihapus lunak beralasan.
- **Verifikasi berjenjang** (tab Verifikasi di `/kpspam`, per unit SPAM; penyesuaian KAK Database SPAM Perdesaan 2027 tahap 2): status data per sistem/desa (draf, diajukan, perlu perbaikan, terverifikasi) dengan alur desa/KPSPAM mengajukan, fasilitator/operator (`editor`) memeriksa lalu mengembalikan dengan catatan koreksi per putaran atau meneruskan, dan Dinas (`admin`) menetapkan terverifikasi; transisi tidak sah dan peran tidak berwenang ditolak backend, seluruh transisi tercatat di riwayat beserta snapshot hasil validasi. Validasi otomatis dari data existing membedakan galat keras yang menghalangi penetapan terverifikasi (kinerja atau debit sumber belum diisi, SR/HU/KU mengalir melebihi terpasang, pembayar melebihi sambungan, titik aset/SR di luar batas desa, debit tanpa metode) dan peringatan yang hanya ditandai (SR melebihi jumlah KK desa referensi, akurasi titik melebihi batas KAK 5 m aset utama atau 10 m SR/HU — tepat di batas masih memenuhi, metadata akurasi belum diisi, poligon batas desa belum tersedia). Metadata akurasi per titik aset/SR (akurasi meter, metode, alat atau aplikasi, waktu ambil, foto bercap waktu beserta referensinya bila ada) diisi dari daftar titik perlu perhatian di tab Verifikasi atau detail aset di tab Ringkasan; titik SR adalah fitur yang sama dengan sambungan pelanggan. Berita acara verifikasi per desa (nomor, tanggal, tempat, penandatangan kepala desa dan ketua pengelola, status belum ditandatangani/ditandatangani) dapat diekspor csv dan dicetak, dihapus lunak beralasan. Hanya data terverifikasi yang masuk agregat resmi tahap berikutnya; tampilan internal menandai data lain sebagai belum terverifikasi dan daftar status menyediakan penyaring khusus terverifikasi. Unit yang belum pernah mengajukan dibaca sebagai draf tanpa baris baru, jadi data existing tidak berubah. Izin sama dengan SIMAMAD: `kpspam` mengajukan unit tugasnya (operator boleh mengajukan atas nama desa yang belum punya akun), `bendahara` baca-saja, `viewer` dan `kepala_desa` tanpa akses.
- **Pipeline lapangan offline QField/QGIS** (tab Lapangan di `/kpspam`, per unit SPAM; penyesuaian KAK Database SPAM Perdesaan 2027 tahap 3): paket lapangan per unit diunduh sebagai GeoPackage sungguhan (SQLite; layer `aset`, `pipa`, `sr`, `hidran_umum`, `batas_desa` acuan baca-saja, dan tabel `info_paket` berisi identitas SIMAMAD serta status verifikasi saat ekspor) atau GeoJSON satu berkas, lengkap dengan atribut aset, metadata akurasi tahap 2, batas akurasi KAK (5 m aset utama, 10 m SR/HU), referensi foto geotag, dan `sidik_ekspor` per fitur. Hasil lapangan (`.gpkg`/`.geojson`) diunggah masuk staging dan diklasifikasikan per baris terhadap data server (baru, berubah, duplikat, konflik, tidak berubah) untuk pratinjau sebelum commit; commit hanya menerapkan baris baru/berubah, duplikat dan konflik dilewati dan dilaporkan, dan perubahan yang diterapkan pada unit berstatus diajukan/terverifikasi mengembalikan status verifikasi ke draf (perlu verifikasi ulang, tercatat sebagai aksi `impor_lapangan`). Data yang berubah di server sejak paket diekspor menjadi konflik, bukan tertimpa diam-diam. Paket berisi titik SR sehingga hanya `editor` dan `admin` (semua unit) serta `kpspam` (unit tugasnya) yang dapat mengunduh, mengunggah, dan commit; `bendahara`, `viewer`, `kepala_desa`, dan pengunjung tanpa login tidak punya akses, dan data pelanggan perorangan tidak ikut paket. Foto geotag dirujuk nama/jalur berkasnya (`foto_baru`) dan tersimpan menempel pada aset/SR saat commit; berkas foto sendiri dikelola terpisah. Panduan alur QFieldCloud dan transfer berkas manual, termasuk keberlanjutan setelah langganan QFieldCloud berakhir, ada di [docs/panduan-qfield-lapangan.md](docs/panduan-qfield-lapangan.md).
- **Neraca air dan dasbor target** (`/dasbor-target`, dasbor internal; penyesuaian KAK Database SPAM Perdesaan 2027 tahap 4): neraca air per sistem dihitung saat dibaca dari data tahap 1–2 (debit andal musim kemarau seluruh sumber aktif, jiwa terlayani kinerja triwulan terakhir atau estimasi eksplisit dari SR mengalir, standar kebutuhan liter/orang/hari dengan bawaan 60 sesuai batas bawah SPM, kehilangan air perkiraan persen dari produksi dengan bawaan asumsi 20%, sisa kapasitas, tingkat pemanfaatan, dan potensi penambahan SR dibulatkan ke bawah; asumsi tampil eksplisit, dapat dicoba sementara per perhitungan, dan disimpan sebagai asumsi resmi hanya oleh admin). Data kurang (sumber atau debit kemarau belum lengkap, jiwa dan SR belum diisi) berstatus belum cukup data beserta alasannya, bukan angka karangan. Penanda kekurangan air, tidak berfungsi, dan berfungsi sebagian beserta rekomendasi berbasis aturan tanpa AI; potensi SR adalah kapasitas air saja, jangkauan jaringan dan kepadatan permukiman belum dimodelkan. Dasbor merekap sistem, SR, jiwa terlayani, keberfungsian, dan neraca per wilayah sasaran 179 desa/kelurahan Lampiran 1 KAK (daftar acuan tersimpan di migrasi 0037; pemetaan sistem lewat kode Kemendagri atau nama kecamatan-desa yang cocok, selain itu belum terpetakan dan tidak ditebak), bukan sasaran, dan seluruh kabupaten, ditambah rekap per kecamatan dan per desa serta ringkasan SPM hasil sinkron APIAMIS yang ditampilkan terpisah dan tidak dicampur ke agregat resmi. Rekonsiliasi capaian per cakupan wilayah (sasaran, kabupaten, kecamatan, desa) terhadap target terkonfigurasi admin dari Jakstrada, SPM RPJMD, RISPAM, atau lainnya dengan sumber dan tahun tertulis; target yang belum diatur ditampilkan sebagai belum diatur. Agregat resmi hanya memasukkan data terverifikasi tahap 2; mode internal memasukkan semua sistem dengan jumlah dan penanda belum terverifikasi yang jelas. Ekspor tabel neraca per sistem sebagai csv titik-koma atau xlsx sungguhan (Office Open XML). Membaca: `editor`, `admin`, dan `bendahara` (baca-saja) semua unit serta `kpspam` hanya unit tugasnya; mengatur asumsi dan target hanya `admin`; `viewer` dan `kepala_desa` tanpa akses dasbor internal (dasbor publik agregat adalah tahap 6), dan tidak ada data pelanggan perorangan di halaman ini.
- **Interoperabilitas** (`/interoperabilitas`, halaman internal; penyesuaian KAK Database SPAM Perdesaan 2027 tahap 5): ekspor variabel SIMSPAM/SIMAMAD per sistem sebagai csv titik-koma atau xlsx sungguhan (identitas kode SIMSPAM dan kode Kemendagri, desa/kecamatan, bentuk pengelola, dasar dan tahun pembentukan, status keaktifan, kinerja triwulan terakhir SR/HU/KU terpasang-mengalir, KK/jiwa, kontinuitas, dan keberfungsian, iuran serta biaya O/M agregat manual dan/atau turunan keuangan transaksional dengan kolom sumber dan periode turunannya, kualitas air terakhir, debit sumber musim hujan/kemarau; parameter `resmi=1` hanya data terverifikasi tahap 2, tanpa itu semua sistem dalam cakupan dengan kolom status verifikasi), ekspor geospasial GeoPackage layer terverifikasi saja (aset non-SR, pipa, hidran umum, batas desa, beserta tabel metadata layer di dalam berkas; tanpa titik SR), API publik agregat tanpa login (`/api/v1/publik/agregat`: per kabupaten/kecamatan/desa/sistem hanya dari data terverifikasi, tanpa titik SR, nama pelanggan, nomor HP, atau nama pengurus), layanan geospasial standar untuk layer publik terverifikasi yang sama (OGC API Features di `/api/v1/ogc`: landing page, collections, items GeoJSON dengan `bbox`/`limit`/`offset`; WFS 2.0.0 di `/api/v1/wfs`: GetCapabilities dan GetFeature keluaran GeoJSON), dan metadata per layer (sumber, tanggal pemutakhiran, penanggung jawab, lisensi, atribusi; tabel `metadata_layer` migrasi 0038 dengan seed empat layer publik dan dua ekspor, dibaca publik untuk layer publik dan diubah admin saja dari halaman ini). Kesetaraan terhadap syarat WMS/WFS KAK dinyatakan jujur: WFS GetFeature dan OGC API Features dilayani, WMS GetMap (gambar peta) tidak disediakan, dan Shapefile tidak disediakan karena stack ini tidak punya penulis SHP — GeoPackage adalah format geospasial ekspornya. Endpoint publik dibatasi laju per IP (120 permintaan per menit, jawaban 429 dengan `Retry-After`; pembatas in-memory per proses, hilang saat restart dan tidak terbagi antar replika). Izin: ekspor SIMAMAD dan metadata internal mengikuti BacaSimamad (`editor`/`admin`/`bendahara` semua unit, `kpspam` unit tugasnya); ekspor GeoPackage hanya `editor` dan `admin` semua unit serta `kpspam` unit tugasnya (`bendahara`, `viewer`, `kepala_desa` tanpa akses); mengubah metadata hanya `admin`. Landing tidak diubah dan tetap tanpa angka maupun cakupan SPM.
- **Keluaran dan kesiapan serah terima** (`/publik` dasbor publik tanpa login dan `/keluaran` halaman internal; penyesuaian KAK Database SPAM Perdesaan 2027 tahap 6): dasbor publik agregat per kabupaten/kecamatan/desa/sistem hanya dari data terverifikasi memakai API publik tahap 5, tanpa titik SR, nama pelanggan, nomor HP, dan nama pengurus, dengan keadaan kosong dinyatakan jujur sebagai belum ada data terverifikasi (landing tidak diubah dan tetap tanpa angka maupun cakupan SPM); profil desa/sistem PDF A4 (publik hanya agregat terverifikasi, internal mengikuti BacaSimamad dengan status verifikasi tertulis per sistem, memuat identitas, kinerja, keberfungsian, neraca ringkas bila tersedia, tanggal cetak, dan atribusi); album peta A3 per desa/kecamatan berisi peta vektor skematik dari geometri GeoJSON terverifikasi (batas desa, aset non-SR, pipa, hidran umum, layer Perumdam; SR hanya jumlah agregat) dan ringkasan tabel, tanpa basemap raster dan keterbatasan itu tertulis di dokumen; layer cakupan layanan Perumdam (tabel `cakupan_perumdam` dan riwayat unggahnya, migrasi aditif 0039; kosong sampai admin mengimpor GeoJSON Polygon/MultiPolygon dengan pratinjau validasi jenis geometri, cincin tertutup, koordinat WGS84, nama wilayah, serta batas 500 fitur, 200.000 titik sudut, dan 5 MB; tampil sebagai layer data di peta dan ringkasan luas pendekatan/jumlah wilayah di dasbor internal dan publik; hapus lunak beralasan oleh admin); dan unduh peta PDF/PNG tampilan saat ini untuk editor/admin/kpspam unit tugas sebagai peta vektor skematik, tanpa titik SR kecuali dipilih eksplisit oleh peran yang boleh membaca SR dengan peringatan data pribadi dan pemeriksaan izin backend. Dokumentasi serah terima ada di [docs/](docs/README.md): kamus data tahap 1–6, SOP pemutakhiran dan verifikasi, panduan operator Dinas, panduan desa/KPSPAM, panduan backup/restore, panduan pemasangan di server Pemda/domain go.id, checklist UAT, dan checklist uji keamanan serta beban dasar termasuk hasil uji skala lokal sintesis 46.700 SR beserta batasnya (logika agregat dan csv di memori VM, bukan PostGIS produksi).
- **Pelanggan dan cakupan** (`/pelanggan`): data pelanggan (termasuk nomor HP dan RT/RW), pengaitan titik SR ke dusun, cakupan layanan per dusun dan desa, serta data Pokmas per desa. Pelanggan terhubung dua arah dengan peta: klik titik SR menampilkan pelanggan terhubung atau tawaran tambah pelanggan, daftar pelanggan menaut ke SR-nya di peta (`/peta?unit=<id>&aset=<id>&pelanggan=<id>`), dan mode tambah SR di peta bisa sekalian mencatat pelanggan dalam satu transaksi. Impor dan ekspor CSV pelanggan per unit tersedia di halaman ini (tautan juga dari `/kpspam`): kolom nama, alamat, dusun, rt, rw, no_hp, nomor_meter, golongan_tarif, status, kode_aset_sr, lat, lng; templat dan ekspor memakai titik-koma dan BOM UTF-8 agar aman dibuka Excel Indonesia, impor menerima koma maupun titik-koma. Setiap baris impor wajib menunjuk titik SR lewat pasangan lat/lng (titik baru, harus di dalam batas desa unit) atau kode_aset_sr (SR existing unit itu); keduanya boleh terisi seperti hasil ekspor. Pratinjau memvalidasi semua baris termasuk duplikat nomor meter, commit hanya menyimpan baris valid dan melaporkan sisanya. Ekspor mengikuti izin baca pelanggan, jadi bendahara bisa mengekspor.
- **O&M** (`/om`): laporan gangguan beserta foto, catatan perbaikan, jadwal perawatan dan daftar jatuh tempo, dan prioritas rehabilitasi aset.
- **Admin** (`/admin`): pengelolaan pengguna dan peran, jaringan, daftar impor, dan sinkronisasi arumanis (jalankan sekarang dan riwayatnya).
- **Sinkronisasi baca-saja dari APIAMIS**: desa dan capaian SPM, unit SPAM dan pengelolanya (Pokmas), dan daftar pekerjaan. Berjalan berkala, dapat dijalankan manual dari halaman Admin atau CLI. arsgis tidak menulis balik ke APIAMIS.
- **Elevasi DEMNAS dan layer air tanah**: deteksi elevasi memakai DEMNAS Badan Informasi Geospasial (Ina-Geoportal, ±8,3 m) dari tile GeoTIFF di server, dengan cadangan DEM Copernicus 90 m (Open-Meteo) di luar cakupannya; nilai manual tidak ditimpa deteksi otomatis. Di peta ada layer hillshade DEMNAS serta Cekungan Air Tanah dan Zona Konservasi dari ARTESIS (Badan Geologi, Kementerian ESDM), lengkap dengan legenda dan atribusi. Peta dasar: Peta (PMTiles OSM) dan Satelit Esri.
- **Autentikasi sendiri**: username dan password dengan cookie sesi `HttpOnly`, enam peran (`viewer`, `kepala_desa`, `bendahara`, `editor`, `kpspam`, `admin`). Tidak ada registrasi publik dan tidak memakai SSO arumanis.

## Arsitektur

Satu binari Rust menyajikan API, frontend hasil build, dan berkas basemap. Frontend tidak memanggil APIAMIS langsung; sinkronisasi dilakukan backend.

```mermaid
flowchart LR
    Browser -->|"HTTPS"| API["pipa-api (Axum)<br/>API + SPA + /basemap"]
    API --> DB[("PostgreSQL + PostGIS<br/>aset, pelanggan, O&M, ref_*")]
    API -->|"sinkron baca-saja<br/>(kunci API)"| APIAMIS["apiamis.cianjur.space"]
    API --- Vol["Volume: basemap PMTiles, foto gangguan, tile DEMNAS"]
```

Catatan batas data:

- Aset jaringan, pelanggan, dan catatan O&M adalah data milik arsgis di PostGIS.
- Data referensi hasil sinkron disimpan di tabel `ref_*` dan hanya dibaca aplikasi. Setiap unit SPAM hasil sinkron punya satu baris jaringan (`networks`) yang dipakai peta dan impor.
- Sinkron yang gagal tidak menghapus data lama; respons kosong dari APIAMIS tidak menimpa data yang sudah ada.
- SR adalah data pelanggan: endpoint GeoJSON menolak (403) permintaan jenis `sr` dari peran yang tidak berhak, termasuk pengunjung tanpa login.

## Stack

| Bagian | Teknologi |
| --- | --- |
| Backend | Rust (edition 2021), Axum 0.8, Tokio 1, sqlx 0.8, Argon2, JWT |
| Frontend | React 19, TypeScript 5.9, Vite 7, Leaflet 1.9, protomaps-leaflet + PMTiles, TanStack Query 5, Zustand 5, Tailwind CSS 4 |
| Basis data | PostgreSQL 16 + PostGIS 3.4 (image `postgis/postgis:16-3.4` di Compose) |
| Paket dan build | Cargo workspace, Bun |
| Deploy | Docker (satu image) + Docker Compose, di belakang reverse proxy HTTPS |

## Prasyarat

- Rust stable dan Bun
- PostgreSQL 16 dengan ekstensi PostGIS
- `pmtiles` CLI, hanya bila perlu membuat berkas basemap (lihat [Basemap PMTiles](#basemap-pmtiles))

## Menjalankan lokal

```bash
# 1. Basis data. Contoh memakai cluster lokal di port 5433, user postgres tanpa password.
createdb -h 127.0.0.1 -p 5433 -U postgres arsgis_dev
psql "postgres://postgres@127.0.0.1:5433/arsgis_dev" -c "CREATE EXTENSION IF NOT EXISTS postgis;"

# 2. Konfigurasi. API membaca .env dari folder proyek; variabel di shell tetap menang.
cp .env.example .env          # isi DATABASE_URL dan JWT_SECRET (minimal 32 karakter)

# 3. Jalankan API di :8080. Migrasi basis data berjalan saat startup.
cargo run -p pipa-api

# 4. Data contoh, sekali saja, setelah API pernah dijalankan agar tabel sudah ada:
psql "$DATABASE_URL" -f crates/pipa-store/seed/dev.sql

# 5. Akun login. Password minimal 10 karakter, dari PIPA_PASSWORD atau stdin.
#    Peran: viewer, kepala_desa, bendahara, editor, kpspam, admin.
#    Akun kpspam dapat diberi unit tugas lewat argumen network_id tambahan atau halaman Admin.
PIPA_PASSWORD='ganti-dengan-password' cargo run -p pipa-api -- create-user admin_dev admin

# 6. Batas desa (sekali, atau saat GeoJSON diperbarui) dan sinkron data dari APIAMIS:
cargo run -p pipa-api -- load-batas-desa data/batas-desa-cianjur.geojson
cargo run -p pipa-api -- sync   # sekali; server juga menyinkron berkala (ARUMANIS_SYNC_MENIT)

# 7. Frontend pengembangan (Vite di 5173; /api, /healthz, /basemap diteruskan ke :8080)
cd web && bun install && bun run dev
```

Buka `http://localhost:5173`. Tanpa API yang berjalan, halaman tidak dapat memuat data. Di Windows, `dev.bat` menjalankan backend dan frontend sekaligus (port backend bawaan 8081, dapat diganti lewat `ARSGIS_PORT`).

Build produksi tanpa Docker:

```bash
cd web && bun run build          # menghasilkan web/dist
cd .. && cargo build --release -p pipa-api
```

Binari `pipa-api` menyajikan frontend dari `WEB_DIST` (bawaan `web/dist`), basemap dari `BASEMAP_DIR` (bawaan `data`), dan foto gangguan dari `FOTO_DIR` (bawaan `data/foto`), dan berkas dokumen profil KPSPAM dari `DOKUMEN_DIR` (bawaan `data/dokumen`, hanya lewat endpoint unduhan terautentikasi).

## Basemap PMTiles

Berkas basemap tidak di-commit (`data/*.pmtiles` ada di `.gitignore`). Buat untuk area kerja dengan `pmtiles extract` dari build Protomaps:

```bash
# CLI versi yang sudah diuji; alternatifnya unduh binary dari release go-pmtiles.
GOBIN=$HOME/bin go install github.com/protomaps/go-pmtiles@v1.22.1

mkdir -p data
$HOME/bin/go-pmtiles extract https://build.protomaps.com/20251201.pmtiles \
  data/basemap-cianjur.pmtiles --bbox=106.77,-7.40,107.75,-6.65 --maxzoom=15
```

Nama berkas yang diminta frontend adalah `basemap-cianjur.pmtiles` di `BASEMAP_URL` pada `web/src/MapView.tsx`; ubah di sana bila nama berkas diganti. Tanpa berkas ini peta tetap tampil, hanya tanpa basemap.

## Variabel lingkungan

Nama saja; nilai contoh ada di `.env.example`. Jangan commit `.env`.

| Nama | Wajib | Keterangan |
| --- | --- | --- |
| `DATABASE_URL` | ya | Koneksi PostgreSQL |
| `JWT_SECRET` | ya | Minimal 32 karakter, misalnya dari `openssl rand -hex 32` |
| `PORT` | tidak | Bawaan 8080 |
| `WEB_DIST` | tidak | Bawaan `web/dist` |
| `BASEMAP_DIR` | tidak | Bawaan `data` |
| `FOTO_DIR` | tidak | Bawaan `data/foto`; di Docker harus volume agar foto tidak hilang saat redeploy |
| `DOKUMEN_DIR` | tidak | Bawaan `data/dokumen`; di Docker harus volume (`arsgis-dokumen` pada `docker-compose.yml`) agar berkas dokumen profil KPSPAM tidak hilang saat redeploy. Berkas tidak disajikan statis publik |
| `ARSGIS_DEMNAS_DIR` | tidak | Folder tile GeoTIFF DEMNAS; bawaan `/data/demnas`. Kosong berarti elevasi memakai cadangan Copernicus |
| `DEMNAS_HOST_DIR` | Compose | Folder tile DEMNAS di host yang dipasang baca-saja ke `/data/demnas`; bawaan `./data/demnas` |
| `COOKIE_SECURE` | tidak | `true` di produksi (HTTPS) |
| `ARUMANIS_API_URL` | tidak | Bawaan `https://apiamis.cianjur.space/api` |
| `ARUMANIS_API_KEY` | tidak | Kunci API layanan dari APIAMIS untuk unit SPAM, Pokmas, dan pekerjaan; menang atas `ARUMANIS_TOKEN` |
| `ARUMANIS_TOKEN` | tidak | Cadangan berupa token akun arumanis baca-saja; kedaluwarsa, tidak cocok untuk produksi |
| `ARSGIS_ARUMANIS_ADMIN_EMAILS` | tidak | Email arumanis yang menjadi admin arsgis, pisah koma. Kosong berarti tidak ada; admin arumanis tidak otomatis admin arsgis |
| `ARSGIS_ARUMANIS_EDITOR_ROLES` | tidak | Peran apiamis yang menjadi editor arsgis, pisah koma; bawaan `operator,pengawas`. Selain itu viewer |
| `ARUMANIS_SYNC_MENIT` | tidak | Jeda sinkron berkala dalam menit, bawaan 60; `0` mematikan |
| `ADMIN_USERNAME` | tidak | Username admin awal, bawaan `admin` |
| `ADMIN_PASSWORD` | tidak | Bila diisi (minimal 10 karakter), admin awal dibuat saat startup bila belum ada; tidak mengubah password pengguna yang sudah ada |
| `RUST_LOG` | tidak | Filter log tracing |
| `PIPA_PASSWORD` | tidak | Hanya untuk perintah `create-user` |
| `POSTGRES_PASSWORD` | Compose | Password basis data pada `docker-compose.yml`; pakai hex karena masuk ke URL koneksi |
| `API_PORT` | tidak | Hanya frontend pengembangan: port API tujuan proxy Vite, bawaan 8080 |

Tanpa `ARUMANIS_API_KEY` dan `ARUMANIS_TOKEN`, sinkron hanya mengambil desa dan capaian; unit SPAM, Pokmas, dan daftar pekerjaan tidak ikut. Kunci API dibuat di server APIAMIS dengan scope baca untuk unit SPAM dan pekerjaan.

## Struktur direktori

```text
crates/
  pipa-core/     model domain: jenis aset, peran dan izin, validasi, aturan O&M dan pelanggan
  pipa-store/    akses PostgreSQL/PostGIS (sqlx), migrasi di migrations/, seed pengembangan
  pipa-import/   parser KML/KMZ untuk staging impor
  pipa-sync/     klien baca-saja ke APIAMIS dan parser batas desa
  pipa-api/      binari server: routing HTTP, autentikasi, sinkron berkala, perintah CLI
web/             frontend React + Leaflet (src/, halaman peta, dasbor, pelanggan, O&M, impor, admin)
data/            batas-desa-cianjur.geojson; basemap *.pmtiles hasil ekstrak (tidak di-commit)
docs/            dokumentasi serah terima (kamus data, SOP, panduan, checklist) serta catatan rencana integrasi APIAMIS dan data SPM
Dockerfile       image tunggal: build frontend (Bun) dan API (Rust), runtime Debian slim
docker-compose.yml  service app + PostgreSQL/PostGIS beserta volume basemap dan foto
dev.bat          menjalankan backend dan frontend sekaligus di Windows
```

## Endpoint API

Semua di bawah `/api/v1`, kecuali `/healthz` dan `/basemap/*`. Ringkas per kelompok; otorisasi diperiksa per endpoint berdasarkan peran.

| Kelompok | Endpoint |
| --- | --- |
| Sistem | `GET /healthz` (termasuk ping basis data), `GET /basemap/*` (PMTiles, range request) |
| Autentikasi | `POST /auth/login` (akun lokal/KPSPAM), `POST /auth/sso` (tukar kode handoff arumanis), `POST /auth/logout`, `GET /auth/me` |
| Elevasi dan air tanah | `GET /demnas/status`, `POST /elevasi` (batch titik, DEMNAS), `GET /demnas/hillshade/{z}/{x}/{y}.png`, GeoJSON statis `/data/artesis-cat.geojson` dan `/data/artesis-konservasi.geojson` |
| Peta dan aset | `GET /catalog`, `GET /networks`, `GET /features/geojson?bbox=w,s,e,n&types=...`, `GET /networks/{id}/geojson`, `POST /features`, `PATCH` dan `DELETE /features/{id}`, `GET /features/{id}/riwayat`, `GET /features/terhapus`, `POST /features/{id}/pulihkan`, `GET /cek-titik` |
| Desa dan cakupan | `GET /desa`, `GET /desa/geojson`, `GET /desa/{id}`, `GET`/`PUT`/`DELETE /desa/{id}/pokmas`, `GET /desa/{id}/cakupan`, `GET`/`POST /desa/{id}/dusun`, `PUT /dusun/{id}` |
| Impor | `POST /imports?network_id=N`, `GET /imports/{id}`, `POST /imports/{id}/commit`, `POST /imports/{id}/batal`, `GET /pekerjaan` |
| Pelanggan | `GET`/`POST /pelanggan`, `POST /pelanggan/dengan-sr`, `GET`/`PUT /pelanggan/{id}`, `GET /pelanggan/{id}/riwayat`, `GET /sr`, `GET /sr/{id}/pelanggan`, `PUT /features/{id}/dusun`, `GET /pelanggan/impor/templat`, `POST /pelanggan/impor/pratinjau?network_id=N`, `POST /pelanggan/impor?network_id=N`, `GET /pelanggan/ekspor?network_id=N` |
| O&M | `GET`/`POST /om/gangguan`, `GET`/`PATCH /om/gangguan/{id}`, `POST /om/gangguan/{id}/foto`, `GET /om/foto/{id}`, `GET /om/jatuh-tempo`, `GET /om/rehab-prioritas`, `GET /om/aset/{feature_id}` beserta `perbaikan`, `jadwal`, dan `rehab` di bawahnya |
| Dasbor | `GET /networks/{id}/dashboard`, `GET /dashboard/kelengkapan`, `GET /kpspam/dashboard?network_id=N`, `GET /kpspam/aset?network_id=N&q=&jenis=&kondisi=` |
| Keuangan KPSPAM | `GET /kpspam/keuangan/ringkasan?network_id=N&periode=YYYY-MM`, `GET`/`POST /kpspam/keuangan/tarif`, `GET`/`POST /kpspam/keuangan/bacaan`, `POST /kpspam/keuangan/bacaan/massal`, `GET /kpspam/keuangan/bacaan/ekspor`, `POST /kpspam/keuangan/bacaan/impor/pratinjau`, `POST /kpspam/keuangan/bacaan/impor`, `GET /kpspam/keuangan/tagihan`, `POST /kpspam/keuangan/tagihan/pratinjau`, `POST /kpspam/keuangan/tagihan/terbit`, `GET /kpspam/keuangan/tagihan/{id}`, `POST /kpspam/keuangan/tagihan/{id}/batal`, `GET /kpspam/keuangan/pelanggan`, `GET`/`POST /kpspam/keuangan/pembayaran`, `GET /kpspam/keuangan/pembayaran/{id}`, `POST /kpspam/keuangan/pembayaran/{id}/void`, `GET`/`POST /kpspam/keuangan/kas`, `POST /kpspam/keuangan/kas/{id}/void`, `GET /kpspam/keuangan/tunggakan`, `GET /kpspam/keuangan/tunggakan/ekspor`, `GET /kpspam/keuangan/laporan`, `GET /kpspam/keuangan/laporan/ekspor` |
| Profil KPSPAM | `GET`/`PUT /kpspam/profil?network_id=N`, `GET /kpspam/profil/ringkas?network_id=N`, `PUT /kpspam/profil/rpam`, `PUT`/`POST /kpspam/profil/dokumen-khusus/{jenis}` (POST unggah berkas mentah, metadata di query), `POST /kpspam/profil/dokumen-kelembagaan` (unggah berkas mentah), `POST /kpspam/profil/dokumen-kelembagaan/{id}/hapus`, `GET /kpspam/profil/berkas/{sumber}/{id}` (unduhan terautentikasi ter-scope unit), `POST /kpspam/profil/alokasi-op`, `PUT /kpspam/profil/alokasi-op/{id}`, `POST /kpspam/profil/alokasi-op/{id}/hapus`, `POST /kpspam/profil/sdm`, `PUT /kpspam/profil/sdm/{id}`, `POST /kpspam/profil/sdm/{id}/hapus` |
| SIMAMAD | `GET /kpspam/simamad?network_id=N`, `PUT /kpspam/simamad/sistem`, `PUT /kpspam/simamad/kinerja`, `POST /kpspam/simamad/kualitas-air`, `PUT /kpspam/simamad/kualitas-air/{id}`, `POST /kpspam/simamad/kualitas-air/{id}/hapus`, `POST /kpspam/simamad/sumber-air`, `PUT /kpspam/simamad/sumber-air/{id}`, `POST /kpspam/simamad/sumber-air/{id}/hapus` |
| Verifikasi berjenjang | `GET /kpspam/verifikasi?network_id=N`, `GET /kpspam/verifikasi/daftar?resmi=1`, `POST /kpspam/verifikasi/transisi`, `POST /kpspam/verifikasi/berita-acara`, `PUT /kpspam/verifikasi/berita-acara/{id}`, `POST /kpspam/verifikasi/berita-acara/{id}/hapus`, `GET /kpspam/verifikasi/berita-acara/{id}/ekspor`, `GET`/`PUT /kpspam/verifikasi/akurasi/{feature_id}` |
| Neraca air & target | `GET /neraca/dasbor?resmi=1&standar=60&kehilangan=20&jiwa_per_sr=4`, `GET /neraca/sistem`, `GET /neraca/sistem/{network_id}`, `GET /neraca/ekspor?format=csv\|xlsx&resmi=1`, `GET`/`PUT /neraca/pengaturan`, `GET`/`POST /neraca/target`, `PUT /neraca/target/{id}`, `POST /neraca/target/{id}/hapus` |
| Lapangan QField/QGIS | `GET /kpspam/lapangan/paket?network_id=N&format=gpkg`, `GET`/`POST /kpspam/lapangan/impor?network_id=N`, `GET /kpspam/lapangan/impor/{id}`, `POST /kpspam/lapangan/impor/{id}/commit`, `POST /kpspam/lapangan/impor/{id}/batal` |
| Interoperabilitas internal | `GET /interop/ekspor-simamad?format=csv\|xlsx&resmi=1`, `GET /interop/ekspor-geopackage`, `GET /interop/metadata`, `PUT /interop/metadata/{kode}` (admin) |
| Publik agregat dan metadata | `GET /publik/agregat`, `GET /publik/metadata` (tanpa login, hanya terverifikasi, dibatasi laju per IP) |
| Publik keluaran | `GET /publik/perumdam` (ringkasan dan GeoJSON cakupan Perumdam aktif), `GET /publik/profil?jenis=desa\|sistem&desa=&kecamatan=&network_id=` (profil hanya terverifikasi; tanpa login, dibatasi laju per IP) |
| Keluaran internal | `GET /keluaran/profil?jenis=desa\|sistem&desa=&kecamatan=&network_id=` (BacaSimamad, kpspam unit tugas), `GET /keluaran/album?cakupan=desa\|kecamatan&desa=&kecamatan=` (ekspor geospasial), `GET /keluaran/perumdam` (daftar, ringkasan, riwayat), `POST /keluaran/perumdam/pratinjau` dan `POST /keluaran/perumdam` (impor GeoJSON, hanya admin), `POST /keluaran/perumdam/{id}/hapus` (hapus lunak beralasan, hanya admin), `GET /keluaran/unduh-peta/izin?sertakan_sr=1` (pemeriksaan izin unduh peta PDF/PNG) |
| OGC API Features dan WFS | `GET /ogc`, `GET /ogc/collections`, `GET /ogc/collections/{layer}`, `GET /ogc/collections/{layer}/items?bbox=w,s,e,n&limit=N&offset=N`, `GET /wfs?service=WFS&request=GetCapabilities`, `GET /wfs?service=WFS&request=GetFeature&typeName=arsgis:{layer}&outputFormat=application/json&bbox=w,s,e,n&count=N&startIndex=N` (layer: `aset`, `pipa`, `hidran_umum`, `batas_desa`; tanpa login, hanya terverifikasi, dibatasi laju per IP; WMS GetMap tidak disediakan) |
| Admin | `GET`/`POST /admin/users`, `PATCH /admin/users/{id}`, `GET`/`POST /admin/networks`, `GET`/`POST /admin/catalog`, `PATCH`/`DELETE /admin/catalog/{id}`, `GET /admin/imports`, `POST /admin/sync`, `GET /admin/sync-runs` |

Bbox GeoJSON dibatasi maksimal 2 derajat per sisi. Impor menerima KML atau KMZ (dikenali dari isinya; isi KML maksimal 50 MB setelah dibuka) untuk satu unit SPAM: titik harus di dalam batas desa unit, garis diterima bila minimal separuh panjangnya di dalam batas, dan fitur di luar batas tidak disimpan saat commit.

## Peran

| Peran | Akses |
| --- | --- |
| Tanpa login | Landing page, detail desa, endpoint desa serta GeoJSON aset non-SR, endpoint publik interoperabilitas (agregat terverifikasi, metadata layer publik, OGC API Features, WFS GetFeature layer publik terverifikasi), dan dasbor publik agregat `/publik` beserta profil publik dan ringkasan cakupan Perumdam (dibatasi laju per IP, tanpa titik SR dan data pelanggan) |
| `viewer`, `kepala_desa` | Halaman aplikasi, aset non-SR, ringkasan cakupan |
| `bendahara` | Seperti `viewer`, ditambah membaca data pelanggan dan SR serta membaca keuangan, SIMAMAD, verifikasi berjenjang KPSPAM, neraca air/dasbor target, halaman Interoperabilitas termasuk ekspor SIMAMAD semua unit, dan halaman Keluaran termasuk profil internal serta ringkasan Perumdam (baca-saja); tanpa akses profil KPSPAM, tanpa ekspor GeoPackage, album peta, dan unduh peta |
| `editor` (operator/teknisi) | Mengelola aset, impor, pelanggan, dusun, dan koreksi Pokmas; membaca nama pengurus Pokmas; membaca keuangan dan profil KPSPAM semua unit (baca-saja, tidak mengubah keuangan maupun profil); mengelola SIMAMAD dan kinerja periodik semua unit; memeriksa verifikasi berjenjang (mengembalikan dengan catatan koreksi atau meneruskan ke Dinas); mengelola paket lapangan QField/QGIS semua unit (unduh paket berisi titik SR, unggah hasil ke staging, commit); membaca neraca air dan dasbor target semua unit; mengunduh ekspor SIMAMAD dan GeoPackage layer terverifikasi semua unit; mengunduh profil internal, album peta A3, dan peta PDF/PNG tampilan saat ini semua unit (titik SR hanya pilihan eksplisit berperingatan data pribadi) |
| `kpspam` | Seperti editor, tetapi hanya untuk unit SPAM yang ditugaskan admin (satu atau lebih): aset, pelanggan/SR, impor, O&M, dasbor, keuangan, profil, SIMAMAD, verifikasi, dan paket lapangan QField/QGIS unit tugasnya (mengelola keuangan, profil, dan SIMAMAD unit tugas; mengajukan verifikasi unit tugas; mengunduh paket dan commit hasil lapangan unit tugas; mengunduh ekspor SIMAMAD, GeoPackage layer terverifikasi, profil internal, album peta A3, dan peta PDF/PNG unit tugas). Tanpa Admin, pengelolaan katalog, sinkronisasi, dan kelengkapan semua desa. Akun tanpa penugasan tidak melihat data unit mana pun |
| `admin` | Semua akses editor ditambah mengelola keuangan dan profil semua unit serta menetapkan data terverifikasi sebagai Dinas (SIMAMAD sudah termasuk akses editor) mengubah metadata per layer interoperabilitas, mengimpor dan menghapus lunak layer cakupan Perumdam, dan pengelolaan pengguna (termasuk penugasan unit akun `kpspam`), jaringan, katalog, dan sinkronisasi |

Penugasan unit akun `kpspam` disimpan di tabel `user_networks` dan dibaca dari basis data pada setiap permintaan, sehingga pencabutan penugasan, perubahan peran, dan penonaktifan langsung berlaku tanpa menunggu sesi kedaluwarsa. Permintaan ke unit atau desa eksplisit di luar tugas ditolak 403; objek per id milik unit lain menjawab 404; daftar dan agregat tersaring ke unit tugas. Admin mengatur penugasan lewat `network_ids` pada `POST`/`PATCH /admin/users` atau pilihan unit di halaman Admin.

## Pengujian dan verifikasi lokal

Tidak ada CI; verifikasi dilakukan lokal sebelum merge dan deploy manual.

```bash
cargo test --workspace
cd web && bun run typecheck && bun run test && bun run build
```

Setelah deploy, periksa `GET /healthz` dan masuk lewat `/masuk` dengan akun yang sesuai peran.

## Deployment

Praktik yang dipakai: resource Docker Compose di Coolify dari repo ini, branch `main`, berkas `docker-compose.yml`. Compose menjalankan satu image aplikasi (frontend dan API) bersama PostgreSQL + PostGIS; tidak ada port yang dipublikasikan ke host, domain diteruskan reverse proxy ke port 8080 service `app`.

1. Isi variabel lingkungan di Coolify: `POSTGRES_PASSWORD`, `JWT_SECRET`, dan `ADMIN_PASSWORD` wajib; `ADMIN_USERNAME`, `ARUMANIS_API_KEY`, `ARUMANIS_SYNC_MENIT`, dan `COOKIE_SECURE` (bawaan `true`, aplikasi harus diakses lewat HTTPS) sesuai kebutuhan.
2. Atur domain pada service `app` beserta port, misalnya `https://arsgis.cianjur.space:8080`.
3. Deploy. Migrasi basis data berjalan saat server start; `/healthz` menjadi healthcheck dan server berhenti rapi saat menerima SIGTERM.
4. Sekali setelah deploy pertama, muat batas desa dari terminal kontainer `app`:

   ```bash
   /app/pipa-api load-batas-desa /app/data/batas-desa-cianjur.geojson
   ```

5. Salin berkas basemap ke volume `arsgis-basemap` dengan nama persis `basemap-cianjur.pmtiles`, misalnya `docker cp data/basemap-cianjur.pmtiles <nama-kontainer-app>:/data/basemap/`.
6. DEMNAS: unduh 13 tile GeoTIFF Kabupaten Cianjur dari Ina-Geoportal (menu Data Demnas), simpan di host di luar direktori aplikasi, lalu isi `DEMNAS_HOST_DIR` di Coolify dengan folder itu (produksi: `/srv/arsgis/demnas-cianjur/demnas-cianjur`). Compose memasangnya baca-saja ke `/data/demnas`. Verifikasi dari terminal kontainer `app`: `/app/pipa-api demnas-cek /data/demnas -6.82 107.14` harus membaca 13 tile dan menampilkan elevasi Kota Cianjur sekitar 455 m. Tanpa mount ini aplikasi tetap jalan; elevasi memakai cadangan Copernicus dan hillshade kosong. Atribusi Ina-Geoportal/BIG tampil di aplikasi di tempat data DEMNAS dipakai.
7. Layer air tanah ARTESIS adalah GeoJSON statis hasil `scripts/konversi-artesis.py` dari zip SHP unduhan ARTESIS (Badan Geologi, Kementerian ESDM); perbarui dengan menjalankan ulang skrip itu lalu commit hasilnya. Zona konservasi sebagian besar Cianjur kosong data pada tema tersebut.

Alternatif tanpa Compose: buat resource dari `Dockerfile`, jalankan PostgreSQL sebagai image `postgis/postgis:16-3.4` (image PostgreSQL biasa tidak punya ekstensi PostGIS dan migrasi awal akan gagal), arahkan `DATABASE_URL` ke host internalnya, dan pasang volume ke `/data/basemap`, `/data/foto`, serta folder tile DEMNAS baca-saja ke `/data/demnas`.

Volume yang perlu dijaga dan di-backup: `arsgis-db` (basis data, jadwalkan `pg_dump`), `arsgis-basemap`, dan `arsgis-foto`.

## Catatan keamanan

- Jangan buka ke domain publik sebelum `JWT_SECRET` diganti dari contoh dan `COOKIE_SECURE=true` berjalan di belakang HTTPS.
- Akun hanya dibuat admin atau lewat perintah `create-user`; tidak ada registrasi publik.
- Data SR dan pelanggan hanya untuk peran yang berhak, dan pemeriksaan itu dilakukan di backend, bukan hanya disembunyikan di frontend.

## Kontribusi

Baca [CONTRIBUTING.md](CONTRIBUTING.md) untuk alur branch, verifikasi lokal, dan cara membuka pull request. Judul dan isi PR dapat di-generate otomatis dari commit dan file yang berubah dengan `node scripts/git-pr.mjs --dry-run`; keterangan merge di-generate dengan `node scripts/git-merge.mjs <nomor-pr>`.

## Repo terkait

| Repo | Peran | Produksi |
| --- | --- | --- |
| [arumanis](https://github.com/ilhamtaufiq/arumanis) | Portal utama dan dashboard arumanis+ | arumanis.cianjur.space |
| [apiamis](https://github.com/ilhamtaufiq/apiamis) | Backend API dan sumber kebenaran data | apiamis.cianjur.space |
| [arumanis-pengawasan](https://github.com/ilhamtaufiq/arumanis-pengawasan) | Panel pengawas lapangan | pengawasan.arumanis.cianjur.space |
| [arsgis](https://github.com/ilhamtaufiq/arsgis) | arumanis Geographic Information System — pemetaan jaringan perpipaan SPAM | arsgis.cianjur.space |

## Lisensi

[MIT](LICENSE) — Copyright (c) 2025 arumanis. Dependensi dan data pihak ketiga tetap tunduk pada lisensi masing-masing.
