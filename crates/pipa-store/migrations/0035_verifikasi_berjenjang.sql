-- Verifikasi berjenjang data SPAM per sistem/desa (penyesuaian KAK
-- Database SPAM Perdesaan 2027 tahap 2; acuan diagram tahapan hal. 10,
-- Desk Input dan Verifikasi, Formulir A-G). Migrasi aditif: tabel baru
-- saja, data existing tidak diubah, dipindah, atau ditulis ulang, dan
-- tidak ada data awal yang di-seed. Unit yang belum pernah mengajukan
-- tidak punya baris di verifikasi_data dan dibaca sebagai status 'draf'
-- tahap 'pengaju' oleh aplikasi, jadi migrasi ini tidak menulis apa pun
-- ke data lama.
--
-- Alur: desa/KPSPAM mengajukan (draf/perlu_perbaikan -> diajukan tahap
-- fasilitator), fasilitator/operator (editor) mengembalikan dengan
-- catatan koreksi (perlu_perbaikan) atau meneruskan (diajukan tahap
-- dinas), Dinas (admin) menetapkan terverifikasi. Hanya status
-- 'terverifikasi' yang masuk agregat resmi tahap 4-6; tampilan internal
-- menandai status lain sebagai belum terverifikasi. Aturan transisi dan
-- peran ditegakkan pipa-core::verifikasi, CHECK di sini penjaga terakhir
-- kombinasi status/tahap.

CREATE TABLE verifikasi_data (
    network_id       BIGINT PRIMARY KEY REFERENCES networks (id),
    status           TEXT NOT NULL DEFAULT 'draf'
                     CHECK (status IN ('draf', 'diajukan', 'perlu_perbaikan', 'terverifikasi')),
    -- Tahap pemeriksaan saat status 'diajukan': fasilitator lalu dinas.
    -- 'pengaju' berarti bola di desa/KPSPAM, 'selesai' berarti terverifikasi.
    tahap            TEXT NOT NULL DEFAULT 'pengaju'
                     CHECK (tahap IN ('pengaju', 'fasilitator', 'dinas', 'selesai')),
    -- Putaran pengajuan: naik setiap kali data diajukan.
    putaran          INTEGER NOT NULL DEFAULT 0 CHECK (putaran >= 0),
    diajukan_oleh    TEXT,
    diajukan_pada    TIMESTAMPTZ,
    diperiksa_oleh   TEXT,
    diperiksa_pada   TIMESTAMPTZ,
    ditetapkan_oleh  TEXT,
    ditetapkan_pada  TIMESTAMPTZ,
    diperbarui_oleh  TEXT NOT NULL,
    diperbarui_pada  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (
        (status IN ('draf', 'perlu_perbaikan') AND tahap = 'pengaju')
        OR (status = 'diajukan' AND tahap IN ('fasilitator', 'dinas'))
        OR (status = 'terverifikasi' AND tahap = 'selesai')
    )
);
-- Penyaring agregat resmi tahap 4-6: hanya baris terverifikasi.
CREATE INDEX verifikasi_data_status_idx ON verifikasi_data (status, network_id);

-- Riwayat setiap transisi beserta catatan koreksi per putaran dan
-- snapshot hasil validasi otomatis saat transisi terjadi.
CREATE TABLE verifikasi_riwayat (
    id             BIGSERIAL PRIMARY KEY,
    network_id     BIGINT NOT NULL REFERENCES networks (id),
    putaran        INTEGER NOT NULL CHECK (putaran >= 0),
    aksi           TEXT NOT NULL CHECK (aksi IN (
                       'ajukan', 'kembalikan', 'teruskan',
                       'tetapkan_terverifikasi', 'buka_kembali')),
    status_sebelum TEXT NOT NULL CHECK (status_sebelum IN (
                       'draf', 'diajukan', 'perlu_perbaikan', 'terverifikasi')),
    status_sesudah TEXT NOT NULL CHECK (status_sesudah IN (
                       'draf', 'diajukan', 'perlu_perbaikan', 'terverifikasi')),
    tahap_sebelum  TEXT NOT NULL CHECK (tahap_sebelum IN (
                       'pengaju', 'fasilitator', 'dinas', 'selesai')),
    tahap_sesudah  TEXT NOT NULL CHECK (tahap_sesudah IN (
                       'pengaju', 'fasilitator', 'dinas', 'selesai')),
    catatan        TEXT,
    -- Hasil validasi otomatis (daftar temuan galat/peringatan) saat
    -- transisi; snapshot supaya keputusan lama bisa ditelusur.
    hasil_validasi JSONB NOT NULL DEFAULT '[]'::jsonb,
    pelaku         TEXT NOT NULL,
    peran          TEXT NOT NULL,
    dibuat_pada    TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Pengembalian dan pembukaan kembali wajib beralasan tertulis.
    CHECK (aksi NOT IN ('kembalikan', 'buka_kembali')
           OR (catatan IS NOT NULL AND length(btrim(catatan)) >= 1))
);
CREATE INDEX verifikasi_riwayat_unit_idx
    ON verifikasi_riwayat (network_id, dibuat_pada DESC, id DESC);

-- Berita acara verifikasi per desa/sistem: penandatangan kepala desa dan
-- ketua pengelola, tanggal, dan status penandatanganan. Dapat diekspor
-- (csv) dan dicetak dari tab Verifikasi. Satu unit boleh punya lebih dari
-- satu berita acara (per putaran/periode); hapus lunak beralasan.
CREATE TABLE verifikasi_berita_acara (
    id                  BIGSERIAL PRIMARY KEY,
    network_id          BIGINT NOT NULL REFERENCES networks (id),
    nomor               TEXT CHECK (length(btrim(nomor)) >= 1),
    tanggal             DATE NOT NULL,
    tempat              TEXT CHECK (length(btrim(tempat)) >= 1),
    nama_kepala_desa    TEXT NOT NULL CHECK (length(btrim(nama_kepala_desa)) >= 1),
    nama_ketua_pengelola TEXT NOT NULL CHECK (length(btrim(nama_ketua_pengelola)) >= 1),
    status              TEXT NOT NULL DEFAULT 'belum_ditandatangani'
                        CHECK (status IN ('belum_ditandatangani', 'ditandatangani')),
    catatan             TEXT,
    dibuat_oleh         TEXT NOT NULL,
    dibuat_pada         TIMESTAMPTZ NOT NULL DEFAULT now(),
    diperbarui_oleh     TEXT NOT NULL,
    diperbarui_pada     TIMESTAMPTZ NOT NULL DEFAULT now(),
    hapus_alasan        TEXT,
    dihapus_oleh        TEXT,
    dihapus_pada        TIMESTAMPTZ
);
CREATE INDEX verifikasi_berita_acara_unit_idx
    ON verifikasi_berita_acara (network_id, dihapus_pada, tanggal DESC, id DESC);

-- Metadata akurasi per titik aset/SR: akurasi meter, metode, alat atau
-- aplikasi, waktu ambil, dan foto bercap waktu bila ada. Satu baris per
-- fitur titik (features); titik SR adalah fitur 'sr' yang sama dengan
-- yang terhubung ke pelanggan, jadi metadata ini juga metadata SR
-- pelanggan tanpa menduplikasi data perorangan. Batas akurasi KAK
-- (5 m aset utama, 10 m SR/HU) dinilai di pipa-core::verifikasi, bukan
-- CHECK, supaya titik yang melebihi batas tetap tercatat dan ditandai.
CREATE TABLE metadata_akurasi_titik (
    feature_id        BIGINT PRIMARY KEY REFERENCES features (id),
    akurasi_m         DOUBLE PRECISION CHECK (akurasi_m > 0 AND akurasi_m <= 100000),
    metode            TEXT CHECK (metode IN (
                          'gnss_ponsel', 'gps_genggam', 'total_station',
                          'digitasi_peta', 'perkiraan', 'lainnya')),
    alat_aplikasi     TEXT CHECK (length(btrim(alat_aplikasi)) >= 1),
    waktu_ambil       TIMESTAMPTZ,
    foto_bercap_waktu BOOLEAN NOT NULL DEFAULT false,
    -- Referensi foto bercap waktu (nama berkas atau keterangan lokasi
    -- simpan); berkas foto sendiri tidak dipindah ke tabel ini.
    foto_ref          TEXT CHECK (length(btrim(foto_ref)) >= 1),
    catatan           TEXT,
    dibuat_oleh       TEXT NOT NULL,
    dibuat_pada       TIMESTAMPTZ NOT NULL DEFAULT now(),
    diperbarui_oleh   TEXT NOT NULL,
    diperbarui_pada   TIMESTAMPTZ NOT NULL DEFAULT now()
);
