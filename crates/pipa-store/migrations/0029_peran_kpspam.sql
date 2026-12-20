-- Peran kpspam: pengelola KPSPAM yang terkunci ke unit SPAM yang ditugaskan admin.
-- Migrasi aditif: data existing tidak diubah. Pengguna lama tidak mendapat penugasan apa pun,
-- dan peran lama tetap berlaku seperti sebelumnya.
ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
    CHECK (role IN ('viewer', 'editor', 'admin', 'kepala_desa', 'bendahara', 'kpspam'));

-- Penugasan unit untuk akun kpspam. Satu akun boleh memegang satu atau lebih jaringan
-- (networks = unit SPAM). Baris hanya bermakna untuk peran kpspam; API membersihkannya
-- bila peran pengguna diganti ke peran lain.
CREATE TABLE user_networks (
    user_id    BIGINT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    network_id BIGINT NOT NULL REFERENCES networks (id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, network_id)
);
CREATE INDEX user_networks_network_idx ON user_networks (network_id);
