import './preflight.css'
import './landing.css'
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { fetchMe } from './api'
import { AuthPanel } from './Auth'
import { fetchDesaGeo } from './cakupanApi'
import { projectPaths } from './landingMap'

// Kemampuan yang benar-benar ada di aplikasi, ditulis apa adanya.
const KEMAMPUAN = [
  {
    judul: 'Peta jaringan per unit SPAM',
    isi: 'Pipa transmisi dan distribusi, katup, reservoir, intake, pompa, menara air, hidran umum, meter induk, dan sambungan rumah — berbagai jenis fitur jaringan di atas batas desa BPS dan peta dasar yang dihosting sendiri. Lapisan peta bisa disaring per jenis, titik yang berdekatan dikelompokkan, dan pencarian mencakup unit, desa, dan fitur.',
  },
  {
    judul: 'Data per unit dan desa',
    isi: 'Tiap unit terhubung ke data Arumanis: desa dan kecamatan, kelompok pengelola, sistem layanan, sumber dana, anggaran, dan tahun dibangun. Desa yang belum punya aset terpetakan ditandai supaya jelas mana yang perlu disurvei berikutnya.',
  },
  {
    judul: 'Pelanggan dan pemeliharaan',
    isi: 'Data pelanggan per desa serta catatan gangguan dan perawatan jaringan, tercatat per unit dan terhubung ke asetnya di peta.',
  },
  {
    judul: 'Simulasi hidrolik EPANET',
    isi: 'Model jaringan dari data peta yang ada bisa dijalankan untuk melihat tekanan dan aliran di tiap titik, lalu dibandingkan antarskenario sebelum keputusan diambil di lapangan.',
  },
  {
    judul: 'Impor KML/KMZ dengan pemeriksaan awal',
    isi: 'Berkas hasil survei masuk ke pemeriksaan awal dulu: fitur diperiksa terhadap batas desa unit tujuan, berkas duplikat dikenali dari sidik jarinya, dan laporan impor bisa ditelusuri sebelum data disimpan.',
  },
  {
    judul: 'Kelengkapan data per desa',
    isi: 'Tabel seluruh desa di Kabupaten Cianjur yang bisa dicari, diurutkan, dan disaring per status: desa mana yang belum punya batas, kelompok pengelola, atau sambungan rumah tercatat.',
  },
  {
    judul: 'Terhubung ke data Arumanis',
    isi: 'Unit, kelompok pengelola, dan daftar pekerjaan diperbarui berkala dari Arumanis. Data utama tetap dikelola di Arumanis; arsgis menyimpan peta jaringan dan catatan operasionalnya.',
  },
]

/** Halaman depan arsgis: peta batas desa Cianjur yang sebenarnya dan isi aplikasi, tanpa angka statistik. */
export function LandingPage() {
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe })
  const desa = useQuery({ queryKey: ['desa-geo'], queryFn: fetchDesaGeo, staleTime: 5 * 60_000 })

  const peta = useMemo(() => {
    const features = desa.data?.features ?? []
    return { paths: projectPaths(features.map((f) => f.geometry)), features }
  }, [desa.data])

  return (
    <div className="landing">
      <header className="landing-header">
        <a href="/" className="landing-wordmark">
          arsgis
          <span>WebGIS perpipaan SPAM · Kabupaten Cianjur</span>
        </a>
        <nav className="landing-nav" aria-label="Utama">
          <a href="/dashboard">Dasbor</a>
          <a href="/peta">Peta</a>
          <AuthPanel user={me.data ?? null} inline />
        </nav>
      </header>

      <main className="landing-main">
        <section className="landing-hero">
          <div className="landing-hero-teks">
            <h1>Jaringan air minum Cianjur, dipetakan per unit SPAM.</h1>
            <p>
              arsgis adalah peta kerja Bidang Air Minum dan Sanitasi: jaringan pipa tiap unit SPAM, pelanggan per dusun, dan laporan gangguan dari lapangan — dalam satu aplikasi, terhubung
              ke data Arumanis.
            </p>
            <div className="landing-cta">
              <a href="/peta" className="landing-tombol-utama">
                Buka peta jaringan
              </a>
              <a href="/dashboard" className="landing-tombol">
                Buka dasbor
              </a>
            </div>
            <p className="landing-catatan">
              {me.data
                ? `Anda sudah masuk sebagai ${me.data.username}. Peta di samping ini batas desa Cianjur yang sebenarnya.`
                : 'Peta dan dasbor memerlukan akun. Peta di samping ini batas desa Cianjur yang sebenarnya.'}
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
        <div>
          <strong>arsgis</strong> — Bidang Air Minum dan Sanitasi, Dinas Perumahan dan Kawasan Permukiman Kabupaten
          Cianjur.
        </div>
        <nav aria-label="Tautan terkait">
          <a href="https://arumanis.cianjur.space">Arumanis</a>
          <a href="/peta">Peta jaringan</a>
          <a href="/dashboard">Dasbor</a>
        </nav>
      </footer>
    </div>
  )
}
