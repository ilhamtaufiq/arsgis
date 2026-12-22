# Kamus Data arsgis — Penyesuaian KAK Database SPAM Perdesaan 2027

Dokumen ini menjelaskan entitas dan field utama tahap 1–6. Definisi
otoritatif tetap berkas migrasi di `crates/pipa-store/migrations/` dan
validasi di `crates/pipa-core/src/`. Migrasi selalu aditif; data
existing tidak diubah oleh tahap 1–6.

## Prinsip data

- Satu **sistem/unit SPAM** adalah baris `networks`. Seluruh data
  tahap 1–6 menempel ke sistem lewat `network_id`, kecuali layer
  wilayah (batas desa, cakupan Perumdam) dan konfigurasi global.
- **Titik SR dan data pelanggan perorangan tidak pernah masuk**
  agregat publik, profil publik, album peta, ekspor SIMAMAD,
  GeoPackage terverifikasi, OGC/WFS, maupun dasbor publik. SR tampil
  publik hanya sebagai jumlah agregat.
- Hanya sistem berstatus **terverifikasi** (tahap 2) yang masuk
  agregat resmi dan keluaran publik.
- Nilai kosong berarti belum diisi. Sistem tidak mengarang angka
  pengganti; tampilan menyatakan "belum diisi" atau "belum ada data".

## Tahap 1 — Model SIMAMAD dan kinerja periodik (migrasi 0034)

### `simamad_sistem` — identitas sistem, satu baris per unit

| Field | Arti |
| --- | --- |
| `network_id` | Unit SPAM pemilik data (unik) |
| `kode_simspam` | Kode/ID SIMSPAM, unik antar unit bila terisi |
| `kode_kemendagri_desa` | Kode wilayah Kemendagri desa, format `prov.kab.kec.desa` (mis. `32.03.01.2001`); berdampingan dengan kode BPS existing yang tidak diubah |
| `bentuk_pengelola` | `kpspam`, `bum_desa`, `pokmas`, `unit_desa`, atau `lainnya` |
| `dasar_pembentukan`, `tahun_pembentukan` | Dasar hukum/keputusan pembentukan dan tahunnya |
| `status_keaktifan` | Keaktifan pengelola/sistem |
| `catatan`, `dibuat_oleh/pada`, `diperbarui_oleh/pada` | Catatan dan audit |

### `simamad_kinerja_triwulan` — kinerja per triwulan per sistem

Kunci unik (`network_id`, `tahun`, `triwulan`).

| Field | Arti |
| --- | --- |
| `sr_terpasang`, `sr_mengalir` | Sambungan rumah terpasang dan yang mengalir |
| `hu_terpasang`, `hu_mengalir` | Hidran umum terpasang/mengalir |
| `ku_terpasang`, `ku_mengalir` | Kran umum terpasang/mengalir |
| `kk_sr`, `jiwa_sr` | KK dan jiwa terlayani lewat SR |
| `kk_non_sr`, `jiwa_non_sr` | KK dan jiwa terlayani non-SR (HU/KU) |
| `kontinuitas_jam_per_hari` | Jam layanan per hari |
| `iuran_terkumpul_rp`, `biaya_om_rp` | Agregat manual historis (rupiah bulat); turunan keuangan transaksional KPSPAM dihitung saat dibaca dan tidak ditulis ganda |
| `jumlah_pembayar` | Jumlah pembayar iuran pada triwulan itu |

Status keberfungsian **dihitung, tidak disimpan**: mengalir/terpasang
di bawah 40% = tidak berfungsi, 40–80% = berfungsi sebagian, di atas
80% = berfungsi baik. Dasarnya SR, atau HU/KU bila sistem tidak punya
SR. Tanpa dasar yang terisi statusnya "belum dinilai".

### `simamad_kualitas_air` — pemeriksaan kualitas air

`tanggal_pemeriksaan`, `hasil` (`memenuhi`, `tidak_memenuhi`,
`belum_diuji`), `parameter_tidak_memenuhi` (wajib bila tidak
memenuhi), catatan, audit, hapus lunak beralasan
(`hapus_alasan`, `dihapus_oleh`, `dihapus_pada`).

### `simamad_sumber_air` — sumber air per sistem

`nama_sumber`, `jenis_sumber`, `debit_hujan_lps` dan
`debit_kemarau_lps` (liter/detik), `metode_pengukuran` dan
`tanggal_pengukuran` (wajib bila debit terisi), `status_izin`,
`ada_konflik` beserta `keterangan_konflik`, catatan, audit, hapus
lunak beralasan.

### `simamad_riwayat`

Snapshot sebelum/sesudah setiap perubahan tahap 1 beserta pelaku dan
waktu; dipakai audit, tidak diedit dari UI.

## Tahap 2 — Verifikasi berjenjang (migrasi 0035)

### `verifikasi_data` — status per sistem

| Field | Arti |
| --- | --- |
| `status` | `draf`, `diajukan`, `perlu_perbaikan`, `terverifikasi` |
| `tahap` | Tahap pemegang berkas pada alur desa/KPSPAM → fasilitator/operator → Dinas |
| `putaran` | Nomor putaran pengajuan |
| `diajukan_oleh/pada`, `diperiksa_oleh/pada`, `ditetapkan_oleh/pada` | Audit alur |

Unit yang belum pernah mengajukan dibaca sebagai draf tanpa baris
baru, sehingga data existing tidak berubah.

### `verifikasi_riwayat`

Setiap transisi: aksi, status dan tahap sebelum/sesudah, catatan
koreksi, snapshot hasil validasi otomatis (`hasil_validasi` JSON),
pelaku, peran, waktu.

### `verifikasi_berita_acara`

Berita acara verifikasi per desa: `nomor`, `tanggal`, `tempat`,
`nama_kepala_desa`, `nama_ketua_pengelola`, `status`
(`belum_ditandatangani`/`ditandatangani`), catatan, hapus lunak
beralasan. Nama penandatangan adalah data internal dan tidak masuk
keluaran publik.

### `metadata_akurasi_titik` — akurasi per titik aset/SR

`feature_id`, `akurasi_m` (meter), `metode`, `alat_aplikasi`,
`waktu_ambil`, `foto_bercap_waktu`, `foto_ref`, catatan. Batas KAK:
5 m aset utama, 10 m SR/HU; tepat di batas masih memenuhi, melebihi
batas ditandai sebagai peringatan.

## Tahap 3 — Pipeline lapangan QField (migrasi 0036)

- `qfield_impor_batch`: satu unggahan hasil lapangan per unit —
  nama berkas, format (`geopackage`/`geojson`), status staging,
  ringkasan klasifikasi, status verifikasi sebelum/sesudah commit,
  audit commit/batal.
- `qfield_impor_baris`: per baris staging — layer, jenis fitur,
  `arsgis_id`/`kode_aset` pasangan server, klasifikasi
  (baru/berubah/duplikat/konflik/tidak berubah), alasan, perubahan,
  peringatan, data atribut, geometri, sidik ekspor saat staging, dan
  hasil commit. Commit hanya menerapkan baris baru/berubah dan
  mengembalikan unit diajukan/terverifikasi ke draf untuk verifikasi
  ulang.

Paket lapangan berisi titik SR, karena itu hanya editor/admin dan
kpspam unit tugas yang dapat mengunduh/mengunggah/commit.

## Tahap 4 — Neraca air dan dasbor target (migrasi 0037)

- `sasaran_desa_kak`: daftar acuan 179 desa/kelurahan sasaran
  Lampiran 1 KAK — `kode_kemendagri`, `wilayah` (Cianjur
  Utara/Tengah), `kecamatan`, `desa`, `status_desa`, `sumber`.
  Pemetaan sistem lewat kode Kemendagri atau nama kecamatan-desa yang
  cocok persis; selain itu "belum terpetakan", tidak ditebak.
- `neraca_pengaturan`: asumsi resmi tunggal — standar
  liter/orang/hari (bawaan 60), kehilangan air persen (bawaan asumsi
  20), jiwa per SR; hanya admin yang menyimpan.
- `target_capaian`: target terkonfigurasi — `sumber` (Jakstrada, SPM
  RPJMD, RISPAM, lainnya), `tahun`, `cakupan_wilayah`, kecamatan atau
  kode desa sasaran, `target_persen`/`target_jiwa`/`target_sr`,
  keterangan, audit, hapus lunak. Target kosong ditampilkan "belum
  diatur", bukan angka karangan.

Neraca per sistem dihitung saat dibaca: debit andal musim kemarau,
kebutuhan, sisa kapasitas, tingkat pemanfaatan, potensi penambahan
SR. Data kurang berstatus belum cukup data beserta alasannya.

## Tahap 5 — Interoperabilitas (migrasi 0038)

- `metadata_layer`: metadata per layer/ekspor — `kode` (kunci),
  `judul`, `keterangan`, `sumber`, `penanggung_jawab`, `lisensi`,
  `atribusi`, `publik`, audit. Seed empat layer publik (`aset`,
  `pipa`, `hidran_umum`, `batas_desa`) dan dua ekspor
  (`ekspor_simamad`, `ekspor_geopackage`). Tidak ada baris `sr`.
- Ekspor SIMAMAD csv/xlsx, GeoPackage terverifikasi, API publik
  agregat, OGC API Features, dan WFS dihitung saat dibaca dari data
  tahap 1–2; tidak disimpan.

## Tahap 6 — Keluaran (migrasi 0039)

### `cakupan_perumdam` — wilayah layanan Perumdam

| Field | Arti |
| --- | --- |
| `nama_wilayah` | Nama wilayah cakupan dari `properties.nama_wilayah`/`nama` GeoJSON |
| `geometri` | GeoJSON Polygon/MultiPolygon tervalidasi (JSONB) |
| `sumber`, `tanggal_data`, `catatan` | Provenans impor admin |
| `luas_km2` | Luas pendekatan dari geometri; bukan pengukuran resmi |
| `batch_id` | Penanda satu unggahan |
| `diunggah_oleh/pada` | Audit unggah |
| `dihapus_pada/oleh`, `alasan_hapus` | Hapus lunak beralasan oleh admin |

Tabel kosong sampai admin mengimpor; tidak ada data awal karangan.

### `cakupan_perumdam_riwayat`

Satu baris per impor: batch, sumber, tanggal data, catatan, jumlah
fitur, jumlah titik sudut, total luas pendekatan, pengunggah, waktu.

Dasbor publik (`/publik`), profil desa/sistem PDF, album peta A3, dan
unduhan peta dihitung/dirender saat diminta dari data tahap 1–6 dan
tidak disimpan.

## Entitas existing yang dipakai tahap 1–6

- `networks`, `features` (aset, pipa, SR, HU; geometri PostGIS),
  `ref_desa`, `ref_batas_desa`, `users`, `user_networks` (penugasan
  unit akun kpspam).
- KPSPAM: `pelanggan`, keuangan transaksional
  (`keuangan_tarif/bacaan/tagihan/pembayaran/kas/alokasi`), profil
  (`profil_kpspam` dan dokumen/RPAM/SDM terkait). Data pelanggan dan
  keuangan perorangan tidak masuk keluaran publik.
- `layer_catalog`: katalog layer peta existing beserta `min_role`.
