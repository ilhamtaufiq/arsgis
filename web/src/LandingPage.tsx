import './preflight.css'
import './landing.css'
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { fetchMe } from './api'
import { AuthPanel } from './Auth'
import { fetchDesaGeo } from './cakupanApi'
import { projectPaths } from './landingMap'
import { keadaanSesi, menuLanding } from './landingMenu'

// Kemampuan yang benar-benar ada di aplikasi, ditulis apa adanya.
const KEMAMPUAN = [
  {
    judul: 'Peta jaringan per unit',
    isi: 'Pipa, katup, reservoir, pompa, meter induk, dan sambungan rumah tiap unit SPAM digambar di atas batas desa dan peta dasar. Lapisan bisa disaring per jenis aset, dan pencarian mencakup unit, desa, serta aset.',
  },
  {
    judul: 'Data unit dan desa',
    isi: 'Tiap unit memuat desa layanannya, kelompok pengelola, sumber dana, dan tahun dibangun. Desa yang belum punya aset terpetakan ditandai, jadi jelas mana yang perlu disurvei berikutnya.',
  },
  {
    judul: 'Pelanggan, gangguan, dan perawatan',
    isi: 'Pelanggan tercatat per desa. Gangguan dan perawatan jaringan dicatat per unit dan terhubung ke asetnya di peta, termasuk jadwal perawatan yang jatuh tempo.',
  },
  {
    judul: 'Simulasi hidrolik EPANET',
    isi: 'Jaringan yang sudah terpetakan bisa diuji tekanannya dan alirannya. Rekomendasi perbaikan dibuktikan dulu lewat simulasi ulang sebelum diterapkan, lengkap dengan profil memanjang jalur dan laporan PDF yang bisa diunduh.',
  },
  {
    judul: 'Impor hasil survei',
    isi: 'Berkas KML, KMZ, dan GPX dari lapangan diperiksa dulu terhadap batas desa unit tujuan. Berkas yang sama tidak masuk dua kali, dan hasil impor bisa ditelusuri sebelum datanya disimpan.',
  },
  {
    judul: 'Kelengkapan data desa',
    isi: 'Seluruh desa di Kabupaten Cianjur bisa dicari dan disaring menurut kelengkapannya: batas wilayah, kelompok pengelola, dan sambungan rumah yang sudah tercatat.',
  },
]

/** Halaman depan arsgis: peta batas desa Cianjur yang sebenarnya dan isi aplikasi, tanpa angka statistik. */
export function LandingPage() {
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe })
  const desa = useQuery({ queryKey: ['desa-geo'], queryFn: fetchDesaGeo, staleTime: 5 * 60_000 })
  const menu = menuLanding(keadaanSesi(me.isPending, me.data != null))

  const peta = useMemo(() => {
    const features = desa.data?.features ?? []
    return { paths: projectPaths(features.map((f) => f.geometry)), features }
  }, [desa.data])

  return (
    <div className="landing">
      <header className="landing-header">
        <a href="/" className="landing-wordmark">
          <img src="/favicon.svg" alt="" width="40" height="40" className="landing-logo" />
          <span className="landing-wordmark-teks">
            arsgis
            <span>WebGIS perpipaan SPAM · Kabupaten Cianjur</span>
          </span>
        </a>
        <nav className="landing-nav" aria-label="Utama">
          {menu.tampilDasborPeta && (
            <>
              <a href="/dashboard">Dasbor</a>
              <a href="/peta">Peta</a>
            </>
          )}
          {(menu.tampilMasuk || menu.tampilAkun) && <AuthPanel user={me.data ?? null} inline />}
        </nav>
      </header>

      <main className="landing-main">
        <section className="landing-hero">
          <div className="landing-hero-teks">
            <h1>Jaringan air minum Cianjur, dipetakan per unit SPAM.</h1>
            <p>
              arsgis dipakai untuk melihat pipa tiap unit, mencatat pelanggan dan gangguan, lalu menguji
              tekanan jaringan sebelum perbaikan dikerjakan di lapangan.
            </p>
            {menu.tampilDasborPeta && (
              <div className="landing-cta">
                <a href="/peta" className="landing-tombol-utama">
                  Buka peta jaringan
                </a>
                <a href="/dashboard" className="landing-tombol">
                  Buka dasbor
                </a>
              </div>
            )}
            {menu.tampilMasuk && (
              <div className="landing-cta">
                <a href="/masuk?next=%2Fpeta" className="landing-tombol-utama">
                  Masuk untuk membuka peta
                </a>
              </div>
            )}
            <p className="landing-catatan">
              {menu.tampilAkun && me.data
                ? `Anda sudah masuk sebagai ${me.data.username}. Peta di samping ini batas desa Cianjur yang sebenarnya.`
                : 'Peta jaringan dan dasbor hanya untuk pengguna yang sudah masuk. Peta di samping ini batas desa Cianjur yang sebenarnya.'}
            </p>
          </div>

          <figure className="landing-peta">
            {desa.isPending ? (
              <div className="landing-peta-status" role="status">
                Memuat peta batas desa…
              </div>
            ) : desa.isError ? (
              <div className="landing-peta-status">
                Peta batas desa belum bisa dimuat. Muat ulang halaman untuk mencoba lagi.
              </div>
            ) : (
              <svg
                viewBox="0 0 800 620"
                role="img"
                aria-label="Peta batas desa di Kabupaten Cianjur"
              >
                {peta.features.map((f, i) =>
                  peta.paths[i] ? (
                    <path
                      key={f.properties.id}
                      d={peta.paths[i]!}
                      fill="#efe6da"
                      stroke="#a89a83"
                      strokeWidth="0.7"
                    >
                      <title>
                        {f.properties.nama}, Kecamatan {f.properties.kecamatan}
                      </title>
                    </path>
                  ) : null,
                )}
              </svg>
            )}
            <figcaption>
              <p>
                Batas desa di seluruh Kabupaten Cianjur. Sumber batas: BPS, dimuat langsung dari data arsgis.
              </p>
            </figcaption>
          </figure>
        </section>

        <section className="landing-isi">
          <h2>Isi aplikasi</h2>
          <ul className="landing-kemampuan">
            {KEMAMPUAN.map((k) => (
              <li key={k.judul}>
                <div>
                  <h3>{k.judul}</h3>
                  <p>{k.isi}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-footer-teks">
          <p className="landing-footer-merek">
            <img src="/favicon.svg" alt="" width="28" height="28" className="landing-logo" />
            <strong>arsgis</strong>
          </p>
          <p>
            Bagian dari arumanis, project kolektif dengan sumber terbuka. Bukan kanal resmi Pemerintah
            Kabupaten Cianjur. Data yang ditampilkan mengacu pada instansi terkait di Pemerintah Kabupaten
            Cianjur dan tidak bebas digunakan di luar kewenangan, izin, dan tujuan instansi tersebut.
            Informasi publik dapat diminta melalui PPID Kabupaten Cianjur, dan dataset yang diterbitkan
            untuk publik tersedia di Open Data Kabupaten Cianjur.
          </p>
        </div>
        <nav aria-label="Tautan terkait">
          <a href="https://arumanis.cianjur.space">Arumanis</a>
          <a href="https://ppid.cianjurkab.go.id/">PPID Kabupaten Cianjur</a>
          <a href="https://opendata.cianjurkab.go.id/">Open Data Kabupaten Cianjur</a>
          {menu.tampilDasborPeta && (
            <>
              <a href="/peta">Peta jaringan</a>
              <a href="/dashboard">Dasbor</a>
            </>
          )}
        </nav>
      </footer>
    </div>
  )
}
