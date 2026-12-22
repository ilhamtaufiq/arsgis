-- Pipeline lapangan offline QField/QGIS (penyesuaian KAK Database SPAM
-- Perdesaan 2027 tahap 3; acuan Komponen A butir 4 dan Komponen C).
-- Migrasi aditif: dua tabel staging baru dan satu nilai aksi riwayat
-- verifikasi baru. Data existing tidak diubah, dipindah, atau ditulis
-- ulang, dan tidak ada data awal yang di-seed.
--
-- Alur: paket lapangan per unit diekspor sebagai GeoPackage (atau
-- GeoJSON), diisi petugas tanpa sinyal di QField/QGIS, lalu hasil
-- lapangan diunggah masuk staging di sini dengan klasifikasi perbedaan
-- per baris (baru/berubah/duplikat/konflik/tidak_berubah). Commit hanya
-- menerapkan baris baru dan berubah; duplikat dan konflik dilewati dan
-- dilaporkan, tidak pernah menimpa data terverifikasi secara diam-diam.
-- Bila commit menerapkan perubahan pada unit yang status verifikasinya
-- diajukan/terverifikasi, status kembali ke draf (perlu verifikasi
-- ulang tahap 2) dan tercatat di verifikasi_riwayat sebagai aksi
-- 'impor_lapangan'.

CREATE TABLE qfield_impor_batch (
    id                          BIGSERIAL PRIMARY KEY,
    network_id                  BIGINT NOT NULL REFERENCES networks (id),
    nama_file                   TEXT NOT NULL CHECK (length(btrim(nama_file)) >= 1),
    format                      TEXT NOT NULL CHECK (format IN ('geopackage', 'geojson')),
    -- sha256 berkas asli yang diunggah, hex. Untuk menelusur berkas yang
    -- sama diunggah berulang; klasifikasi per baris tetap penentu.
    file_sha256                 TEXT NOT NULL,
    status                      TEXT NOT NULL DEFAULT 'staged'
                                CHECK (status IN ('staged', 'committed', 'dibatalkan')),
    -- Ringkasan klasifikasi saat staging dan hasil commit, untuk
    -- pratinjau tanpa menghitung ulang seluruh baris.
    ringkasan                   JSONB NOT NULL DEFAULT '{}'::jsonb,
    -- Status verifikasi unit sebelum dan sesudah commit; kosong sampai
    -- commit. Sesudah bisa tetap sama bila tidak ada yang diterapkan
    -- atau status memang sudah draf/perlu_perbaikan.
    status_verifikasi_sebelum   TEXT CHECK (status_verifikasi_sebelum IN (
                                    'draf', 'diajukan', 'perlu_perbaikan', 'terverifikasi')),
    status_verifikasi_sesudah   TEXT CHECK (status_verifikasi_sesudah IN (
                                    'draf', 'diajukan', 'perlu_perbaikan', 'terverifikasi')),
    dibuat_oleh                 TEXT NOT NULL,
    dibuat_pada                 TIMESTAMPTZ NOT NULL DEFAULT now(),
    commit_oleh                 TEXT,
    commit_pada                 TIMESTAMPTZ,
    dibatalkan_oleh             TEXT,
    dibatalkan_pada             TIMESTAMPTZ
);
CREATE INDEX qfield_impor_batch_unit_idx
    ON qfield_impor_batch (network_id, dibuat_pada DESC, id DESC);
CREATE INDEX qfield_impor_batch_sha256_idx
    ON qfield_impor_batch (file_sha256) WHERE status = 'committed';

-- Satu baris hasil lapangan dalam staging. `data` adalah FiturLapangan
-- utuh (atribut, metadata akurasi, foto_ref, sidik ekspor) seperti
-- dibaca dari berkas; `geom` salinan geometrinya untuk pemeriksaan
-- batas desa dan duplikat dekat, kosong bila geometri baris rusak
-- (baris seperti itu klasifikasinya konflik).
CREATE TABLE qfield_impor_baris (
    id              BIGSERIAL PRIMARY KEY,
    batch_id        BIGINT NOT NULL REFERENCES qfield_impor_batch (id) ON DELETE CASCADE,
    layer           TEXT NOT NULL,
    feature_type    TEXT NOT NULL,
    arsgis_id       BIGINT,
    kode_aset       TEXT,
    klasifikasi     TEXT NOT NULL CHECK (klasifikasi IN (
                        'baru', 'berubah', 'duplikat', 'konflik', 'tidak_berubah')),
    alasan          JSONB NOT NULL DEFAULT '[]'::jsonb,
    perubahan       JSONB NOT NULL DEFAULT '[]'::jsonb,
    peringatan      JSONB NOT NULL DEFAULT '[]'::jsonb,
    data            JSONB NOT NULL,
    geom            geometry(Geometry, 4326),
    -- Sidik isi fitur existing saat staging, untuk baris berubah.
    -- Saat commit sidik dihitung ulang; bila berbeda, baris dilewati
    -- sebagai konflik karena data berubah sesudah pratinjau.
    sidik_saat_staging TEXT,
    -- Hasil commit per baris: diterapkan/dilewati beserta alasannya,
    -- dan id fitur hasil untuk baris baru/berubah yang diterapkan.
    hasil_commit    TEXT CHECK (hasil_commit IN ('diterapkan', 'dilewati')),
    hasil_alasan    TEXT,
    feature_id_hasil BIGINT REFERENCES features (id)
);
CREATE INDEX qfield_impor_baris_batch_idx
    ON qfield_impor_baris (batch_id, klasifikasi, id);

-- Aksi riwayat verifikasi baru untuk reset status akibat impor
-- lapangan. CHECK lama diganti dengan daftar yang sama ditambah
-- 'impor_lapangan'; baris riwayat existing tetap sah.
ALTER TABLE verifikasi_riwayat DROP CONSTRAINT verifikasi_riwayat_aksi_check;
ALTER TABLE verifikasi_riwayat ADD CONSTRAINT verifikasi_riwayat_aksi_check
    CHECK (aksi IN (
        'ajukan', 'kembalikan', 'teruskan',
        'tetapkan_terverifikasi', 'buka_kembali', 'impor_lapangan'));
