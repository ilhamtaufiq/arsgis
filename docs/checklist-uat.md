# Checklist UAT — Penyesuaian KAK Tahap 1–6

Checklist penerimaan pengguna yang dapat dijalankan pihak lain tanpa
pengetahuan internal. Jalankan di lingkungan uji dengan data contoh
yang disepakati, bukan data produksi. Catat penguji, tanggal, versi
(commit), lingkungan, dan hasil tiap butir: lulus, gagal, atau tidak
berlaku beserta buktinya (tangkapan layar tanpa data pribadi).

## Persiapan

- [ ] Versi aplikasi dan commit tercatat; `GET /healthz` sehat.
- [ ] Akun uji tersedia: admin, editor, bendahara, viewer,
      kepala_desa, kpspam unit A, kpspam unit B, dan pengunjung
      tanpa login.
- [ ] Minimal satu sistem contoh per keadaan: draf, diajukan, perlu
      perbaikan, terverifikasi.
- [ ] Berkas contoh siap: KML/KMZ, paket QField, GeoJSON Perumdam
      valid dan tidak valid.

## Tahap 1 — SIMAMAD

- [ ] Kpspam mengisi identitas dan kinerja unitnya; unit lain tidak
      dapat dibuka.
- [ ] Kode SIMSPAM duplikat antar unit ditolak.
- [ ] Keberfungsian terhitung benar pada batas 40% dan 80%.
- [ ] Kualitas air tidak memenuhi tanpa parameter ditolak.
- [ ] Debit sumber tanpa metode/tanggal pengukuran ditolak.
- [ ] Bendahara membaca tanpa dapat mengubah; viewer/kepala desa
      tanpa akses SIMAMAD.

## Tahap 2 — Verifikasi berjenjang

- [ ] Alur draf → diajukan → perlu perbaikan → diajukan →
      terverifikasi berjalan dengan catatan per putaran.
- [ ] Transisi oleh peran yang salah ditolak backend.
- [ ] Galat keras (mengalir > terpasang, titik di luar desa)
      menghalangi penetapan terverifikasi.
- [ ] Peringatan akurasi > 5 m aset utama dan > 10 m SR/HU ditandai.
- [ ] Berita acara tercatat, diekspor, dan dihapus lunak beralasan.
- [ ] Hanya terverifikasi yang masuk agregat resmi.

## Tahap 3 — Lapangan offline

- [ ] Paket GeoPackage per unit terbuka di QGIS/QField; layer aset,
      pipa, SR, HU, batas desa terbaca.
- [ ] Hasil lapangan masuk staging dengan klasifikasi baru/berubah/
      duplikat/konflik/tidak berubah.
- [ ] Commit hanya menerapkan baru/berubah; konflik tidak menimpa.
- [ ] Commit pada unit terverifikasi mengembalikan status ke draf.
- [ ] Bendahara/viewer/tanpa login tidak dapat mengunduh paket.

## Tahap 4 — Neraca dan target

- [ ] Neraca contoh dapat dihitung ulang manual dari asumsi tampil.
- [ ] Data kurang berstatus belum cukup data beserta alasannya.
- [ ] Wilayah sasaran 179 desa terpisah dari bukan sasaran dan belum
      terpetakan.
- [ ] Target kosong tampil "belum diatur"; admin dapat mengatur
      target beserta sumber dan tahun.
- [ ] Ekspor csv/xlsx terbuka dan angkanya sama dengan dasbor.

## Tahap 5 — Interoperabilitas

- [ ] Ekspor SIMAMAD csv/xlsx terbuka; mode resmi hanya terverifikasi.
- [ ] GeoPackage terverifikasi terbuka di QGIS; tidak ada layer SR.
- [ ] `/api/v1/publik/agregat` tanpa login hanya agregat
      terverifikasi; tidak ada nama pelanggan/HP/pengurus.
- [ ] OGC API Features dan WFS GetFeature melayani layer publik;
      permintaan layer `sr` ditolak.
- [ ] Metadata layer publik terbaca; perubahan hanya admin.
- [ ] Permintaan publik berlebih menjawab 429 dengan Retry-After.

## Tahap 6 — Keluaran

- [ ] `/publik` tanpa login menampilkan agregat kabupaten/kecamatan/
      desa/sistem; kosong tampil "belum ada data terverifikasi".
- [ ] Landing tidak berubah dan tetap tanpa angka/SPM.
- [ ] Profil desa dan sistem PDF publik hanya terverifikasi, tanpa
      data perorangan; profil internal menuliskan status verifikasi.
- [ ] Album A3 per desa dan kecamatan terbuka, ukuran A3, peta
      skematik dan keterbatasan tertulis, SR hanya agregat.
- [ ] Impor Perumdam hanya admin; pratinjau menolak bukan poligon,
      cincin terbuka, tanpa nama, dan berkas terlalu besar.
- [ ] Layer Perumdam tampil di peta dan ringkasannya di dasbor
      publik; hapus lunak beralasan menghilangkan dari tampilan.
- [ ] Unduh peta PDF/PNG hanya editor/admin/kpspam; SR hanya dengan
      pilihan eksplisit dan peringatan data pribadi.

## Peran dan privasi lintas tahap

- [ ] Setiap peran hanya melihat menu dan data sesuai matriks README.
- [ ] Kpspam unit A tidak dapat membaca/mengubah unit B lewat UI
      maupun URL langsung.
- [ ] Tidak ada titik SR, nama pelanggan, nomor HP, dan nama
      pengurus pada seluruh keluaran publik yang diuji.
- [ ] Tampilan responsif diperiksa pada lebar ponsel dan desktop.

## Serah terima

- [ ] Dokumentasi `docs/` lengkap dan tautannya bekerja.
- [ ] Backup dibuat dan restore diuji di lingkungan uji.
- [ ] Checklist keamanan dan beban dijalankan; hasil dicatat.
- [ ] Temuan gagal mempunyai tiket dan keputusan: perbaiki sebelum
      operasional atau diterima tertulis oleh penanggung jawab.
