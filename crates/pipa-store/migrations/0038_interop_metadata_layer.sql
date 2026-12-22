-- Interoperabilitas (penyesuaian KAK Database SPAM Perdesaan 2027
-- tahap 5; acuan Bagian 6.1 Interoperabilitas, 6.2, 6.3). Migrasi
-- aditif: satu tabel baru beserta seed metadata layer, data existing
-- tidak diubah, dipindah, atau ditulis ulang.
--
-- Ekspor variabel SIMSPAM/SIMAMAD, ekspor GeoPackage layer
-- terverifikasi, API publik agregat, dan layanan OGC API Features /
-- WFS dihitung saat dibaca dari data tahap 1-2 dan tidak disimpan,
-- supaya tidak basi bila data dikoreksi. Yang disimpan hanya metadata
-- per layer: sumber, tanggal pemutakhiran (diperbarui_pada),
-- penanggung jawab, lisensi, dan atribusi.
--
-- Baris publik = layer yang dilayani tanpa login (aset non-SR, pipa,
-- hidran umum, batas desa dari unit terverifikasi saja). Titik SR
-- tidak punya baris metadata karena tidak pernah dilayani ke publik
-- maupun diekspor sebagai layer geospasial tahap ini. Baris ekspor
-- (publik = false) hanya dibaca peran internal dan diubah admin.

CREATE TABLE metadata_layer (
    kode             TEXT PRIMARY KEY CHECK (kode ~ '^[a-z][a-z0-9_]{0,63}$'),
    judul            TEXT NOT NULL CHECK (length(btrim(judul)) >= 1),
    keterangan       TEXT CHECK (length(btrim(keterangan)) >= 1),
    sumber           TEXT NOT NULL CHECK (length(btrim(sumber)) >= 1),
    penanggung_jawab TEXT NOT NULL CHECK (length(btrim(penanggung_jawab)) >= 1),
    lisensi          TEXT NOT NULL CHECK (length(btrim(lisensi)) >= 1),
    atribusi         TEXT NOT NULL CHECK (length(btrim(atribusi)) >= 1),
    publik           BOOLEAN NOT NULL DEFAULT false,
    diperbarui_oleh  TEXT NOT NULL,
    diperbarui_pada  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Seed awal. Nilai sumber/penanggung jawab/lisensi/atribusi adalah
-- keterangan awal yang jujur dan dapat diubah admin dari halaman
-- Interoperabilitas; lisensi kode arsgis MIT tidak berarti data bebas
-- dipakai di luar kewenangan instansi terkait.
INSERT INTO metadata_layer
    (kode, judul, keterangan, sumber, penanggung_jawab, lisensi, atribusi, publik, diperbarui_oleh)
VALUES
    ('aset', 'Aset SPAM non-SR',
     'Aset titik SPAM selain sambungan rumah dan hidran umum (reservoir, bronkaptering, BPT, menara air, intake, pompa, meter induk, tapping, mata air, sumur bor, valve) dari unit berstatus terverifikasi. Titik SR tidak termasuk.',
     'Data aset arsgis dari unit SPAM berstatus terverifikasi (verifikasi berjenjang tahap 2)',
     'Bidang Air Minum dan Sanitasi, Dinas Perumahan dan Kawasan Permukiman Kabupaten Cianjur',
     'Data mengikuti kewenangan instansi terkait; kode arsgis berlisensi MIT',
     'arumanis — Arumanis Geographic Information System (arsgis)',
     true, 'seed migrasi 0038'),
    ('pipa', 'Jaringan pipa SPAM',
     'Garis jaringan pipa transmisi dan distribusi SPAM dari unit berstatus terverifikasi.',
     'Data jaringan pipa arsgis dari unit SPAM berstatus terverifikasi (verifikasi berjenjang tahap 2)',
     'Bidang Air Minum dan Sanitasi, Dinas Perumahan dan Kawasan Permukiman Kabupaten Cianjur',
     'Data mengikuti kewenangan instansi terkait; kode arsgis berlisensi MIT',
     'arumanis — Arumanis Geographic Information System (arsgis)',
     true, 'seed migrasi 0038'),
    ('hidran_umum', 'Hidran umum',
     'Titik hidran umum SPAM dari unit berstatus terverifikasi.',
     'Data aset arsgis dari unit SPAM berstatus terverifikasi (verifikasi berjenjang tahap 2)',
     'Bidang Air Minum dan Sanitasi, Dinas Perumahan dan Kawasan Permukiman Kabupaten Cianjur',
     'Data mengikuti kewenangan instansi terkait; kode arsgis berlisensi MIT',
     'arumanis — Arumanis Geographic Information System (arsgis)',
     true, 'seed migrasi 0038'),
    ('batas_desa', 'Batas desa',
     'Poligon batas desa layanan unit SPAM berstatus terverifikasi.',
     'GeoJSON batas desa BPS yang dimuat ke arsgis (ref_batas_desa), disaring ke desa unit terverifikasi',
     'Bidang Air Minum dan Sanitasi, Dinas Perumahan dan Kawasan Permukiman Kabupaten Cianjur',
     'Mengikuti ketentuan sumber batas desa; kode arsgis berlisensi MIT',
     'arumanis — Arumanis Geographic Information System (arsgis); batas desa BPS',
     true, 'seed migrasi 0038'),
    ('ekspor_simamad', 'Ekspor variabel SIMSPAM/SIMAMAD per sistem',
     'Tabel per sistem (csv/xlsx): identitas SIMSPAM dan kode Kemendagri, kinerja triwulan terakhir, kualitas air terakhir, dan debit sumber. Agregat per sistem, tanpa data pelanggan perorangan.',
     'Model SIMAMAD dan kinerja periodik arsgis (tahap 1) beserta status verifikasi tahap 2 dan turunan keuangan transaksional KPSPAM',
     'Bidang Air Minum dan Sanitasi, Dinas Perumahan dan Kawasan Permukiman Kabupaten Cianjur',
     'Data mengikuti kewenangan instansi terkait; kode arsgis berlisensi MIT',
     'arumanis — Arumanis Geographic Information System (arsgis)',
     false, 'seed migrasi 0038'),
    ('ekspor_geopackage', 'Ekspor GeoPackage layer terverifikasi',
     'GeoPackage layer aset non-SR, pipa, hidran umum, dan batas desa dari unit terverifikasi, beserta tabel metadata layer. Tanpa titik SR. Shapefile tidak disediakan; GeoPackage adalah format geospasial ekspor.',
     'Data aset dan jaringan arsgis dari unit SPAM berstatus terverifikasi (verifikasi berjenjang tahap 2)',
     'Bidang Air Minum dan Sanitasi, Dinas Perumahan dan Kawasan Permukiman Kabupaten Cianjur',
     'Data mengikuti kewenangan instansi terkait; kode arsgis berlisensi MIT',
     'arumanis — Arumanis Geographic Information System (arsgis)',
     false, 'seed migrasi 0038');
