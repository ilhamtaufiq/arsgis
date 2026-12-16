-- Halaman workspace simulasi (/simulasi) bisa menyimpan model hasil impor
-- peta KML/KMZ/GPX, ditandai jujur sebagai impor_peta.
ALTER TABLE simulasi_tersimpan DROP CONSTRAINT simulasi_tersimpan_sumber_check;
ALTER TABLE simulasi_tersimpan ADD CONSTRAINT simulasi_tersimpan_sumber_check
    CHECK (sumber IN ('jaringan_arsgis', 'impor_inp', 'gambar_sendiri', 'impor_peta'));
