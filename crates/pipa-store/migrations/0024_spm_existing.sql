-- Data existing SPM SPAM dari APIAMIS (anggaran, capaian per tahun, status unit).
-- Aditif saja: kolom baru nullable di ref_unit_spam dan tabel capaian per tahun.
-- Data existing bersifat tabular per unit (tanpa koordinat), jadi tidak ada geometri di sini.
-- Kolom tetap kosong sampai APIAMIS mengirim field barunya dan sinkron berikutnya berjalan.

ALTER TABLE ref_unit_spam ADD COLUMN anggaran_total BIGINT;
ALTER TABLE ref_unit_spam ADD COLUMN status TEXT;
ALTER TABLE ref_unit_spam ADD COLUMN tahun_dibangun SMALLINT;
ALTER TABLE ref_unit_spam ADD COLUMN lokasi TEXT;
ALTER TABLE ref_unit_spam ADD COLUMN lokasi_detail TEXT;

-- Satu baris per unit per tahun capaian. Ditulis ulang penuh oleh sinkron untuk unit yang disinkron.
CREATE TABLE ref_unit_capaian_tahun (
    unit_id   BIGINT NOT NULL REFERENCES ref_unit_spam (id) ON DELETE CASCADE,
    tahun     SMALLINT NOT NULL,
    sr        INTEGER NOT NULL DEFAULT 0,
    kk        INTEGER NOT NULL DEFAULT 0,
    jiwa      INTEGER NOT NULL DEFAULT 0,
    bjp_kk    INTEGER NOT NULL DEFAULT 0,
    anggaran  BIGINT,
    sumber    TEXT,
    PRIMARY KEY (unit_id, tahun)
);
