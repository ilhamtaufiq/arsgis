import './preflight.css'
import './landing.css'
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { fetchMe } from './api'
import { AuthPanel } from './Auth'
import { fetchDesaGeo } from './cakupanApi'
import { formatAngka } from './format'
import { projectPaths } from './landingMap'

// Kemampuan yang benar-benar ada di aplikasi, ditulis apa adanya.
const KEMAMPUAN = [
  {
    judul: 'Peta jaringan per unit SPAM',
    isi: 'Pipa transmisi dan distribusi, katup (valve), reservoir, intake, pompa, menara air, hidran umum, meter induk, dan sambungan rumah — 13 jenis fitur di atas batas desa BPS dan basemap PMTiles yang di-host sendiri. Layer bisa disaring per jenis, titik yang berdekatan dikelompokkan, dan pencarian mencakup unit, desa, dan fitur.',
  },
  {
    judul: 'Data existing per unit dan desa',
    isi: 'Tiap unit SPAM terhubung ke data existing Arumanis: desa dan kecamatan, POKMAS pengelola, sistem layanan, sumber dana, anggaran, dan tahun dibangun. Desa yang belum punya aset terpetakan ditandai supaya jelas mana yang perlu disurvei berikutnya.',
  },
  {
    judul: 'Operasi dan pemeliharaan',
    isi: 'Laporan gangguan bisa dibuat langsung dari panel aset di peta, lengkap dengan foto dan status. Ada jadwal jatuh tempo perawatan dan daftar prioritas rehabilitasi per unit.',
  },
  {
    judul: 'Impor KML/KMZ dengan staging',
    isi: 'Berkas hasil survei GPS masuk ke staging dulu: fitur diperiksa terhadap batas desa unit tujuan, berkas duplikat dikenali dari sidik jarinya, dan laporan impor bisa ditelusuri sebelum data disimpan.',
  },
  {
    judul: 'Kelengkapan data per desa',
    isi: 'Tabel 360 desa yang bisa dicari, diurutkan, dan disaring per status: desa mana yang belum punya batas, POKMAS, atau sambungan rumah tercatat.',
  },
  {
    judul: 'Sinkron baca-saja dari APIAMIS',
    isi: 'Unit SPAM, POKMAS, dan daftar pekerjaan disinkron berkala dari APIAMIS lewat kunci API. APIAMIS tetap sumber kebenaran data; arsgis menyimpan geometri dan data operasional peta di PostgreSQL/PostGIS sendiri.',
  },
]

/** Halaman depan arsgis: peta batas desa Cianjur yang sebenarnya, angka existing, dan isi aplikasi. */
export function LandingPage() {
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe })
  const desa = useQuery({ queryKey: ['desa-geo'], queryFn: fetchDesaGeo, staleTime: 5 * 60_000 })

  const peta = useMemo(() => {
    const features = desa.data?.features ?? []
    const paths = projectPaths(features.map((f) => f.geometry))
    const jumlah = (ambil: (p: (typeof features)[number]['properties']) => number) =>
      features.reduce((total, f) => total + (ambil(f.properties) || 0), 0)
    return {
      paths,
      features,
      desa: features.length,
      kecamatan: new Set(features.map((f) => f.properties.kecamatan)).size,
      unit: jumlah((p) => p.unit_count),
      sr: jumlah((p) => p.sr),
    }
  }, [desa.data])

  const angka = [
    { nilai: peta.unit ? formatAngka(peta.unit) : '364', label: 'unit SPAM tercatat' },
    { nilai: peta.desa ? formatAngka(peta.desa) : '360', label: 'desa dalam 32 kecamatan' },
    { nilai: '±209', label: 'fitur jaringan terpetakan (±9,36 km pipa, per Desember 2026)' },
    { nilai: peta.sr ? formatAngka(peta.sr) : '54.404', label: 'sambungan rumah tercatat' },
  ]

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
              baca-saja ke data existing Arumanis.
            </p>
            <div className="landing-cta">
              <a href="/peta" className="landing-tombol-utama">
                Buka peta jaringan
              </a>
              <a href="/dashboard" className="landing-tombol">
                Buka dasbor
              </a>
            </div>
            <p className="landing-catatan">Peta dan dasbor memerlukan akun. Peta di samping ini batas desa Cianjur yang sebenarnya.</p>
          </div>

          <figure className="landing-peta">
            {desa.isPending ? (
              <div className="landing-peta-status" role="status">
                Memuat peta batas desa…
              </div>
            ) : desa.isError ? (
              <div className="landing-peta-status">
                Peta batas desa belum bisa dimuat. Angka existing per Desember 2026: 364 unit SPAM, 360 desa dalam
                32 kecamatan, 54.404 sambungan rumah tercatat — bersumber Arumanis/APIAMIS.
              </div>
            ) : (
              <svg
                viewBox="0 0 800 620"
                role="img"
                aria-label={`Peta batas ${peta.desa} desa dalam ${peta.kecamatan} kecamatan di Kabupaten Cianjur`}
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
                Batas {peta.desa || 360} desa dalam {peta.kecamatan || 32} kecamatan, Kabupaten Cianjur. Sumber
                batas: BPS, dimuat langsung dari data arsgis.
              </p>
            </figcaption>
          </figure>
        </section>

        <section className="landing-angka" aria-label="Angka existing">
          {angka.map((a) => (
            <div key={a.label} className="landing-angka-item">
              <strong>{a.nilai}</strong>
              <span>{a.label}</span>
            </div>
          ))}
        </section>

        <section className="landing-isi">
          <h2>Isi aplikasi</h2>
          <ol className="landing-kemampuan">
            {KEMAMPUAN.map((k, i) => (
              <li key={k.judul}>
                <span className="landing-nomor" aria-hidden="true">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <div>
                  <h3>{k.judul}</h3>
                  <p>{k.isi}</p>
                </div>
              </li>
            ))}
          </ol>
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
