-- Keuangan KPSPAM per unit SPAM (MVP tahap 4): tarif berversi, baca meter,
-- tagihan, pembayaran + kwitansi, alokasi, dan buku kas satu pintu.
-- Migrasi aditif: tabel baru saja, data existing tidak diubah, dan tidak ada
-- tarif awal yang di-seed (nilai tarif diatur pengelola unit sendiri).
-- Semua uang BIGINT rupiah penuh dan pemakaian/stand integer m3; tidak ada
-- float pada perhitungan keuangan. Aturan hitung ada di pipa-core::keuangan;
-- CHECK di sini penjaga terakhir.

-- Satu baris = satu versi tarif satu golongan di satu unit, berlaku mulai
-- periode tertentu sampai digantikan versi yang berlaku_mulai-nya lebih baru
-- (seri dipilih yang paling akhir dibuat, sehingga koreksi pada periode yang
-- sama adalah baris baru). Baris lama tidak pernah diubah.
CREATE TABLE keuangan_tarif (
    id                       BIGSERIAL PRIMARY KEY,
    network_id               BIGINT NOT NULL REFERENCES networks (id),
    golongan_tarif           TEXT NOT NULL
                             CHECK (golongan_tarif IN ('sosial', 'rumah_tangga', 'niaga', 'industri', 'khusus')),
    berlaku_mulai            TEXT NOT NULL CHECK (berlaku_mulai ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    abonemen_rp              BIGINT NOT NULL CHECK (abonemen_rp BETWEEN 0 AND 100000000),
    batas_blok1_m3           BIGINT NOT NULL CHECK (batas_blok1_m3 BETWEEN 0 AND 1000),
    tarif_blok1_rp_per_m3    BIGINT NOT NULL CHECK (tarif_blok1_rp_per_m3 BETWEEN 0 AND 100000000),
    tarif_blok2_rp_per_m3    BIGINT NOT NULL CHECK (tarif_blok2_rp_per_m3 BETWEEN 0 AND 100000000),
    pemakaian_minimum_m3     BIGINT NOT NULL CHECK (pemakaian_minimum_m3 BETWEEN 0 AND 1000),
    denda_jenis              TEXT NOT NULL DEFAULT 'none' CHECK (denda_jenis IN ('none', 'tetap', 'persen')),
    denda_nilai              BIGINT NOT NULL DEFAULT 0 CHECK (denda_nilai >= 0),
    tanggal_jatuh_tempo      INTEGER NOT NULL DEFAULT 20 CHECK (tanggal_jatuh_tempo BETWEEN 1 AND 28),
    dibuat_oleh              TEXT NOT NULL,
    dibuat_pada              TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK ((denda_jenis = 'none' AND denda_nilai = 0)
        OR (denda_jenis = 'tetap' AND denda_nilai <= 100000000)
        OR (denda_jenis = 'persen' AND denda_nilai <= 100))
);
CREATE INDEX keuangan_tarif_unit_idx
    ON keuangan_tarif (network_id, golongan_tarif, berlaku_mulai DESC, id DESC);

-- Baca meter per pelanggan per periode. Pelanggan tanpa nomor meter tidak
-- punya baris bacaan. Stand akhir lebih kecil dari stand awal ditolak CHECK;
-- koreksi tercatat lewat kolom koreksi_* (nilai sebelum disimpan).
CREATE TABLE keuangan_bacaan (
    id                    BIGSERIAL PRIMARY KEY,
    network_id            BIGINT NOT NULL REFERENCES networks (id),
    pelanggan_id          BIGINT NOT NULL REFERENCES pelanggan (id),
    periode               TEXT NOT NULL CHECK (periode ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    stand_awal            BIGINT NOT NULL CHECK (stand_awal BETWEEN 0 AND 10000000),
    stand_akhir           BIGINT CHECK (stand_akhir BETWEEN 0 AND 10000000),
    pemakaian_m3          BIGINT CHECK (pemakaian_m3 >= 0),
    status                TEXT NOT NULL DEFAULT 'belum_dibaca'
                          CHECK (status IN ('belum_dibaca', 'tercatat', 'anomali')),
    anomali_alasan        TEXT,
    catatan               TEXT,
    petugas               TEXT,
    dicatat_pada          TIMESTAMPTZ,
    koreksi_alasan        TEXT,
    stand_akhir_sebelum   BIGINT,
    dikoreksi_oleh        TEXT,
    dikoreksi_pada        TIMESTAMPTZ,
    dibuat_oleh           TEXT NOT NULL,
    dibuat_pada           TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (stand_akhir IS NULL OR stand_akhir >= stand_awal),
    CHECK ((stand_akhir IS NULL AND pemakaian_m3 IS NULL AND status = 'belum_dibaca')
        OR (stand_akhir IS NOT NULL AND pemakaian_m3 = stand_akhir - stand_awal
            AND status IN ('tercatat', 'anomali'))),
    UNIQUE (network_id, pelanggan_id, periode)
);
CREATE INDEX keuangan_bacaan_periode_idx ON keuangan_bacaan (network_id, periode);
CREATE INDEX keuangan_bacaan_pelanggan_idx ON keuangan_bacaan (pelanggan_id, periode DESC);

-- Tagihan satu pelanggan satu periode. Rincian adalah snapshot tarif saat
-- terbit; versi tarif baru tidak mengubah baris ini. Denda ditambahkan sekali
-- sebagai komponen tercatat (denda_rp + denda_dikenai_pada) sesudah jatuh
-- tempo bila belum lunas. Tagihan batal tidak dihitung tunggakan dan
-- generate pengganti dimungkinkan (indeks unik hanya untuk tagihan aktif).
CREATE TABLE keuangan_tagihan (
    id                    BIGSERIAL PRIMARY KEY,
    network_id            BIGINT NOT NULL REFERENCES networks (id),
    pelanggan_id          BIGINT NOT NULL REFERENCES pelanggan (id),
    periode               TEXT NOT NULL CHECK (periode ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    tarif_id              BIGINT NOT NULL REFERENCES keuangan_tarif (id),
    bacaan_id             BIGINT REFERENCES keuangan_bacaan (id),
    golongan_tarif        TEXT NOT NULL
                          CHECK (golongan_tarif IN ('sosial', 'rumah_tangga', 'niaga', 'industri', 'khusus')),
    pemakaian_m3          BIGINT NOT NULL CHECK (pemakaian_m3 >= 0),
    pemakaian_ditagih_m3  BIGINT NOT NULL CHECK (pemakaian_ditagih_m3 >= 0),
    abonemen_rp           BIGINT NOT NULL CHECK (abonemen_rp >= 0),
    blok1_m3              BIGINT NOT NULL CHECK (blok1_m3 >= 0),
    tarif_blok1_rp_per_m3 BIGINT NOT NULL CHECK (tarif_blok1_rp_per_m3 >= 0),
    blok1_rp              BIGINT NOT NULL CHECK (blok1_rp >= 0),
    blok2_m3              BIGINT NOT NULL CHECK (blok2_m3 >= 0),
    tarif_blok2_rp_per_m3 BIGINT NOT NULL CHECK (tarif_blok2_rp_per_m3 >= 0),
    blok2_rp              BIGINT NOT NULL CHECK (blok2_rp >= 0),
    denda_jenis           TEXT NOT NULL CHECK (denda_jenis IN ('none', 'tetap', 'persen')),
    denda_nilai           BIGINT NOT NULL CHECK (denda_nilai >= 0),
    denda_rp              BIGINT NOT NULL DEFAULT 0 CHECK (denda_rp >= 0),
    denda_dikenai_pada    TIMESTAMPTZ,
    tanggal_jatuh_tempo   DATE NOT NULL,
    total_rp              BIGINT NOT NULL CHECK (total_rp >= 0),
    terbayar_rp           BIGINT NOT NULL DEFAULT 0 CHECK (terbayar_rp >= 0),
    status                TEXT NOT NULL DEFAULT 'belum_bayar'
                          CHECK (status IN ('belum_bayar', 'sebagian', 'lunas', 'batal')),
    diterbitkan_oleh      TEXT NOT NULL,
    diterbitkan_pada      TIMESTAMPTZ NOT NULL DEFAULT now(),
    batal_alasan          TEXT,
    dibatalkan_oleh       TEXT,
    dibatalkan_pada       TIMESTAMPTZ,
    CHECK (total_rp = abonemen_rp + blok1_rp + blok2_rp + denda_rp),
    CHECK (terbayar_rp <= total_rp),
    CHECK ((status = 'batal') = (dibatalkan_pada IS NOT NULL))
);
CREATE UNIQUE INDEX keuangan_tagihan_aktif_uniq
    ON keuangan_tagihan (network_id, pelanggan_id, periode) WHERE status <> 'batal';
CREATE INDEX keuangan_tagihan_periode_idx ON keuangan_tagihan (network_id, periode, status);
CREATE INDEX keuangan_tagihan_pelanggan_idx ON keuangan_tagihan (pelanggan_id, periode);

-- Pembayaran iuran. Nomor kwitansi berurutan per unit per tahun dan tidak
-- dipakai ulang walau void. sisa_kredit_rp adalah kelebihan bayar yang belum
-- teralokasi ke tagihan mana pun. Tidak ada hapus permanen; void beralasan.
CREATE TABLE keuangan_pembayaran (
    id               BIGSERIAL PRIMARY KEY,
    network_id       BIGINT NOT NULL REFERENCES networks (id),
    pelanggan_id     BIGINT NOT NULL REFERENCES pelanggan (id),
    tanggal          DATE NOT NULL,
    jumlah_rp        BIGINT NOT NULL CHECK (jumlah_rp > 0),
    metode           TEXT NOT NULL CHECK (metode IN ('tunai', 'transfer', 'qris_manual')),
    penerima         TEXT,
    dicatat_oleh     TEXT NOT NULL,
    dicatat_pada     TIMESTAMPTZ NOT NULL DEFAULT now(),
    nomor_kwitansi   TEXT NOT NULL UNIQUE,
    tahun_kwitansi   INTEGER NOT NULL,
    urut_kwitansi    BIGINT NOT NULL CHECK (urut_kwitansi > 0),
    sisa_kredit_rp   BIGINT NOT NULL DEFAULT 0 CHECK (sisa_kredit_rp >= 0),
    void_alasan      TEXT,
    divoid_oleh     TEXT,
    divoid_pada     TIMESTAMPTZ,
    UNIQUE (network_id, tahun_kwitansi, urut_kwitansi)
);
CREATE INDEX keuangan_pembayaran_unit_idx ON keuangan_pembayaran (network_id, tanggal DESC, id DESC);
CREATE INDEX keuangan_pembayaran_pelanggan_idx ON keuangan_pembayaran (pelanggan_id, tanggal, id);

-- Alokasi pembayaran ke tagihan (tertua lebih dulu, sebagian boleh).
-- Pembalikan (void pembayaran atau batal tagihan) menandai baris dibalik,
-- tidak menghapusnya.
CREATE TABLE keuangan_alokasi (
    id             BIGSERIAL PRIMARY KEY,
    pembayaran_id  BIGINT NOT NULL REFERENCES keuangan_pembayaran (id),
    tagihan_id     BIGINT NOT NULL REFERENCES keuangan_tagihan (id),
    jumlah_rp      BIGINT NOT NULL CHECK (jumlah_rp > 0),
    status         TEXT NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif', 'dibalik')),
    dibuat_pada    TIMESTAMPTZ NOT NULL DEFAULT now(),
    dibalik_alasan TEXT,
    dibalik_oleh   TEXT,
    dibalik_pada   TIMESTAMPTZ
);
CREATE UNIQUE INDEX keuangan_alokasi_aktif_uniq
    ON keuangan_alokasi (pembayaran_id, tagihan_id) WHERE status = 'aktif';
CREATE INDEX keuangan_alokasi_tagihan_idx ON keuangan_alokasi (tagihan_id, status);
CREATE INDEX keuangan_alokasi_pembayaran_idx ON keuangan_alokasi (pembayaran_id, status);

-- Buku kas satu pintu per unit. Pembayaran iuran otomatis membuat satu baris
-- masuk kategori iuran (unik per pembayaran); kategori iuran tidak bisa
-- dibuat manual. Koreksi lewat void beralasan atau transaksi pembalik
-- tercatat, bukan edit/hapus. Saldo dihitung dari baris yang tidak di-void.
CREATE TABLE keuangan_kas (
    id             BIGSERIAL PRIMARY KEY,
    network_id     BIGINT NOT NULL REFERENCES networks (id),
    tanggal        DATE NOT NULL,
    jenis          TEXT NOT NULL CHECK (jenis IN ('masuk', 'keluar')),
    kategori       TEXT NOT NULL CHECK (kategori IN (
                       'iuran', 'listrik_pompa', 'honor_gaji', 'perbaikan_suku_cadang',
                       'bahan_kimia', 'administrasi', 'lain_lain')),
    jumlah_rp      BIGINT NOT NULL CHECK (jumlah_rp > 0),
    keterangan     TEXT NOT NULL CHECK (length(btrim(keterangan)) >= 3),
    pembayaran_id  BIGINT UNIQUE REFERENCES keuangan_pembayaran (id),
    dibuat_oleh    TEXT NOT NULL,
    dibuat_pada    TIMESTAMPTZ NOT NULL DEFAULT now(),
    void_alasan    TEXT,
    divoid_oleh   TEXT,
    divoid_pada   TIMESTAMPTZ,
    CHECK ((kategori = 'iuran') = (pembayaran_id IS NOT NULL)),
    CHECK (pembayaran_id IS NULL OR jenis = 'masuk')
);
CREATE INDEX keuangan_kas_unit_idx ON keuangan_kas (network_id, tanggal DESC, id DESC);
