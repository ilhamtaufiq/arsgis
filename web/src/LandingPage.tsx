import './preflight.css'
import './landing.css'
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { fetchMe } from './api'
import { AuthPanel } from './Auth'
import { fetchDesaGeo } from './cakupanApi'
import { projectPaths } from './landingMap'
import { keadaanSesi, menuLanding } from './landingMenu'

/** Muncul halus saat bagian masuk layar; tanpa library animasi. */
function useReveal() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const root = ref.current
    if (!root) return
    if (!('IntersectionObserver' in window)) {
      root.querySelectorAll('.reveal').forEach((el) => el.classList.add('is-visible'))
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible')
            io.unobserve(entry.target)
          }
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -6% 0px' },
    )
    const amati = () =>
      root.querySelectorAll('.reveal:not(.is-visible)').forEach((el) => {
        // Elemen yang sudah di layar (mis. CTA setelah status sesi diketahui) langsung tampil.
        const r = el.getBoundingClientRect()
        if (r.top < window.innerHeight && r.bottom > 0) el.classList.add('is-visible')
        else io.observe(el)
      })
    amati()
    // CTA baru dirender setelah status sesi diketahui; amati elemen reveal yang menyusul.
    const mo = new MutationObserver(amati)
    mo.observe(root, { childList: true, subtree: true })
    return () => {
      io.disconnect()
      mo.disconnect()
    }
  }, [])
  return ref
}

function Ikon({ children }: { children: ReactNode }) {
  return (
    <svg
      className="landing-ikon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

/** Skema jaringan pipa: garis dan simpul, digambar sebagai ilustrasi fitur yang jujur. */
function SkemaJaringan() {
  return (
    <svg className="landing-skema" viewBox="0 0 320 150" aria-hidden="true">
      <path className="skema-garis skema-alir" d="M28 118 C90 118 96 62 158 62 L292 62" />
      <path className="skema-garis" d="M158 62 C190 62 196 104 238 104" />
      <path className="skema-garis" d="M96 92 C120 92 128 34 168 30" />
      <circle className="skema-simpul skema-sumber" cx="28" cy="118" r="9" />
      <circle className="skema-simpul" cx="158" cy="62" r="6" />
      <circle className="skema-simpul" cx="238" cy="104" r="5" />
      <circle className="skema-simpul" cx="292" cy="62" r="5" />
      <circle className="skema-simpul" cx="168" cy="30" r="5" />
      <rect className="skema-tandon" x="146" y="18" width="44" height="10" rx="3" />
    </svg>
  )
}

/** Skema profil memanjang: garis tanah dan garis hidrolik. */
function SkemaProfil() {
  return (
    <svg className="landing-skema" viewBox="0 0 320 150" aria-hidden="true">
      <path className="skema-tanah" d="M8 128 L70 84 L128 104 L190 58 L252 82 L312 44 L312 142 L8 142 Z" />
      <path className="skema-garis skema-alir" d="M8 52 C90 58 210 76 312 96" />
      <path className="skema-garis skema-putus" d="M8 128 L70 84 L128 104 L190 58 L252 82 L312 44" />
      <circle className="skema-simpul skema-sumber" cx="8" cy="52" r="6" />
      <circle className="skema-simpul" cx="190" cy="72" r="5" />
      <circle className="skema-simpul" cx="312" cy="96" r="5" />
    </svg>
  )
}

type Kemampuan = {
  judul: string
  isi: string
  kelas: string
  ikon: ReactNode
  skema?: ReactNode
}

// Kemampuan yang benar-benar ada di aplikasi, ditulis apa adanya dan dipadatkan.
const KEMAMPUAN: Kemampuan[] = [
  {
    judul: 'Peta jaringan per unit',
    isi: 'Pipa, katup, reservoir, pompa, meter induk, dan sambungan rumah tiap unit SPAM digambar di atas batas desa. Lapisan disaring per jenis aset; pencarian mencakup unit, desa, dan aset.',
    kelas: 'kartu-lebar',
    skema: <SkemaJaringan />,
    ikon: (
      <Ikon>
        <circle cx="5" cy="19" r="2.4" />
        <circle cx="12" cy="9" r="2.4" />
        <circle cx="19" cy="15" r="2.4" />
        <path d="M7 17.5 10.2 11M14.2 10.2 17 13M7.4 19h9.2" />
      </Ikon>
    ),
  },
  {
    judul: 'Simulasi hidrolik EPANET',
    isi: 'Tekanan dan aliran jaringan diuji di model. Rekomendasi perbaikan dibuktikan lewat simulasi ulang sebelum diterapkan, lengkap dengan profil memanjang dan laporan PDF.',
    kelas: 'kartu-lebar',
    skema: <SkemaProfil />,
    ikon: (
      <Ikon>
        <path d="M4 19c4-1 5-8 8-8s4 5 8 4" />
        <path d="M4 5v14h16" />
        <circle cx="12" cy="11" r="1.6" />
      </Ikon>
    ),
  },
  {
    judul: 'Data unit dan desa',
    isi: 'Desa layanan, kelompok pengelola, sumber dana, dan tahun dibangun tercatat per unit. Desa tanpa aset terpetakan ditandai untuk survei berikutnya.',
    kelas: '',
    ikon: (
      <Ikon>
        <path d="M12 21s-6.5-5.4-6.5-10.4A6.5 6.5 0 0 1 12 4a6.5 6.5 0 0 1 6.5 6.6C18.5 15.6 12 21 12 21Z" />
        <circle cx="12" cy="10.5" r="2.2" />
      </Ikon>
    ),
  },
  {
    judul: 'Pelanggan dan perawatan',
    isi: 'Pelanggan tercatat per desa; gangguan dan perawatan terhubung ke asetnya di peta, termasuk jadwal yang jatuh tempo.',
    kelas: '',
    ikon: (
      <Ikon>
        <path d="M14.5 6.5a4 4 0 0 1 5.2-3.8l-2.9 2.9 1.4 2.4 3.4-.6a4 4 0 0 1-5.2 3.9L8 19.5a2.1 2.1 0 0 1-3-3l8.2-8.2a4 4 0 0 1 1.3-1.8Z" />
      </Ikon>
    ),
  },
  {
    judul: 'Impor hasil survei',
    isi: 'Berkas KML, KMZ, dan GPX diperiksa terhadap batas desa unit tujuan. Berkas yang sama tidak masuk dua kali.',
    kelas: '',
    ikon: (
      <Ikon>
        <path d="M12 4v10m0 0 4-4m-4 4-4-4" />
        <path d="M4 17v2.5A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5V17" />
      </Ikon>
    ),
  },
  {
    judul: 'Kelengkapan data desa',
    isi: 'Seluruh desa bisa dicari dan disaring menurut batas wilayah, kelompok pengelola, dan sambungan rumah yang tercatat.',
    kelas: '',
    ikon: (
      <Ikon>
        <path d="M5 5.5A1.5 1.5 0 0 1 6.5 4H19v15H6.5A1.5 1.5 0 0 0 5 20.5v-15Z" />
        <path d="M5 19.5A1.5 1.5 0 0 1 6.5 18H19" />
        <path d="m9 10 2 2 4-4.5" />
      </Ikon>
    ),
  },
]

const ALUR = [
  { tahap: 'Petakan', isi: 'Jaringan dan aset digambar di atas batas desa.' },
  { tahap: 'Catat', isi: 'Pelanggan, gangguan, dan perawatan terhubung ke aset.' },
  { tahap: 'Uji', isi: 'Tekanan diuji di model sebelum dikerjakan.' },
  { tahap: 'Perbaiki', isi: 'Rekomendasi teruji diterapkan, hasilnya dilaporkan.' },
]

const PITA = ['Pipa transmisi', 'Reservoir', 'Katup', 'Pompa', 'Meter induk', 'Sambungan rumah', 'Mata air', 'Hidran umum']

/** Halaman depan arsgis: peta batas desa Cianjur yang sebenarnya dan isi aplikasi, tanpa angka statistik. */
export function LandingPage() {
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe })
  const desa = useQuery({ queryKey: ['desa-geo'], queryFn: fetchDesaGeo, staleTime: 5 * 60_000 })
  const menu = menuLanding(keadaanSesi(me.isPending, me.data != null))
  const rootRef = useReveal()
  const [desaAktif, setDesaAktif] = useState<string | null>(null)

  const peta = useMemo(() => {
    const features = desa.data?.features ?? []
    return { paths: projectPaths(features.map((f) => f.geometry)), features }
  }, [desa.data])

  return (
    <div className="landing" ref={rootRef}>
      <header className="landing-header">
        <a href="/" className="landing-wordmark">
          <img src="/favicon.svg" alt="" width="40" height="40" className="landing-logo" />
          <span className="landing-wordmark-teks">
            arsgis
            <span>arumanis Geographic Information System</span>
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
            <p className="landing-eyebrow hero-masuk">Peta kerja air minum dan sanitasi</p>
            <h1 className="hero-masuk" style={{ '--tunda': '60ms' } as CSSProperties}>
              Jaringan air minum Cianjur,{' '}
              <span className="landing-aksen">
                dipetakan
                <svg viewBox="0 0 220 12" preserveAspectRatio="none" aria-hidden="true">
                  <path d="M3 9 C60 3 160 3 217 8" />
                </svg>
              </span>{' '}
              per unit SPAM.
            </h1>
            <p className="landing-lead hero-masuk" style={{ '--tunda': '120ms' } as CSSProperties}>
              Lihat pipa tiap unit, catat pelanggan dan gangguan, lalu uji tekanan jaringan sebelum
              perbaikan dikerjakan di lapangan.
            </p>
            {menu.tampilDasborPeta && (
              <div className="landing-cta" style={{ '--tunda': '180ms' } as CSSProperties}>
                <a href="/peta" className="landing-tombol-utama">
                  Buka peta jaringan
                  <span aria-hidden="true">→</span>
                </a>
                <a href="/dashboard" className="landing-tombol">
                  Buka dasbor
                </a>
              </div>
            )}
            {menu.tampilMasuk && (
              <div className="landing-cta" style={{ '--tunda': '180ms' } as CSSProperties}>
                <a href="/masuk?next=%2Fpeta" className="landing-tombol-utama">
                  Masuk untuk membuka peta
                  <span aria-hidden="true">→</span>
                </a>
              </div>
            )}
            <p className="landing-catatan hero-masuk" style={{ '--tunda': '240ms' } as CSSProperties}>
              {menu.tampilAkun && me.data
                ? `Anda sudah masuk sebagai ${me.data.username}. Peta ini batas desa Cianjur yang sebenarnya — arahkan penunjuk atau sentuh untuk melihat nama desanya.`
                : 'Peta jaringan dan dasbor hanya untuk pengguna yang sudah masuk. Peta ini batas desa Cianjur yang sebenarnya — arahkan penunjuk atau sentuh untuk melihat nama desanya.'}
            </p>
          </div>

          <figure className="landing-peta hero-masuk" style={{ '--tunda': '140ms' } as CSSProperties}>
            <span className="landing-peta-label">Batas desa · data asli</span>
            {desa.isPending ? (
              <div className="landing-peta-status" role="status">
                Memuat peta batas desa…
              </div>
            ) : desa.isError ? (
              <div className="landing-peta-status">
                Peta batas desa belum bisa dimuat. Muat ulang halaman untuk mencoba lagi.
              </div>
            ) : (
              <>
                <svg viewBox="0 0 800 620" role="img" aria-label="Peta batas desa di Kabupaten Cianjur">
                  {peta.features.map((f, i) =>
                    peta.paths[i] ? (
                      <path
                        key={f.properties.id}
                        d={peta.paths[i]!}
                        className="landing-desa"
                        onMouseEnter={() => setDesaAktif(`${f.properties.nama}, Kecamatan ${f.properties.kecamatan}`)}
                        onClick={() => setDesaAktif(`${f.properties.nama}, Kecamatan ${f.properties.kecamatan}`)}
                      >
                        <title>
                          {f.properties.nama}, Kecamatan {f.properties.kecamatan}
                        </title>
                      </path>
                    ) : null,
                  )}
                </svg>
                <p className="landing-peta-nama" aria-live="polite">
                  {desaAktif ?? 'Arahkan penunjuk atau sentuh satu desa'}
                </p>
              </>
            )}
            <figcaption>
              <p className="landing-legenda">
                <span className="landing-legenda-kotak" aria-hidden="true" /> Batas desa
                <span className="landing-legenda-utara" aria-hidden="true">↑ U</span>
              </p>
              <p>Batas desa di seluruh Kabupaten Cianjur. Sumber batas: BPS, dimuat langsung dari data arsgis.</p>
            </figcaption>
          </figure>
        </section>

        <div className="landing-pita" aria-hidden="true">
          <div className="landing-pita-jalur">
            {[...PITA, ...PITA].map((kata, i) => (
              <span key={i}>
                {kata}
                <i />
              </span>
            ))}
          </div>
        </div>

        <section className="landing-isi" aria-labelledby="isi-aplikasi">
          <div className="landing-isi-kepala reveal">
            <h2 id="isi-aplikasi">Isi aplikasi</h2>
            <p>Dari gambar jaringan di peta sampai uji tekanan, dalam satu tempat kerja.</p>
          </div>
          <ul className="landing-bento">
            {KEMAMPUAN.map((k, i) => (
              <li
                key={k.judul}
                className={`landing-kartu reveal ${k.kelas}`}
                style={{ '--tunda': `${(i % 3) * 70}ms` } as CSSProperties}
              >
                <div className="landing-kartu-ikon">{k.ikon}</div>
                <h3>{k.judul}</h3>
                <p>{k.isi}</p>
                {k.skema}
              </li>
            ))}
          </ul>
        </section>

        <section className="landing-alur" aria-labelledby="alur-kerja">
          <h2 id="alur-kerja" className="reveal">
            Cara kerjanya
          </h2>
          <ol>
            {ALUR.map((a, i) => (
              <li key={a.tahap} className="reveal" style={{ '--tunda': `${i * 90}ms` } as CSSProperties}>
                <span className="landing-alur-titik" aria-hidden="true" />
                <h3>{a.tahap}</h3>
                <p>{a.isi}</p>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-footer-isi">
          <div className="landing-footer-teks">
            <p className="landing-footer-merek">
              <img src="/favicon.svg" alt="" width="30" height="30" className="landing-logo" />
              <strong>arsgis</strong>
              <span>arumanis Geographic Information System</span>
            </p>
            <p>
              Bagian dari arumanis, project kolektif dengan sumber terbuka. Bukan kanal resmi Pemerintah
              Kabupaten Cianjur. Data yang ditampilkan mengacu pada instansi terkait di Pemerintah Kabupaten
              Cianjur dan tidak bebas digunakan di luar kewenangan, izin, dan tujuan instansi tersebut.
            </p>
            <p className="landing-atribusi">
              Peta dasar, batas wilayah, dan data elevasi bersumber dari{' '}
              <a href="https://tanahair.indonesia.go.id/">Ina-Geoportal</a>, Badan Informasi Geospasial (BIG).
              Batas desa pada halaman ini bersumber dari BPS.
            </p>
          </div>
          <nav aria-label="Tautan terkait">
            <a href="https://arumanis.cianjur.space">arumanis</a>
            <a href="https://ppid.cianjurkab.go.id/">PPID Kabupaten Cianjur</a>
            <a href="https://opendata.cianjurkab.go.id/">Open Data Kabupaten Cianjur</a>
            {menu.tampilDasborPeta && (
              <>
                <a href="/peta">Peta jaringan</a>
                <a href="/dashboard">Dasbor</a>
              </>
            )}
          </nav>
        </div>
      </footer>
    </div>
  )
}
