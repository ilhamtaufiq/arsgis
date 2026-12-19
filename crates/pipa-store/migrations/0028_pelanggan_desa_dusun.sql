-- Desa dan dusun pelanggan sebagai isian form tersendiri.
-- Sebelumnya form pelanggan tidak punya pilihan kecamatan/desa/dusun sama
-- sekali: desa hanya tersirat dari jaringan titik SR dan dusun menempel di
-- titik SR. Kolom baru aditif dan nullable; data lama tidak diubah dan
-- pelanggan lama tanpa desa/dusun tetap tampil apa adanya.
-- Kecamatan tidak disimpan terpisah: diambil dari ref_desa.kecamatan supaya
-- tidak bisa bertentangan dengan desanya.
ALTER TABLE pelanggan ADD COLUMN desa_id BIGINT REFERENCES ref_desa (id);
ALTER TABLE pelanggan ADD COLUMN dusun TEXT CHECK (dusun IS NULL OR length(btrim(dusun)) BETWEEN 1 AND 100);
CREATE INDEX pelanggan_desa_idx ON pelanggan (desa_id) WHERE desa_id IS NOT NULL;
