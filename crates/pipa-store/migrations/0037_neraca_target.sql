-- Neraca air, potensi SR, dan dasbor target (penyesuaian KAK Database
-- SPAM Perdesaan 2027 tahap 4; acuan Komponen D dan Bagian 6.1 Dasbor
-- dan Laporan). Migrasi aditif: tabel baru saja, data existing tidak
-- diubah, dipindah, atau ditulis ulang. Neraca dan rekap dihitung saat
-- dibaca dari data tahap 1-2 (sumber air, kinerja triwulan, status
-- verifikasi), tidak disimpan, supaya tidak basi bila data dikoreksi.
--
-- Daftar 179 desa/kelurahan sasaran di bawah adalah data acuan dari
-- Lampiran 1 KAK Penyusunan Database SPAM Perdesaan Kabupaten Cianjur
-- Revisi 7 (25 kecamatan Cianjur Utara dan Tengah yang tercatat
-- memiliki SPAM perdesaan dalam RISPAM 2024-2044 Tabel 3-58; nama dan
-- kode wilayah dari kompilasi Keputusan Menteri Dalam Negeri Nomor
-- 300.2.2-2138 Tahun 2025). KAK sendiri mewajibkan daftar ini
-- dicocokkan kembali oleh PPK dengan salinan resmi keputusan tersebut
-- sebelum proses pemilihan; seed ini tidak menggantikan pencocokan itu.
-- Pemetaan sistem ke daftar ini dilakukan aplikasi secara jujur: kode
-- Kemendagri desa (tahap 1) yang cocok, atau nama kecamatan-desa yang
-- cocok; sistem yang tidak dapat dipetakan ditandai belum terpetakan,
-- tidak ditebak.
CREATE TABLE sasaran_desa_kak (
    kode_kemendagri TEXT PRIMARY KEY
                    CHECK (kode_kemendagri ~ '^[0-9]{2}\.[0-9]{2}\.[0-9]{2}\.[0-9]{4}$'),
    wilayah         TEXT NOT NULL CHECK (wilayah IN ('Cianjur Utara', 'Cianjur Tengah')),
    kecamatan       TEXT NOT NULL CHECK (length(btrim(kecamatan)) >= 1),
    desa            TEXT NOT NULL CHECK (length(btrim(desa)) >= 1),
    status_desa     TEXT NOT NULL CHECK (status_desa IN ('Desa', 'Kelurahan')),
    sumber          TEXT NOT NULL DEFAULT 'Lampiran 1 KAK Database SPAM Perdesaan 2027 Revisi 7'
);
CREATE INDEX sasaran_desa_kak_nama_idx
    ON sasaran_desa_kak (norm_wilayah(kecamatan), norm_wilayah(desa));

INSERT INTO sasaran_desa_kak (kode_kemendagri, wilayah, kecamatan, desa, status_desa) VALUES
    ('32.03.27.2001', 'Cianjur Utara', 'Gekbrong', 'Bangbayang', 'Desa'),
    ('32.03.27.2002', 'Cianjur Utara', 'Gekbrong', 'Songgom', 'Desa'),
    ('32.03.27.2005', 'Cianjur Utara', 'Gekbrong', 'Kebonpeuteuy', 'Desa'),
    ('32.03.27.2006', 'Cianjur Utara', 'Gekbrong', 'Gekbrong', 'Desa'),
    ('32.03.27.2008', 'Cianjur Utara', 'Gekbrong', 'Cintaasih', 'Desa'),
    ('32.03.09.2001', 'Cianjur Utara', 'Sukaluyu', 'Selajambe', 'Desa'),
    ('32.03.09.2002', 'Cianjur Utara', 'Sukaluyu', 'Sukamulya', 'Desa'),
    ('32.03.09.2003', 'Cianjur Utara', 'Sukaluyu', 'Panyusuhan', 'Desa'),
    ('32.03.09.2004', 'Cianjur Utara', 'Sukaluyu', 'Tanjungsari', 'Desa'),
    ('32.03.09.2005', 'Cianjur Utara', 'Sukaluyu', 'Sindangraja', 'Desa'),
    ('32.03.09.2007', 'Cianjur Utara', 'Sukaluyu', 'Sukasirna', 'Desa'),
    ('32.03.09.2008', 'Cianjur Utara', 'Sukaluyu', 'Sukaluyu', 'Desa'),
    ('32.03.09.2009', 'Cianjur Utara', 'Sukaluyu', 'Babakansari', 'Desa'),
    ('32.03.09.2010', 'Cianjur Utara', 'Sukaluyu', 'Hegarmanah', 'Desa'),
    ('32.03.06.2010', 'Cianjur Utara', 'Bojongpicung', 'Sukarama', 'Desa'),
    ('32.03.06.2012', 'Cianjur Utara', 'Bojongpicung', 'Sukaratu', 'Desa'),
    ('32.03.06.2014', 'Cianjur Utara', 'Bojongpicung', 'Jatisari', 'Desa'),
    ('32.03.31.2002', 'Cianjur Utara', 'Haurwangi', 'Cihea', 'Desa'),
    ('32.03.31.2008', 'Cianjur Utara', 'Haurwangi', 'Kertamukti', 'Desa'),
    ('32.03.08.2001', 'Cianjur Utara', 'Mande', 'Kademangan', 'Desa'),
    ('32.03.08.2002', 'Cianjur Utara', 'Mande', 'Bobojong', 'Desa'),
    ('32.03.08.2003', 'Cianjur Utara', 'Mande', 'Jamali', 'Desa'),
    ('32.03.08.2004', 'Cianjur Utara', 'Mande', 'Cikidangbayabang', 'Desa'),
    ('32.03.08.2005', 'Cianjur Utara', 'Mande', 'Mande', 'Desa'),
    ('32.03.08.2006', 'Cianjur Utara', 'Mande', 'Mulyasari', 'Desa'),
    ('32.03.08.2007', 'Cianjur Utara', 'Mande', 'Ciandam', 'Desa'),
    ('32.03.08.2008', 'Cianjur Utara', 'Mande', 'Sukamanah', 'Desa'),
    ('32.03.08.2010', 'Cianjur Utara', 'Mande', 'Mekarjaya', 'Desa'),
    ('32.03.08.2011', 'Cianjur Utara', 'Mande', 'Kutawaringin', 'Desa'),
    ('32.03.08.2012', 'Cianjur Utara', 'Mande', 'Murnisari', 'Desa'),
    ('32.03.11.2001', 'Cianjur Utara', 'Cugenang', 'Sukamanah', 'Desa'),
    ('32.03.11.2003', 'Cianjur Utara', 'Cugenang', 'Cijedil', 'Desa'),
    ('32.03.11.2004', 'Cianjur Utara', 'Cugenang', 'Cibeureum', 'Desa'),
    ('32.03.11.2005', 'Cianjur Utara', 'Cugenang', 'Nyalindung', 'Desa'),
    ('32.03.11.2006', 'Cianjur Utara', 'Cugenang', 'Mangunkerta', 'Desa'),
    ('32.03.11.2008', 'Cianjur Utara', 'Cugenang', 'Talaga', 'Desa'),
    ('32.03.11.2010', 'Cianjur Utara', 'Cugenang', 'Cibulakan', 'Desa'),
    ('32.03.11.2011', 'Cianjur Utara', 'Cugenang', 'Benjot', 'Desa'),
    ('32.03.11.2012', 'Cianjur Utara', 'Cugenang', 'Sukamulya', 'Desa'),
    ('32.03.11.2013', 'Cianjur Utara', 'Cugenang', 'Wangunjaya', 'Desa'),
    ('32.03.11.2014', 'Cianjur Utara', 'Cugenang', 'Cirumput', 'Desa'),
    ('32.03.11.2015', 'Cianjur Utara', 'Cugenang', 'Padaluyu', 'Desa'),
    ('32.03.11.2016', 'Cianjur Utara', 'Cugenang', 'Galudra', 'Desa'),
    ('32.03.28.2002', 'Cianjur Utara', 'Cipanas', 'Cimacan', 'Desa'),
    ('32.03.28.2003', 'Cianjur Utara', 'Cipanas', 'Ciloto', 'Desa'),
    ('32.03.28.2004', 'Cianjur Utara', 'Cipanas', 'Sindanglaya', 'Desa'),
    ('32.03.28.2005', 'Cianjur Utara', 'Cipanas', 'Batulawang', 'Desa'),
    ('32.03.28.2006', 'Cianjur Utara', 'Cipanas', 'Palasari', 'Desa'),
    ('32.03.13.2001', 'Cianjur Utara', 'Sukaresmi', 'Cikanyere', 'Desa'),
    ('32.03.13.2002', 'Cianjur Utara', 'Sukaresmi', 'Cikancana', 'Desa'),
    ('32.03.13.2003', 'Cianjur Utara', 'Sukaresmi', 'Ciwalen', 'Desa'),
    ('32.03.13.2005', 'Cianjur Utara', 'Sukaresmi', 'Cibadak', 'Desa'),
    ('32.03.13.2006', 'Cianjur Utara', 'Sukaresmi', 'Sukamahi', 'Desa'),
    ('32.03.13.2007', 'Cianjur Utara', 'Sukaresmi', 'Sukaresmi', 'Desa'),
    ('32.03.13.2010', 'Cianjur Utara', 'Sukaresmi', 'Pakuon', 'Desa'),
    ('32.03.13.2011', 'Cianjur Utara', 'Sukaresmi', 'Rawabelut', 'Desa'),
    ('32.03.01.1006', 'Cianjur Utara', 'Cianjur', 'Pamoyanan', 'Kelurahan'),
    ('32.03.01.1008', 'Cianjur Utara', 'Cianjur', 'Bojongherang', 'Kelurahan'),
    ('32.03.01.1010', 'Cianjur Utara', 'Cianjur', 'Solokpandan', 'Kelurahan'),
    ('32.03.01.1011', 'Cianjur Utara', 'Cianjur', 'Muka', 'Kelurahan'),
    ('32.03.01.2001', 'Cianjur Utara', 'Cianjur', 'Babakankaret', 'Desa'),
    ('32.03.01.2002', 'Cianjur Utara', 'Cianjur', 'Nagrak', 'Desa'),
    ('32.03.04.2001', 'Cianjur Utara', 'Cilaku', 'Rancagoong', 'Desa'),
    ('32.03.04.2003', 'Cianjur Utara', 'Cilaku', 'Sirnagalih', 'Desa'),
    ('32.03.04.2005', 'Cianjur Utara', 'Cilaku', 'Cibinonghilir', 'Desa'),
    ('32.03.04.2009', 'Cianjur Utara', 'Cilaku', 'Ciharashas', 'Desa'),
    ('32.03.04.2010', 'Cianjur Utara', 'Cilaku', 'Mulyasari', 'Desa'),
    ('32.03.07.2001', 'Cianjur Utara', 'Karangtengah', 'Sukamanah', 'Desa'),
    ('32.03.07.2009', 'Cianjur Utara', 'Karangtengah', 'Babakancaringin', 'Desa'),
    ('32.03.07.2012', 'Cianjur Utara', 'Karangtengah', 'Sukataris', 'Desa'),
    ('32.03.07.2013', 'Cianjur Utara', 'Karangtengah', 'Langensari', 'Desa'),
    ('32.03.07.2016', 'Cianjur Utara', 'Karangtengah', 'Sukamulya', 'Desa'),
    ('32.03.02.2002', 'Cianjur Utara', 'Warungkondang', 'Jambudipa', 'Desa'),
    ('32.03.02.2006', 'Cianjur Utara', 'Warungkondang', 'Cisarandi', 'Desa'),
    ('32.03.02.2009', 'Cianjur Utara', 'Warungkondang', 'Ciwalen', 'Desa'),
    ('32.03.02.2010', 'Cianjur Utara', 'Warungkondang', 'Tegallega', 'Desa'),
    ('32.03.02.2014', 'Cianjur Utara', 'Warungkondang', 'Bunisari', 'Desa'),
    ('32.03.02.2016', 'Cianjur Utara', 'Warungkondang', 'Sukamulya', 'Desa'),
    ('32.03.02.2018', 'Cianjur Utara', 'Warungkondang', 'Mekarwangi', 'Desa'),
    ('32.03.05.2005', 'Cianjur Utara', 'Ciranjang', 'Gunungsari', 'Desa'),
    ('32.03.05.2007', 'Cianjur Utara', 'Ciranjang', 'Nanggalamekar', 'Desa'),
    ('32.03.05.2008', 'Cianjur Utara', 'Ciranjang', 'Kertajaya', 'Desa'),
    ('32.03.05.2009', 'Cianjur Utara', 'Ciranjang', 'Sindangsari', 'Desa'),
    ('32.03.10.2001', 'Cianjur Utara', 'Pacet', 'Ciherang', 'Desa'),
    ('32.03.10.2005', 'Cianjur Utara', 'Pacet', 'Sukanagalih', 'Desa'),
    ('32.03.10.2007', 'Cianjur Utara', 'Pacet', 'Cipendawa', 'Desa'),
    ('32.03.10.2010', 'Cianjur Utara', 'Pacet', 'Ciputri', 'Desa'),
    ('32.03.10.2012', 'Cianjur Utara', 'Pacet', 'Gadog', 'Desa'),
    ('32.03.10.2013', 'Cianjur Utara', 'Pacet', 'Sukatani', 'Desa'),
    ('32.03.12.2004', 'Cianjur Utara', 'Cikalongkulon', 'Cijagang', 'Desa'),
    ('32.03.12.2006', 'Cianjur Utara', 'Cikalongkulon', 'Kamurang', 'Desa'),
    ('32.03.12.2008', 'Cianjur Utara', 'Cikalongkulon', 'Ciramagirang', 'Desa'),
    ('32.03.12.2009', 'Cianjur Utara', 'Cikalongkulon', 'Mekarjaya', 'Desa'),
    ('32.03.12.2012', 'Cianjur Utara', 'Cikalongkulon', 'Cigunungherang', 'Desa'),
    ('32.03.12.2017', 'Cianjur Utara', 'Cikalongkulon', 'Mekarsari', 'Desa'),
    ('32.03.12.2018', 'Cianjur Utara', 'Cikalongkulon', 'Mekarmulya', 'Desa'),
    ('32.03.03.2001', 'Cianjur Utara', 'Cibeber', 'Cipetir', 'Desa'),
    ('32.03.03.2008', 'Cianjur Utara', 'Cibeber', 'Cikondang', 'Desa'),
    ('32.03.03.2009', 'Cianjur Utara', 'Cibeber', 'Cibokor', 'Desa'),
    ('32.03.03.2010', 'Cianjur Utara', 'Cibeber', 'Selagedang', 'Desa'),
    ('32.03.03.2012', 'Cianjur Utara', 'Cibeber', 'Kanoman', 'Desa'),
    ('32.03.03.2015', 'Cianjur Utara', 'Cibeber', 'Cisalak', 'Desa'),
    ('32.03.03.2017', 'Cianjur Utara', 'Cibeber', 'Sukamanah', 'Desa'),
    ('32.03.15.2001', 'Cianjur Tengah', 'Campaka', 'Cidadap', 'Desa'),
    ('32.03.15.2002', 'Cianjur Tengah', 'Campaka', 'Cimenteng', 'Desa'),
    ('32.03.15.2004', 'Cianjur Tengah', 'Campaka', 'Sukajadi', 'Desa'),
    ('32.03.15.2005', 'Cianjur Tengah', 'Campaka', 'Sukadana', 'Desa'),
    ('32.03.15.2006', 'Cianjur Tengah', 'Campaka', 'Margaluyu', 'Desa'),
    ('32.03.15.2007', 'Cianjur Tengah', 'Campaka', 'Karyamukti', 'Desa'),
    ('32.03.15.2008', 'Cianjur Tengah', 'Campaka', 'Campaka', 'Desa'),
    ('32.03.25.2001', 'Cianjur Tengah', 'Campakamulya', 'Cibanggala', 'Desa'),
    ('32.03.25.2002', 'Cianjur Tengah', 'Campakamulya', 'Campakawarna', 'Desa'),
    ('32.03.25.2003', 'Cianjur Tengah', 'Campakamulya', 'Sukasirna', 'Desa'),
    ('32.03.25.2004', 'Cianjur Tengah', 'Campakamulya', 'Campakamulya', 'Desa'),
    ('32.03.25.2005', 'Cianjur Tengah', 'Campakamulya', 'Sukabungah', 'Desa'),
    ('32.03.14.2002', 'Cianjur Tengah', 'Sukanagara', 'Sukajembar', 'Desa'),
    ('32.03.14.2003', 'Cianjur Tengah', 'Sukanagara', 'Sukakarya', 'Desa'),
    ('32.03.14.2004', 'Cianjur Tengah', 'Sukanagara', 'Ciguha', 'Desa'),
    ('32.03.14.2005', 'Cianjur Tengah', 'Sukanagara', 'Sukamekar', 'Desa'),
    ('32.03.14.2006', 'Cianjur Tengah', 'Sukanagara', 'Gunungsari', 'Desa'),
    ('32.03.14.2007', 'Cianjur Tengah', 'Sukanagara', 'Sukalaksana', 'Desa'),
    ('32.03.14.2009', 'Cianjur Tengah', 'Sukanagara', 'Sindangsari', 'Desa'),
    ('32.03.14.2010', 'Cianjur Tengah', 'Sukanagara', 'Jayagiri', 'Desa'),
    ('32.03.16.2001', 'Cianjur Tengah', 'Takokak', 'Pasawahan', 'Desa'),
    ('32.03.16.2002', 'Cianjur Tengah', 'Takokak', 'Sindangresmi', 'Desa'),
    ('32.03.16.2003', 'Cianjur Tengah', 'Takokak', 'Sindanghayu', 'Desa'),
    ('32.03.16.2004', 'Cianjur Tengah', 'Takokak', 'Simpang', 'Desa'),
    ('32.03.16.2005', 'Cianjur Tengah', 'Takokak', 'Sukagalih', 'Desa'),
    ('32.03.16.2006', 'Cianjur Tengah', 'Takokak', 'Bungbangsari', 'Desa'),
    ('32.03.16.2007', 'Cianjur Tengah', 'Takokak', 'Cisujen', 'Desa'),
    ('32.03.16.2008', 'Cianjur Tengah', 'Takokak', 'Hegarmanah', 'Desa'),
    ('32.03.16.2009', 'Cianjur Tengah', 'Takokak', 'Waringinsari', 'Desa'),
    ('32.03.19.2003', 'Cianjur Tengah', 'Tanggeung', 'Cilongsong', 'Desa'),
    ('32.03.19.2006', 'Cianjur Tengah', 'Tanggeung', 'Pagermaneuh', 'Desa'),
    ('32.03.19.2007', 'Cianjur Tengah', 'Tanggeung', 'Bojongpetir', 'Desa'),
    ('32.03.19.2009', 'Cianjur Tengah', 'Tanggeung', 'Pasirjambu', 'Desa'),
    ('32.03.19.2010', 'Cianjur Tengah', 'Tanggeung', 'Sirnajaya', 'Desa'),
    ('32.03.19.2013', 'Cianjur Tengah', 'Tanggeung', 'Kertajaya', 'Desa'),
    ('32.03.19.2014', 'Cianjur Tengah', 'Tanggeung', 'Sukajaya', 'Desa'),
    ('32.03.19.2015', 'Cianjur Tengah', 'Tanggeung', 'Padaluyu', 'Desa'),
    ('32.03.18.2001', 'Cianjur Tengah', 'Pagelaran', 'Pagelaran', 'Desa'),
    ('32.03.18.2004', 'Cianjur Tengah', 'Pagelaran', 'Gelaranyar', 'Desa'),
    ('32.03.18.2005', 'Cianjur Tengah', 'Pagelaran', 'Buniwangi', 'Desa'),
    ('32.03.18.2008', 'Cianjur Tengah', 'Pagelaran', 'Pasirbaru', 'Desa'),
    ('32.03.18.2009', 'Cianjur Tengah', 'Pagelaran', 'Bunijaya', 'Desa'),
    ('32.03.18.2010', 'Cianjur Tengah', 'Pagelaran', 'Situhiang', 'Desa'),
    ('32.03.18.2011', 'Cianjur Tengah', 'Pagelaran', 'Mekarsari', 'Desa'),
    ('32.03.18.2012', 'Cianjur Tengah', 'Pagelaran', 'Kertaraharja', 'Desa'),
    ('32.03.18.2013', 'Cianjur Tengah', 'Pagelaran', 'Selagedang', 'Desa'),
    ('32.03.17.2003', 'Cianjur Tengah', 'Kadupandak', 'Sukasari', 'Desa'),
    ('32.03.17.2006', 'Cianjur Tengah', 'Kadupandak', 'Pasirdalem', 'Desa'),
    ('32.03.17.2008', 'Cianjur Tengah', 'Kadupandak', 'Talagasari', 'Desa'),
    ('32.03.17.2009', 'Cianjur Tengah', 'Kadupandak', 'Bojongkasih', 'Desa'),
    ('32.03.17.2011', 'Cianjur Tengah', 'Kadupandak', 'Sukaraharja', 'Desa'),
    ('32.03.17.2016', 'Cianjur Tengah', 'Kadupandak', 'Neglasari', 'Desa'),
    ('32.03.17.2019', 'Cianjur Tengah', 'Kadupandak', 'Wargasari', 'Desa'),
    ('32.03.17.2020', 'Cianjur Tengah', 'Kadupandak', 'Sukaraja', 'Desa'),
    ('32.03.17.2021', 'Cianjur Tengah', 'Kadupandak', 'Kadupandak', 'Desa'),
    ('32.03.17.2022', 'Cianjur Tengah', 'Kadupandak', 'Gandasari', 'Desa'),
    ('32.03.17.2023', 'Cianjur Tengah', 'Kadupandak', 'Sindangsari', 'Desa'),
    ('32.03.29.2002', 'Cianjur Tengah', 'Cijati', 'Cijati', 'Desa'),
    ('32.03.29.2003', 'Cianjur Tengah', 'Cijati', 'Bojonglarang', 'Desa'),
    ('32.03.29.2004', 'Cianjur Tengah', 'Cijati', 'Padaasih', 'Desa'),
    ('32.03.29.2005', 'Cianjur Tengah', 'Cijati', 'Cibodas', 'Desa'),
    ('32.03.29.2006', 'Cianjur Tengah', 'Cijati', 'Sukamahi', 'Desa'),
    ('32.03.29.2007', 'Cianjur Tengah', 'Cijati', 'Sukaluyu', 'Desa'),
    ('32.03.29.2008', 'Cianjur Tengah', 'Cijati', 'Caringin', 'Desa'),
    ('32.03.29.2010', 'Cianjur Tengah', 'Cijati', 'Sukamaju', 'Desa'),
    ('32.03.30.2001', 'Cianjur Tengah', 'Leles', 'Pusakasari', 'Desa'),
    ('32.03.30.2002', 'Cianjur Tengah', 'Leles', 'Walahir', 'Desa'),
    ('32.03.30.2003', 'Cianjur Tengah', 'Leles', 'Purabaya', 'Desa'),
    ('32.03.30.2004', 'Cianjur Tengah', 'Leles', 'Puncakwangi', 'Desa'),
    ('32.03.30.2005', 'Cianjur Tengah', 'Leles', 'Sukajaya', 'Desa'),
    ('32.03.30.2007', 'Cianjur Tengah', 'Leles', 'Sukasirna', 'Desa'),
    ('32.03.30.2008', 'Cianjur Tengah', 'Leles', 'Sukamulya', 'Desa'),
    ('32.03.30.2009', 'Cianjur Tengah', 'Leles', 'Sirnasari', 'Desa'),
    ('32.03.30.2010', 'Cianjur Tengah', 'Leles', 'Karyamukti', 'Desa'),
    ('32.03.30.2011', 'Cianjur Tengah', 'Leles', 'Mandalawangi', 'Desa'),
    ('32.03.30.2012', 'Cianjur Tengah', 'Leles', 'Sindangsari', 'Desa');

-- Asumsi neraca yang diatur admin (satu baris). Kosong berarti memakai
-- bawaan aplikasi: standar 60 liter/orang/hari (batas bawah SPM),
-- kehilangan air perkiraan 20 persen, jiwa per SR 4. Tidak di-seed
-- supaya bawaan tetap satu sumber kebenaran di pipa-core.
CREATE TABLE neraca_pengaturan (
    id                              INTEGER PRIMARY KEY CHECK (id = 1),
    standar_liter_per_orang_hari    DOUBLE PRECISION NOT NULL
                                    CHECK (standar_liter_per_orang_hari BETWEEN 1 AND 1000),
    kehilangan_persen               DOUBLE PRECISION NOT NULL
                                    CHECK (kehilangan_persen BETWEEN 0 AND 90),
    jiwa_per_sr                     DOUBLE PRECISION NOT NULL
                                    CHECK (jiwa_per_sr BETWEEN 1 AND 20),
    diperbarui_oleh                 TEXT NOT NULL,
    diperbarui_pada                 TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Target capaian yang dapat dikonfigurasi admin untuk rekonsiliasi
-- dasbor: sasaran 2027 Jakstrada SPAM, indikator SPM air minum RPJMD,
-- data RISPAM, atau lainnya, selalu dengan sumber dan tahun tertulis.
-- Target yang belum diatur tidak di-seed; dasbor menampilkannya sebagai
-- belum diatur, bukan angka karangan. Hapus lunak beralasan tercatat.
CREATE TABLE target_capaian (
    id                    BIGSERIAL PRIMARY KEY,
    sumber                TEXT NOT NULL CHECK (sumber IN (
                              'jakstrada', 'spm_rpjmd', 'rispam', 'lainnya')),
    tahun                 INTEGER NOT NULL CHECK (tahun BETWEEN 2000 AND 2100),
    cakupan_wilayah       TEXT NOT NULL CHECK (cakupan_wilayah IN (
                              'sasaran', 'kabupaten', 'kecamatan', 'desa')),
    kecamatan             TEXT CHECK (length(btrim(kecamatan)) >= 1),
    kode_kemendagri_desa  TEXT CHECK (kode_kemendagri_desa ~ '^[0-9]{2}\.[0-9]{2}\.[0-9]{2}\.[0-9]{4}$'),
    target_persen         DOUBLE PRECISION CHECK (target_persen BETWEEN 0 AND 100),
    target_jiwa           BIGINT CHECK (target_jiwa BETWEEN 0 AND 100000000),
    target_sr             BIGINT CHECK (target_sr BETWEEN 0 AND 10000000),
    keterangan            TEXT,
    dibuat_oleh           TEXT NOT NULL,
    dibuat_pada           TIMESTAMPTZ NOT NULL DEFAULT now(),
    diperbarui_oleh       TEXT NOT NULL,
    diperbarui_pada       TIMESTAMPTZ NOT NULL DEFAULT now(),
    hapus_alasan          TEXT,
    dihapus_oleh          TEXT,
    dihapus_pada          TIMESTAMPTZ,
    CHECK (target_persen IS NOT NULL OR target_jiwa IS NOT NULL OR target_sr IS NOT NULL),
    CHECK (
        (cakupan_wilayah = 'kecamatan' AND kecamatan IS NOT NULL AND kode_kemendagri_desa IS NULL)
        OR (cakupan_wilayah = 'desa' AND kode_kemendagri_desa IS NOT NULL AND kecamatan IS NULL)
        OR (cakupan_wilayah IN ('sasaran', 'kabupaten')
            AND kecamatan IS NULL AND kode_kemendagri_desa IS NULL)
    )
);
-- Satu target aktif per sumber, tahun, dan cakupan wilayah yang sama.
CREATE UNIQUE INDEX target_capaian_uniq
    ON target_capaian (sumber, tahun, cakupan_wilayah,
                       coalesce(norm_wilayah(kecamatan), ''),
                       coalesce(kode_kemendagri_desa, ''))
    WHERE dihapus_pada IS NULL;
CREATE INDEX target_capaian_daftar_idx
    ON target_capaian (dihapus_pada, sumber, tahun, cakupan_wilayah);
