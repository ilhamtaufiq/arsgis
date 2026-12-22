-- Model data SIMAMAD dan kinerja periodik per sistem/unit SPAM
-- (penyesuaian KAK Database SPAM Perdesaan 2027 tahap 1; acuan Komponen B
-- dan Bagian 6.3). Migrasi aditif: tabel baru saja, data existing tidak
-- diubah, dipindah, atau ditulis ulang, dan tidak ada data awal yang
-- di-seed. Keuangan transaksional KPSPAM (migrasi 0032) tetap sumber
-- tagihan/pembayaran/kas; agregat triwulan manual di sini hanya untuk data
-- historis, turunan triwulan dari transaksional dihitung saat dibaca dan
-- tidak ditulis ganda.
-- Semua uang BIGINT rupiah penuh. Status keberfungsian tidak disimpan:
-- dihitung pipa-core dari ambang KAK (<40% tidak berfungsi, 40-80%
-- berfungsi sebagian, >80% berfungsi baik) supaya tidak basi bila angka
-- kinerja dikoreksi.

-- Identitas sistem/unit untuk SIMSPAM/SIMAMAD: kode SIMSPAM, pemetaan kode
-- wilayah Kemendagri desa layanan (berdampingan kode BPS existing di
-- ref_desa, yang tidak diubah), bentuk pengelola, dasar pembentukan, dan
-- status keaktifan. Satu baris per unit; bidang kosong berarti belum diisi.
CREATE TABLE simamad_sistem (
    id                      BIGSERIAL PRIMARY KEY,
    network_id              BIGINT NOT NULL UNIQUE REFERENCES networks (id),
    kode_simspam            TEXT CHECK (kode_simspam ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$'),
    -- Kode wilayah Kemendagri desa: provinsi.kabupaten.kecamatan.desa,
    -- contoh 32.03.01.2001. Format dijaga di sini, kebenaran pemetaannya
    -- tanggung jawab pengisi dan verifikasi tahap berikutnya.
    kode_kemendagri_desa    TEXT CHECK (kode_kemendagri_desa ~ '^[0-9]{2}\.[0-9]{2}\.[0-9]{2}\.[0-9]{4}$'),
    bentuk_pengelola        TEXT CHECK (bentuk_pengelola IN (
                                'kpspam', 'bum_desa', 'pokmas', 'unit_desa', 'lainnya')),
    dasar_pembentukan       TEXT CHECK (length(btrim(dasar_pembentukan)) >= 1),
    tahun_pembentukan       INTEGER CHECK (tahun_pembentukan BETWEEN 1900 AND 2100),
    status_keaktifan        TEXT CHECK (status_keaktifan IN (
                                'aktif', 'tidak_aktif', 'belum_beroperasi')),
    catatan                 TEXT,
    dibuat_oleh             TEXT NOT NULL,
    dibuat_pada             TIMESTAMPTZ NOT NULL DEFAULT now(),
    diperbarui_oleh         TEXT NOT NULL,
    diperbarui_pada         TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Kode SIMSPAM unik antar unit bila terisi; kosong boleh banyak.
CREATE UNIQUE INDEX simamad_sistem_kode_simspam_uniq
    ON simamad_sistem (kode_simspam) WHERE kode_simspam IS NOT NULL;

-- Kinerja satu sistem per triwulan. Angka mengalir tidak boleh melebihi
-- terpasang; jumlah pembayar tidak boleh melebihi SR terpasang bila
-- keduanya terisi. Iuran dan biaya O/M adalah agregat manual triwulan
-- (data historis sebelum keuangan transaksional dipakai).
CREATE TABLE simamad_kinerja_triwulan (
    id                          BIGSERIAL PRIMARY KEY,
    network_id                  BIGINT NOT NULL REFERENCES networks (id),
    tahun                       INTEGER NOT NULL CHECK (tahun BETWEEN 2000 AND 2100),
    triwulan                    INTEGER NOT NULL CHECK (triwulan BETWEEN 1 AND 4),
    sr_terpasang                BIGINT CHECK (sr_terpasang BETWEEN 0 AND 10000000),
    sr_mengalir                 BIGINT CHECK (sr_mengalir BETWEEN 0 AND 10000000),
    hu_terpasang                BIGINT CHECK (hu_terpasang BETWEEN 0 AND 1000000),
    hu_mengalir                 BIGINT CHECK (hu_mengalir BETWEEN 0 AND 1000000),
    ku_terpasang                BIGINT CHECK (ku_terpasang BETWEEN 0 AND 1000000),
    ku_mengalir                 BIGINT CHECK (ku_mengalir BETWEEN 0 AND 1000000),
    kk_sr                       BIGINT CHECK (kk_sr BETWEEN 0 AND 10000000),
    jiwa_sr                     BIGINT CHECK (jiwa_sr BETWEEN 0 AND 100000000),
    kk_non_sr                   BIGINT CHECK (kk_non_sr BETWEEN 0 AND 10000000),
    jiwa_non_sr                 BIGINT CHECK (jiwa_non_sr BETWEEN 0 AND 100000000),
    kontinuitas_jam_per_hari    DOUBLE PRECISION
                                CHECK (kontinuitas_jam_per_hari BETWEEN 0 AND 24),
    iuran_terkumpul_rp          BIGINT CHECK (iuran_terkumpul_rp BETWEEN 0 AND 1000000000000),
    biaya_om_rp                 BIGINT CHECK (biaya_om_rp BETWEEN 0 AND 1000000000000),
    jumlah_pembayar             BIGINT CHECK (jumlah_pembayar BETWEEN 0 AND 10000000),
    catatan                     TEXT,
    dibuat_oleh                 TEXT NOT NULL,
    dibuat_pada                 TIMESTAMPTZ NOT NULL DEFAULT now(),
    diperbarui_oleh             TEXT NOT NULL,
    diperbarui_pada             TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (network_id, tahun, triwulan),
    CHECK (sr_mengalir IS NULL OR (sr_terpasang IS NOT NULL AND sr_mengalir <= sr_terpasang)),
    CHECK (hu_mengalir IS NULL OR (hu_terpasang IS NOT NULL AND hu_mengalir <= hu_terpasang)),
    CHECK (ku_mengalir IS NULL OR (ku_terpasang IS NOT NULL AND ku_mengalir <= ku_terpasang)),
    CHECK (jumlah_pembayar IS NULL OR sr_terpasang IS NULL OR jumlah_pembayar <= sr_terpasang)
);
CREATE INDEX simamad_kinerja_unit_idx
    ON simamad_kinerja_triwulan (network_id, tahun DESC, triwulan DESC);

-- Pemeriksaan kualitas air per sistem. Parameter yang tidak memenuhi wajib
-- terisi hanya bila hasil tidak memenuhi. Hapus lunak beralasan tercatat.
CREATE TABLE simamad_kualitas_air (
    id                          BIGSERIAL PRIMARY KEY,
    network_id                  BIGINT NOT NULL REFERENCES networks (id),
    tanggal_pemeriksaan         DATE NOT NULL,
    hasil                       TEXT NOT NULL CHECK (hasil IN (
                                    'memenuhi', 'tidak_memenuhi', 'belum_diuji')),
    parameter_tidak_memenuhi    TEXT,
    catatan                     TEXT,
    dibuat_oleh                 TEXT NOT NULL,
    dibuat_pada                 TIMESTAMPTZ NOT NULL DEFAULT now(),
    diperbarui_oleh             TEXT NOT NULL,
    diperbarui_pada             TIMESTAMPTZ NOT NULL DEFAULT now(),
    hapus_alasan                TEXT,
    dihapus_oleh                TEXT,
    dihapus_pada                TIMESTAMPTZ,
    CHECK ((hasil = 'tidak_memenuhi')
           = (parameter_tidak_memenuhi IS NOT NULL
              AND length(btrim(parameter_tidak_memenuhi)) >= 1))
);
CREATE INDEX simamad_kualitas_unit_idx
    ON simamad_kualitas_air (network_id, dihapus_pada, tanggal_pemeriksaan DESC, id DESC);

-- Sumber air per sistem: debit musim hujan dan kemarau beserta metode dan
-- tanggal pengukuran, status izin pemanfaatan, dan konflik pemanfaatan.
-- Satu sistem boleh punya lebih dari satu sumber. Hapus lunak beralasan.
CREATE TABLE simamad_sumber_air (
    id                      BIGSERIAL PRIMARY KEY,
    network_id              BIGINT NOT NULL REFERENCES networks (id),
    nama_sumber             TEXT NOT NULL CHECK (length(btrim(nama_sumber)) >= 1),
    jenis_sumber            TEXT CHECK (jenis_sumber IN (
                                'mata_air', 'sumur_bor', 'air_permukaan', 'lainnya')),
    debit_hujan_lps         DOUBLE PRECISION CHECK (debit_hujan_lps BETWEEN 0 AND 100000),
    debit_kemarau_lps       DOUBLE PRECISION CHECK (debit_kemarau_lps BETWEEN 0 AND 100000),
    metode_pengukuran       TEXT,
    tanggal_pengukuran      DATE,
    status_izin             TEXT CHECK (status_izin IN (
                                'berizin', 'dalam_proses', 'belum_berizin', 'tidak_diketahui')),
    ada_konflik             BOOLEAN NOT NULL DEFAULT false,
    keterangan_konflik      TEXT,
    catatan                 TEXT,
    dibuat_oleh             TEXT NOT NULL,
    dibuat_pada             TIMESTAMPTZ NOT NULL DEFAULT now(),
    diperbarui_oleh         TEXT NOT NULL,
    diperbarui_pada             TIMESTAMPTZ NOT NULL DEFAULT now(),
    hapus_alasan            TEXT,
    dihapus_oleh            TEXT,
    dihapus_pada            TIMESTAMPTZ,
    -- Debit terisi wajib disertai metode dan tanggal pengukuran.
    CHECK ((debit_hujan_lps IS NULL AND debit_kemarau_lps IS NULL)
           OR (metode_pengukuran IS NOT NULL
               AND length(btrim(metode_pengukuran)) >= 1
               AND tanggal_pengukuran IS NOT NULL)),
    CHECK (NOT ada_konflik
           OR (keterangan_konflik IS NOT NULL
               AND length(btrim(keterangan_konflik)) >= 1))
);
CREATE INDEX simamad_sumber_unit_idx
    ON simamad_sumber_air (network_id, dihapus_pada, id);

-- Riwayat perubahan seluruh bagian SIMAMAD: snapshot JSON sebelum dan
-- sesudah beserta pelaku dan waktunya, pola sama dengan riwayat profil.
CREATE TABLE simamad_riwayat (
    id           BIGSERIAL PRIMARY KEY,
    network_id   BIGINT NOT NULL REFERENCES networks (id),
    bagian       TEXT NOT NULL CHECK (bagian IN (
                     'sistem', 'kinerja', 'kualitas_air', 'sumber_air')),
    objek_id     BIGINT,
    sebelum      JSONB,
    sesudah      JSONB NOT NULL,
    diubah_oleh  TEXT NOT NULL,
    diubah_pada  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX simamad_riwayat_unit_idx
    ON simamad_riwayat (network_id, diubah_pada DESC, id DESC);
