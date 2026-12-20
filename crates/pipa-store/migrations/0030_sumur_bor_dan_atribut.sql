-- Jenis sumur_bor: sumur bor sebagai aset sumber tersendiri, dipisah dari intake.
-- Tidak ada pemindahan data: aset intake existing (termasuk yang namanya menyebut
-- sumur bor) tetap berjenis intake sampai diubah manual oleh pengelola.
-- Sekalian atribut aditif untuk pompa dan sumur bor. Semua kolom baru nullable,
-- jadi data lama tidak berubah.

-- 1. Izinkan jenis baru di features dan import_staging. Nama CHECK sama dengan migrasi 0010, 0022, dan 0023.
ALTER TABLE features DROP CONSTRAINT features_feature_type_check;
ALTER TABLE features ADD CONSTRAINT features_feature_type_check
    CHECK (feature_type IN ('pipa', 'valve', 'reservoir', 'sr', 'bronkaptering',
                            'bak_penahan_tekanan', 'menara_air', 'hidran_umum', 'intake', 'pompa', 'meter_induk',
                            'tapping', 'mata_air', 'sumur_bor'));

ALTER TABLE import_staging DROP CONSTRAINT import_staging_feature_type_check;
ALTER TABLE import_staging ADD CONSTRAINT import_staging_feature_type_check
    CHECK (feature_type IN ('pipa', 'valve', 'reservoir', 'sr', 'bronkaptering',
                            'bak_penahan_tekanan', 'menara_air', 'hidran_umum', 'intake', 'pompa', 'meter_induk',
                            'tapping', 'mata_air', 'sumur_bor'));

-- 2. Atribut pompa (head dan daya) dan sumur bor (kedalaman dan jenis pompa).
-- Rentang wajar sama dengan validasi pipa-core; CHECK di sini penjaga terakhir.
-- Satuan ada di nama kolom agar tidak perlu kamus tambahan.
ALTER TABLE features
    ADD COLUMN head_m      NUMERIC CHECK (head_m IS NULL OR (head_m > 0 AND head_m <= 1000)),
    ADD COLUMN daya_kw     NUMERIC CHECK (daya_kw IS NULL OR (daya_kw > 0 AND daya_kw <= 10000)),
    ADD COLUMN kedalaman_m NUMERIC CHECK (kedalaman_m IS NULL OR (kedalaman_m > 0 AND kedalaman_m <= 1000)),
    ADD COLUMN jenis_pompa TEXT CHECK (jenis_pompa IS NULL OR char_length(btrim(jenis_pompa)) BETWEEN 1 AND 100);
