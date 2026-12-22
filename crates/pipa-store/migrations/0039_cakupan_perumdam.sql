-- Keluaran dan kesiapan serah terima (penyesuaian KAK Database SPAM
-- Perdesaan 2027 tahap 6; acuan Bagian 6.1, 11, 12). Migrasi aditif:
-- dua tabel baru layer cakupan layanan Perumdam, data existing tidak
-- diubah, dipindah, atau ditulis ulang.
--
-- Dasbor publik agregat, profil desa/sistem, dan album peta A3
-- dihitung saat dibaca dari data tahap 1-5 dan tidak disimpan, supaya
-- tidak basi bila data dikoreksi. Yang disimpan hanya cakupan
-- Perumdam hasil impor GeoJSON admin: nama wilayah, geometri
-- Polygon/MultiPolygon (JSONB GeoJSON tervalidasi pipa-core sebelum
-- simpan; CHECK di bawah penjaga kedua), sumber, tanggal data,
-- catatan, luas pendekatan km2, dan riwayat unggahnya.
--
-- Tidak ada data awal: tabel kosong sampai admin mengimpor data
-- cakupan Perumdam yang sebenarnya. Penghapusan lunak beralasan oleh
-- admin; baris terhapus tidak tampil di peta/dasbor publik.

CREATE TABLE cakupan_perumdam (
    id            BIGSERIAL PRIMARY KEY,
    nama_wilayah  TEXT NOT NULL CHECK (length(btrim(nama_wilayah)) >= 1),
    geometri      JSONB NOT NULL
                  CHECK (geometri->>'type' IN ('Polygon', 'MultiPolygon')),
    sumber        TEXT NOT NULL CHECK (length(btrim(sumber)) >= 1),
    tanggal_data  DATE NOT NULL,
    catatan       TEXT CHECK (length(btrim(catatan)) >= 1),
    luas_km2      DOUBLE PRECISION NOT NULL CHECK (luas_km2 > 0),
    batch_id      TEXT NOT NULL,
    diunggah_oleh TEXT NOT NULL,
    diunggah_pada TIMESTAMPTZ NOT NULL DEFAULT now(),
    dihapus_pada  TIMESTAMPTZ,
    dihapus_oleh  TEXT,
    alasan_hapus  TEXT CHECK (length(btrim(alasan_hapus)) >= 1),
    CHECK ((dihapus_pada IS NULL) = (dihapus_oleh IS NULL)),
    CHECK ((dihapus_pada IS NULL) = (alasan_hapus IS NULL))
);

CREATE INDEX cakupan_perumdam_aktif_idx
    ON cakupan_perumdam (nama_wilayah)
    WHERE dihapus_pada IS NULL;

-- Riwayat unggah: satu baris per impor admin (termasuk yang seluruh
-- wilayahnya kemudian dihapus lunak), untuk audit sumber data.
CREATE TABLE cakupan_perumdam_riwayat (
    id             BIGSERIAL PRIMARY KEY,
    batch_id       TEXT NOT NULL UNIQUE,
    sumber         TEXT NOT NULL,
    tanggal_data   DATE NOT NULL,
    catatan        TEXT,
    jumlah_fitur   INTEGER NOT NULL CHECK (jumlah_fitur >= 1),
    jumlah_titik   INTEGER NOT NULL CHECK (jumlah_titik >= 1),
    total_luas_km2 DOUBLE PRECISION NOT NULL CHECK (total_luas_km2 > 0),
    diunggah_oleh  TEXT NOT NULL,
    diunggah_pada  TIMESTAMPTZ NOT NULL DEFAULT now()
);
