-- Kontak dan alamat rinci pelanggan: nomor HP serta RT/RW.
-- Kolom baru aditif dan nullable; data pelanggan lama tidak diubah dan tetap
-- tampil dengan nilai kosong sampai dilengkapi manual atau lewat impor.
-- CHECK di sini penjaga terakhir; aturan bentuk yang ramah pengguna ada di
-- pipa-core (`validasi_pelanggan`), termasuk pola nomor Indonesia.
ALTER TABLE pelanggan
    ADD COLUMN no_hp TEXT CHECK (
        no_hp IS NULL OR (
            char_length(btrim(no_hp)) BETWEEN 9 AND 20
            AND no_hp ~ '^\+?[0-9][0-9 -]*[0-9]$'
        )
    ),
    ADD COLUMN rt TEXT CHECK (
        rt IS NULL OR (char_length(btrim(rt)) BETWEEN 1 AND 6 AND rt ~ '^[A-Za-z0-9]+$')
    ),
    ADD COLUMN rw TEXT CHECK (
        rw IS NULL OR (char_length(btrim(rw)) BETWEEN 1 AND 6 AND rw ~ '^[A-Za-z0-9]+$')
    );
