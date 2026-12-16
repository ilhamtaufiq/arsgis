import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import L from 'leaflet'
import {
  CacheCariAlamat,
  JEDA_CARI_ALAMAT_MS,
  SUMBER_ALAMAT,
  formatKoordinat,
  hasilDariKoordinat,
  layakCariAlamat,
  parseKoordinat,
  petakanHasilAlamat,
  urlCariAlamat,
  type HasilLokasi,
} from './cariLokasi'
import { SUMBER_ELEVASI, ambilElevasi } from './elevasi'
import './cari-lokasi.css'

export type StatusCariAlamat = 'diam' | 'memuat' | 'selesai' | 'galat'

const cacheAlamat = new CacheCariAlamat()
const BATAS_WAKTU_MS = 8000

/**
 * Hasil alamat dari Nominatim publik untuk query saat ini. Permintaan
 * di-debounce, dibatalkan bila query berubah, dan hasil query sama diambil
 * dari cache sesi, sesuai kebijakan pemakaian layanan publik itu.
 */
export function useCariAlamat(query: string): { hasil: HasilLokasi[]; status: StatusCariAlamat; pesan: string | null } {
  const [keadaan, setKeadaan] = useState<{
    query: string
    hasil: HasilLokasi[]
    status: StatusCariAlamat
    pesan: string | null
  }>({ query: '', hasil: [], status: 'diam', pesan: null })

  useEffect(() => {
    if (!layakCariAlamat(query)) {
      setKeadaan({ query, hasil: [], status: 'diam', pesan: null })
      return
    }
    const tersimpan = cacheAlamat.ambil(query)
    if (tersimpan) {
      setKeadaan({ query, hasil: tersimpan, status: 'selesai', pesan: null })
      return
    }
    setKeadaan({ query, hasil: [], status: 'memuat', pesan: null })
    const kontrol = new AbortController()
    let waktuHabis = false
    const jeda = setTimeout(() => {
      const batas = setTimeout(() => {
        waktuHabis = true
        kontrol.abort()
      }, BATAS_WAKTU_MS)
      fetch(urlCariAlamat(query), { signal: kontrol.signal, headers: { Accept: 'application/json' } })
        .then(async (res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          return res.json() as Promise<unknown>
        })
        .then((data) => {
          const hasil = petakanHasilAlamat(data)
          cacheAlamat.simpan(query, hasil)
          setKeadaan({ query, hasil, status: 'selesai', pesan: null })
        })
        .catch((err: unknown) => {
          if (kontrol.signal.aborted && !waktuHabis) return // query berubah, hasil basi dibuang
          setKeadaan({
            query,
            hasil: [],
            status: 'galat',
            pesan: waktuHabis
              ? 'Pencarian alamat kehabisan waktu. Coba lagi, atau cari dengan koordinat.'
              : `Pencarian alamat gagal${err instanceof Error && err.message.startsWith('HTTP') ? ` (${err.message})` : ' (jaringan)'}. Pencarian lain tetap bisa dipakai.`,
          })
        })
        .finally(() => clearTimeout(batas))
    }, JEDA_CARI_ALAMAT_MS)
    return () => {
      clearTimeout(jeda)
      kontrol.abort()
    }
  }, [query])

  // Hasil query sebelumnya tidak ditampilkan untuk ketikan yang baru.
  return keadaan.query === query ? keadaan : { hasil: [], status: 'diam' as StatusCariAlamat, pesan: null }
}

async function salinTeks(teks: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(teks)
    return true
  } catch {
    const area = document.createElement('textarea')
    area.value = teks
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    let berhasil = false
    try {
      berhasil = document.execCommand('copy')
    } catch {
      berhasil = false
    }
    area.remove()
    return berhasil
  }
}

/**
 * Pin sementara hasil pencarian lokasi. Popup berisi label, koordinat,
 * tombol salin, dan hapus pin. Pin tidak mengubah data atau model; kliknya
 * hanya membuka popup, tidak meneruskan klik ke alat gambar di bawahnya.
 */
export function pasangPinLokasi(map: L.Map, lokasi: HasilLokasi, onHapus: () => void): L.Marker {
  const koordinat = formatKoordinat(lokasi.lat, lokasi.lng)
  const isi = document.createElement('div')
  isi.className = 'cari-lokasi-popup'
  const judul = document.createElement('strong')
  judul.textContent = lokasi.label
  const sub = document.createElement('span')
  sub.textContent = lokasi.sub
  const titik = document.createElement('span')
  titik.className = 'cari-lokasi-popup-koordinat'
  titik.textContent = koordinat
  // Elevasi tanah dari DEM, diisi async; gagal = barisnya tidak tampil.
  const elevasi = document.createElement('span')
  elevasi.className = 'cari-lokasi-popup-koordinat'
  elevasi.textContent = 'Elevasi tanah: mendeteksi…'
  void ambilElevasi([{ lat: lokasi.lat, lng: lokasi.lng }])
    .then(([v]) => {
      elevasi.textContent =
        v === null
          ? ''
          : `Elevasi tanah ±${v.toFixed(1).replace('.', ',')} m (${SUMBER_ELEVASI})`
    })
    .catch(() => {
      elevasi.textContent = ''
    })
  const aksi = document.createElement('div')
  aksi.className = 'cari-lokasi-popup-aksi'
  const tombolSalin = document.createElement('button')
  tombolSalin.type = 'button'
  tombolSalin.textContent = 'Salin koordinat'
  tombolSalin.addEventListener('click', () => {
    void salinTeks(koordinat).then((berhasil) => {
      tombolSalin.textContent = berhasil ? 'Tersalin' : 'Gagal menyalin'
    })
  })
  const tombolHapus = document.createElement('button')
  tombolHapus.type = 'button'
  tombolHapus.textContent = 'Hapus pin'
  tombolHapus.addEventListener('click', onHapus)
  aksi.append(tombolSalin, tombolHapus)
  isi.append(judul, sub, titik, elevasi, aksi)

  const marker = L.marker([lokasi.lat, lokasi.lng], {
    icon: L.divIcon({
      className: '',
      html: '<div class="cari-lokasi-pin" aria-hidden="true"></div>',
      iconSize: [30, 30],
      iconAnchor: [15, 28],
    }),
    keyboard: true,
    title: lokasi.label,
    zIndexOffset: 1000,
  })
  marker.bindPopup(isi, { offset: [0, -24] })
  marker.addTo(map)
  return marker
}

/** Terbang ke hasil pencarian dan buka popup pinnya. */
export function terbangKeLokasi(map: L.Map, lokasi: HasilLokasi, marker: L.Marker): void {
  const tujuan = L.latLng(lokasi.lat, lokasi.lng)
  if (map.getCenter().distanceTo(tujuan) < 50 && map.getZoom() >= 16) {
    marker.openPopup()
    return
  }
  let dibuka = false
  const buka = () => {
    if (dibuka) return
    dibuka = true
    if (map.hasLayer(marker)) marker.openPopup()
  }
  map.once('moveend', buka)
  setTimeout(buka, 1500)
  map.flyTo(tujuan, 17, { duration: 0.8 })
}

type PropsKotak = {
  onPilih: (lokasi: HasilLokasi) => void
  pin: HasilLokasi | null
  onHapusPin: () => void
}

/**
 * Kotak cari lokasi mandiri untuk halaman /simulasi: alamat dan koordinat.
 * Di /peta pencarian yang sama menyatu ke SearchBox sebagai grup Lokasi.
 */
export function KotakCariLokasi({ onPilih, pin, onHapusPin }: PropsKotak) {
  const [query, setQuery] = useState('')
  const [fokus, setFokus] = useState(false)
  const [kursor, setKursor] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const alamat = useCariAlamat(query)
  const tafsir = parseKoordinat(query)
  const hasil: HasilLokasi[] = [
    ...(tafsir?.jenis === 'koordinat' ? [hasilDariKoordinat(tafsir)] : []),
    ...alamat.hasil,
  ]
  const terbuka = fokus && (query.trim() !== '' || pin !== null)
  const disorot = hasil.length ? Math.min(kursor, hasil.length - 1) : 0

  function pilih(lokasi: HasilLokasi) {
    onPilih(lokasi)
    setQuery('')
    setKursor(0)
    inputRef.current?.blur()
  }

  function tekan(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setKursor((k) => (hasil.length ? (k + 1) % hasil.length : 0))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setKursor((k) => (hasil.length ? (k - 1 + hasil.length) % hasil.length : 0))
    } else if (e.key === 'Enter' && hasil[disorot]) {
      pilih(hasil[disorot])
    } else if (e.key === 'Escape') {
      if (query) setQuery('')
      else e.currentTarget.blur()
    }
  }

  return (
    <div className="cari-lokasi" role="search">
      <div className="cari-lokasi-bar">
        <svg viewBox="0 0 24 24" aria-hidden="true" width="18" height="18">
          <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M20 20l-4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
        <input
          ref={inputRef}
          aria-label="Cari alamat atau koordinat"
          aria-expanded={terbuka && hasil.length > 0}
          placeholder="Cari alamat atau koordinat"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setKursor(0)
          }}
          onFocus={() => setFokus(true)}
          onBlur={() => setFokus(false)}
          onKeyDown={tekan}
        />
        {query && (
          <button
            type="button"
            className="cari-lokasi-bersih"
            aria-label="Hapus pencarian"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setQuery('')}
          >
            ×
          </button>
        )}
      </div>
      {terbuka && (
        <ul className="cari-lokasi-hasil" role="listbox" aria-label="Hasil pencarian lokasi">
          {pin && (
            <li className="cari-lokasi-pin-baris">
              <span>
                Pin: <strong>{pin.label}</strong>
              </span>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onHapusPin()
                  inputRef.current?.blur()
                }}
              >
                Hapus pin
              </button>
            </li>
          )}
          {hasil.map((h, i) => (
            <li key={h.kunci} role="option" aria-selected={i === disorot}>
              <button
                type="button"
                className={i === disorot ? 'is-active' : ''}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setKursor(i)}
                onClick={() => pilih(h)}
              >
                <span className="cari-lokasi-nama">{h.label}</span>
                <small>{h.sub}</small>
              </button>
            </li>
          ))}
          {tafsir?.jenis === 'galat' && <li className="cari-lokasi-catatan">{tafsir.pesan}</li>}
          {alamat.status === 'memuat' && <li className="cari-lokasi-catatan">Mencari alamat…</li>}
          {alamat.status === 'galat' && alamat.pesan && <li className="cari-lokasi-catatan">{alamat.pesan}</li>}
          {alamat.status === 'selesai' && alamat.hasil.length === 0 && tafsir?.jenis !== 'koordinat' && (
            <li className="cari-lokasi-catatan">Alamat tidak ditemukan di data OpenStreetMap.</li>
          )}
          <li className="cari-lokasi-sumber">Alamat: {SUMBER_ALAMAT}</li>
        </ul>
      )}
    </div>
  )
}
