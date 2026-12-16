-- Simulasi EPANET tersimpan, terikat ke satu jaringan/unit SPAM.
-- Model disimpan sebagai teks .inp beserta asumsi dan ringkasan hasil,
-- supaya bisa dibuka kembali dan dijalankan ulang di browser.
-- unit_spam_id dan nama_unit adalah snapshot saat disimpan; identitas
-- yang mengikat adalah network_id (satu baris networks per unit SPAM).

CREATE TABLE simulasi_tersimpan (
    id           BIGSERIAL PRIMARY KEY,
    network_id   BIGINT NOT NULL REFERENCES networks (id) ON DELETE CASCADE,
    unit_spam_id BIGINT,
    nama_unit    TEXT,
    nama         TEXT NOT NULL,
    sumber       TEXT NOT NULL CHECK (sumber IN ('jaringan_arsgis', 'impor_inp')),
    inp          TEXT NOT NULL,
    asumsi       JSONB NOT NULL DEFAULT '{}'::jsonb,
    ringkasan    JSONB NOT NULL DEFAULT '{}'::jsonb,
    dibuat_oleh  TEXT NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX simulasi_tersimpan_network_idx ON simulasi_tersimpan (network_id, created_at DESC);
