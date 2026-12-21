-- Pengaturan profil KPSPAM per unit SPAM (MVP tahap 5): profil pengelola,
-- dokumen khusus dan kelembagaan, RPAM dan audit, alokasi biaya OP per
-- tahun, dan informasi SDM.
-- Migrasi aditif: tabel baru saja, data existing tidak diubah, dan tidak ada
-- profil awal yang di-seed. Profil adalah data arsgis per unit, terpisah
-- dari data sinkron APIAMIS (ref_pokmas/ref_desa hanya prefill tampilan).
-- Berkas dokumen disimpan di volume DOKUMEN_DIR dengan nama acak buatan
-- server; tabel hanya menyimpan metadata dan nama berkas server.
-- Semua uang BIGINT rupiah penuh. Nilai tarif laporan dan kebutuhan OP
-- NULL berarti belum diisi (bukan Rp0).

CREATE TABLE profil_kpspam (
    id                              BIGSERIAL PRIMARY KEY,
    network_id                      BIGINT NOT NULL UNIQUE REFERENCES networks (id),
    jenis_pengelola                 TEXT CHECK (jenis_pengelola IN (
                                        'kelompok_masyarakat', 'bumdes', 'koperasi',
                                        'pemerintah_desa', 'lainnya')),
    nama_pengelola                  TEXT,
    kondisi_kinerja                 TEXT CHECK (kondisi_kinerja IN (
                                        'sehat', 'kurang_sehat', 'tidak_sehat', 'belum_dinilai')),
    alamat                          TEXT,
    kabupaten                       TEXT,
    desa_id                         BIGINT REFERENCES ref_desa (id),
    nama_penanggung_jawab           TEXT,
    email                           TEXT,
    no_handphone                    TEXT,
    pemilik_aset                    TEXT,
    -- Nilai laporan pada profil. Tarif tagihan tetap tarif keuangan
    -- berversi per golongan (keuangan_tarif); kolom ini tidak menghitung
    -- tagihan.
    tarif_laporan_rp_per_m3         BIGINT CHECK (tarif_laporan_rp_per_m3 BETWEEN 1 AND 1000000000000),
    -- Kebutuhan biaya operasional dan pemeliharaan per tahun untuk
    -- pengelola non BUMN/BUMD.
    kebutuhan_biaya_op_tahunan_rp   BIGINT CHECK (kebutuhan_biaya_op_tahunan_rp BETWEEN 1 AND 1000000000000),
    pendamping_penyusunan_rpam      TEXT CHECK (pendamping_penyusunan_rpam IN (
                                        'dinas', 'pdam', 'konsultan', 'swadaya', 'tidak_ada', 'belum')),
    tahun_pengesahan_rpam           INTEGER CHECK (tahun_pengesahan_rpam BETWEEN 1990 AND 2100),
    tahun_audit_internal            INTEGER CHECK (tahun_audit_internal BETWEEN 1990 AND 2100),
    tahun_audit_eksternal           INTEGER CHECK (tahun_audit_eksternal BETWEEN 1990 AND 2100),
    dibuat_oleh                     TEXT NOT NULL,
    dibuat_pada                     TIMESTAMPTZ NOT NULL DEFAULT now(),
    diperbarui_oleh                 TEXT NOT NULL,
    diperbarui_pada                 TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Riwayat sederhana perubahan profil dan RPAM: snapshot JSON sebelum dan
-- sesudah beserta pelaku dan waktunya, pola sama dengan pokmas_riwayat.
CREATE TABLE profil_kpspam_riwayat (
    id           BIGSERIAL PRIMARY KEY,
    network_id   BIGINT NOT NULL REFERENCES networks (id),
    bagian       TEXT NOT NULL CHECK (bagian IN ('profil', 'rpam')),
    sebelum      JSONB,
    sesudah      JSONB NOT NULL,
    diubah_oleh  TEXT NOT NULL,
    diubah_pada  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX profil_kpspam_riwayat_unit_idx
    ON profil_kpspam_riwayat (network_id, diubah_pada DESC, id DESC);

-- Dokumen khusus satu per unit per jenis: Renbis, Peraturan Klasifikasi
-- Pelanggan, dan dokumen audit internal/eksternal. Baris aktif unik per
-- (network_id, jenis); berkas yang diganti atau dinyatakan tidak ada
-- menjadi baris berstatus diganti/dihapus dengan alasan tercatat (hapus
-- lunak), berkas fisiknya tetap di volume.
CREATE TABLE dokumen_khusus_kpspam (
    id               BIGSERIAL PRIMARY KEY,
    network_id       BIGINT NOT NULL REFERENCES networks (id),
    jenis            TEXT NOT NULL CHECK (jenis IN (
                         'renbis', 'peraturan_klasifikasi', 'audit_internal', 'audit_eksternal')),
    ada              BOOLEAN NOT NULL DEFAULT false,
    legalitas        TEXT,
    periode_awal     INTEGER CHECK (periode_awal BETWEEN 1990 AND 2100),
    periode_akhir    INTEGER CHECK (periode_akhir BETWEEN 1990 AND 2100),
    tanggal_dokumen  DATE,
    -- Nama berkas acak buatan server di DOKUMEN_DIR, bukan nama asli.
    berkas           TEXT,
    nama_asli        TEXT,
    mime             TEXT CHECK (mime IN ('application/pdf', 'image/jpeg', 'image/png')),
    ukuran_bytes     BIGINT CHECK (ukuran_bytes BETWEEN 1 AND 10485760),
    status           TEXT NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif', 'diganti', 'dihapus')),
    dibuat_oleh      TEXT NOT NULL,
    dibuat_pada      TIMESTAMPTZ NOT NULL DEFAULT now(),
    diperbarui_oleh  TEXT NOT NULL,
    diperbarui_pada  TIMESTAMPTZ NOT NULL DEFAULT now(),
    hapus_alasan     TEXT,
    dihapus_oleh     TEXT,
    dihapus_pada     TIMESTAMPTZ,
    CHECK (periode_awal IS NULL OR periode_akhir IS NULL OR periode_awal <= periode_akhir),
    CHECK ((berkas IS NULL) = (mime IS NULL)),
    CHECK ((status = 'aktif') = (dihapus_pada IS NULL))
);
CREATE UNIQUE INDEX dokumen_khusus_kpspam_aktif_uniq
    ON dokumen_khusus_kpspam (network_id, jenis) WHERE status = 'aktif';
CREATE INDEX dokumen_khusus_kpspam_unit_idx
    ON dokumen_khusus_kpspam (network_id, jenis, status);

-- Dokumen kelembagaan: banyak per unit, hapus lunak beralasan tercatat.
CREATE TABLE dokumen_kelembagaan_kpspam (
    id              BIGSERIAL PRIMARY KEY,
    network_id      BIGINT NOT NULL REFERENCES networks (id),
    jenis_dokumen   TEXT NOT NULL CHECK (length(btrim(jenis_dokumen)) >= 1),
    keterangan      TEXT,
    tanggal         DATE,
    berkas          TEXT NOT NULL,
    nama_asli       TEXT,
    mime            TEXT NOT NULL CHECK (mime IN ('application/pdf', 'image/jpeg', 'image/png')),
    ukuran_bytes    BIGINT NOT NULL CHECK (ukuran_bytes BETWEEN 1 AND 10485760),
    dibuat_oleh     TEXT NOT NULL,
    dibuat_pada     TIMESTAMPTZ NOT NULL DEFAULT now(),
    hapus_alasan    TEXT,
    dihapus_oleh    TEXT,
    dihapus_pada    TIMESTAMPTZ
);
CREATE INDEX dokumen_kelembagaan_kpspam_unit_idx
    ON dokumen_kelembagaan_kpspam (network_id, dihapus_pada, id DESC);

-- Alokasi biaya operasional dan pemeliharaan per tahun anggaran dan sumber
-- dana. Realisasi tidak dicatat di sini: realisasi dibaca dari buku kas
-- keuangan (keuangan_kas) supaya tidak dobel catat.
CREATE TABLE alokasi_biaya_op_kpspam (
    id              BIGSERIAL PRIMARY KEY,
    network_id      BIGINT NOT NULL REFERENCES networks (id),
    tahun_anggaran  INTEGER NOT NULL CHECK (tahun_anggaran BETWEEN 1990 AND 2100),
    sumber_dana     TEXT NOT NULL CHECK (sumber_dana IN (
                        'apbd', 'apbdes', 'iuran', 'swadaya', 'lainnya')),
    pagu_rp         BIGINT NOT NULL CHECK (pagu_rp BETWEEN 0 AND 1000000000000),
    catatan         TEXT,
    dibuat_oleh     TEXT NOT NULL,
    dibuat_pada     TIMESTAMPTZ NOT NULL DEFAULT now(),
    diperbarui_oleh TEXT NOT NULL,
    diperbarui_pada TIMESTAMPTZ NOT NULL DEFAULT now(),
    hapus_alasan    TEXT,
    dihapus_oleh    TEXT,
    dihapus_pada    TIMESTAMPTZ
);
CREATE INDEX alokasi_biaya_op_kpspam_unit_idx
    ON alokasi_biaya_op_kpspam (network_id, tahun_anggaran DESC, id);

-- Informasi SDM: jabatan dalam struktur pengelola unit. Atasan adalah
-- jabatan lain di unit yang sama (dijaga di store); tanpa atasan berarti
-- posisi paling atas. Siklus atasan ditolak di store dengan jalan ke atas.
CREATE TABLE sdm_kpspam (
    id              BIGSERIAL PRIMARY KEY,
    network_id      BIGINT NOT NULL REFERENCES networks (id),
    jabatan         TEXT NOT NULL CHECK (length(btrim(jabatan)) >= 1),
    nama_lengkap    TEXT,
    atasan_id       BIGINT REFERENCES sdm_kpspam (id),
    urutan          INTEGER NOT NULL DEFAULT 0 CHECK (urutan BETWEEN 0 AND 10000),
    dibuat_oleh     TEXT NOT NULL,
    dibuat_pada     TIMESTAMPTZ NOT NULL DEFAULT now(),
    diperbarui_oleh TEXT NOT NULL,
    diperbarui_pada TIMESTAMPTZ NOT NULL DEFAULT now(),
    hapus_alasan    TEXT,
    dihapus_oleh    TEXT,
    dihapus_pada    TIMESTAMPTZ,
    CHECK (atasan_id IS NULL OR atasan_id <> id)
);
CREATE INDEX sdm_kpspam_unit_idx ON sdm_kpspam (network_id, dihapus_pada, urutan, id);
CREATE INDEX sdm_kpspam_atasan_idx ON sdm_kpspam (atasan_id);
