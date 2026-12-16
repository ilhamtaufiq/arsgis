-- Halaman workspace simulasi (/simulasi) bisa menyimpan model yang digambar
-- sendiri, bukan hanya dari jaringan arsgis atau impor .inp.
ALTER TABLE simulasi_tersimpan DROP CONSTRAINT simulasi_tersimpan_sumber_check;
ALTER TABLE simulasi_tersimpan ADD CONSTRAINT simulasi_tersimpan_sumber_check
    CHECK (sumber IN ('jaringan_arsgis', 'impor_inp', 'gambar_sendiri'));
