import { useState, type KeyboardEvent } from 'react'
import { Search as SearchIcon, X } from 'lucide-react'
import { useMapStore } from './store'
import { FEATURE_META, ikonHtml } from './featureIcons'
import { SUMBER_ALAMAT, hasilDariKoordinat, parseKoordinat, urutkanHasilAlamat, type HasilLokasi } from './cariLokasi'
import { useCariAlamat } from './CariLokasi'
import type { DesaProps } from './cakupanApi'
import type { Network, PipeFeature } from './types'
import { ATRIBUSI_TOPONIMI, adaKampungPersis, cariKampung, keteranganKampung, type DesaToponimi, type KampungToponimi } from './toponimi'

type Props = {
  features: PipeFeature[]
  units: Network[]
  desa: DesaProps[]
  /** Toponimi kampung RBI untuk pencarian kampung/dusun. */
  toponimi?: DesaToponimi[]
}

type Hasil =
  | { grup: 'Lokasi'; kunci: string; label: string; sub: string; lokasi: HasilLokasi }
  | { grup: 'Unit SPAM'; kunci: string; label: string; sub: string; unit: Network }
  | { grup: 'Desa'; kunci: string; label: string; sub: string; desa: DesaProps }
  | { grup: 'Fitur'; kunci: string; label: string; sub: string; fitur: PipeFeature }
  | { grup: 'Kampung'; kunci: string; label: string; sub: string; kampung: KampungToponimi }

/**
 * Pencarian federasi di peta: lokasi (alamat OpenStreetMap dan koordinat),
 * unit SPAM, desa, dan fitur di area tampil, hasil berkelompok.
 * Pelanggan belum ikut karena belum ada endpoint pencarian pelanggan untuk peta.
 */
export function SearchBox({ features, units, desa, toponimi }: Props) {
  const [query, setQuery] = useState('')
  const [focused, setFocused] = useState(false)
  const [cursor, setCursor] = useState(0)
  const select = useMapStore((s) => s.select)
  const setFocus = useMapStore((s) => s.setFocus)
  const setNetwork = useMapStore((s) => s.setNetwork)
  const selectDesa = useMapStore((s) => s.selectDesa)
  const setDesaFokus = useMapStore((s) => s.setDesaFokus)
  const lokasiPin = useMapStore((s) => s.lokasiPin)
  const setLokasiPin = useMapStore((s) => s.setLokasiPin)
  const bbox = useMapStore((s) => s.bbox)
  // Bias hasil alamat ke tengah area peta yang sedang tampil.
  const bias = bbox ? { lat: (bbox.south + bbox.north) / 2, lng: (bbox.west + bbox.east) / 2 } : null
  const alamat = useCariAlamat(query, bias)
  const tafsir = parseKoordinat(query)

  const term = query.trim().toLowerCase()
  const cocok = (teks: string) => teks.toLowerCase().includes(term)
  const hasilLokasi: Hasil[] = term
    ? urutkanHasilAlamat([
        ...(tafsir?.jenis === 'koordinat' ? [hasilDariKoordinat(tafsir)] : []),
        ...alamat.hasil,
      ])
        .slice(0, 5)
        .map((lokasi): Hasil => ({ grup: 'Lokasi', kunci: lokasi.kunci, label: lokasi.label, sub: lokasi.sub, lokasi }))
    : []
  const hasilKampung: Hasil[] = term
    ? cariKampung(toponimi ?? [], term).map(
        (k): Hasil => ({
          grup: 'Kampung',
          kunci: `kampung-${k.nama}-${k.desa}-${k.kecamatan}-${k.lon}-${k.lat}`,
          label: k.nama,
          sub: keteranganKampung(k),
          kampung: k,
        }),
      )
    : []
  // Kampung Cianjur yang namanya persis/berawalan kueri didahulukan dari
  // lokasi luar kabupaten; kueri alamat umum tetap lokasi lebih dulu.
  const kampungDulu = adaKampungPersis(hasilKampung.map((h) => (h.grup === 'Kampung' ? h.kampung : null)).filter((k): k is KampungToponimi => k !== null), term)
  const hasil: Hasil[] = term
    ? [
        ...(kampungDulu ? hasilKampung : hasilLokasi),
        ...units
          .filter((u) => cocok(u.nama))
          .slice(0, 5)
          .map((u): Hasil => ({ grup: 'Unit SPAM', kunci: `unit-${u.id}`, label: u.nama, sub: 'Unit SPAM', unit: u })),
        ...desa
          .filter((d) => cocok(d.nama) || cocok(d.kecamatan))
          .slice(0, 5)
          .map(
            (d): Hasil => ({
              grup: 'Desa',
              kunci: `desa-${d.id}`,
              label: d.nama,
              sub: `Desa · Kec. ${d.kecamatan}`,
              desa: d,
            }),
          ),
        ...(kampungDulu ? hasilLokasi : hasilKampung),
        ...features
          .filter((f) => cocok(f.properties.nama ?? ''))
          .slice(0, 8)
          .map(
            (f): Hasil => ({
              grup: 'Fitur',
              kunci: `fitur-${f.id}`,
              label: f.properties.nama ?? '',
              sub: FEATURE_META[f.properties.feature_type]?.label ?? f.properties.feature_type,
              fitur: f,
            }),
          ),
      ]
    : []
  const open = focused || term !== ''
  const showResults = term !== '' || (focused && lokasiPin !== null)
  const highlighted = hasil.length ? Math.min(cursor, hasil.length - 1) : 0

  function pick(h: Hasil) {
    if (h.grup === 'Lokasi') {
      setLokasiPin(h.lokasi)
    } else if (h.grup === 'Unit SPAM') {
      setNetwork(h.unit.id)
    } else if (h.grup === 'Kampung') {
      setLokasiPin({
        kunci: h.kunci,
        label: h.kampung.nama,
        sub: `Kampung · ${keteranganKampung(h.kampung)}`,
        lat: h.kampung.lat,
        lng: h.kampung.lon,
        sumber: 'kampung',
      })
    } else if (h.grup === 'Desa') {
      setDesaFokus(h.desa.id)
      selectDesa(h.desa)
    } else {
      setFocus(h.fitur)
      select(h.fitur)
    }
    setQuery('')
    setCursor(0)
  }

  function handleKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setCursor((c) => (hasil.length ? (c + 1) % hasil.length : 0))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setCursor((c) => (hasil.length ? (c - 1 + hasil.length) % hasil.length : 0))
    } else if (e.key === 'Enter' && hasil[highlighted]) {
      pick(hasil[highlighted])
    } else if (e.key === 'Escape') {
      if (query) setQuery('')
      else e.currentTarget.blur()
    }
  }

  let grupTerakhir = ''
  return (
    <div className={`island${open ? ' is-open' : ''}${showResults ? ' has-results' : ''}`} role="search">
      <div className="island-bar" onClick={(e) => e.currentTarget.querySelector('input')?.focus()}>
        <SearchIcon className="island-icon" size={18} aria-hidden="true" />
        <input
          aria-label="Cari unit, desa, kampung, fitur, alamat, atau koordinat"
          aria-expanded={showResults && hasil.length > 0}
          placeholder="Cari unit, desa, kampung, fitur…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setCursor(0)
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={handleKey}
        />
        {query ? (
          <button type="button" className="island-clear" aria-label="Hapus pencarian" onMouseDown={(e) => e.preventDefault()} onClick={() => setQuery('')}>
            <X size={16} aria-hidden="true" />
          </button>
        ) : (
          !focused && (
            <span className="island-count" title="Fitur jaringan yang tampil di area peta saat ini">
              {features.length} fitur terlihat
            </span>
          )
        )}
      </div>

      {showResults && (
        <ul className="island-results" role="listbox">
          {lokasiPin && (
            <li className="cari-lokasi-pin-baris">
              <span>
                Pin: <strong>{lokasiPin.label}</strong>
              </span>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setLokasiPin(null)}
              >
                Hapus pin
              </button>
            </li>
          )}
          {hasil.map((h, i) => {
            const kepala = h.grup !== grupTerakhir ? h.grup : null
            grupTerakhir = h.grup
            return (
              <li key={h.kunci} role="option" aria-selected={i === highlighted}>
                {kepala && <div className="island-grup">{kepala}</div>}
                <button
                  type="button"
                  className={i === highlighted ? 'is-active' : ''}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setCursor(i)}
                  onClick={() => pick(h)}
                >
                  {h.grup === 'Fitur' && (
                    <span
                      className="island-icon"
                      aria-hidden="true"
                      dangerouslySetInnerHTML={{ __html: ikonHtml(h.fitur.properties.feature_type, h.fitur.properties.terlayani, 22) }}
                    />
                  )}
                  <span className="island-teks">
                    <span className="island-name">{h.label}</span>
                    <small>{h.sub}</small>
                  </span>
                </button>
              </li>
            )
          })}
          {tafsir?.jenis === 'galat' && <li className="cari-lokasi-catatan">{tafsir.pesan}</li>}
          {alamat.status === 'memuat' && <li className="cari-lokasi-catatan">Mencari alamat…</li>}
          {alamat.status === 'galat' && alamat.pesan && <li className="cari-lokasi-catatan">{alamat.pesan}</li>}
          {term !== '' && hasil.length === 0 && alamat.status !== 'memuat' && tafsir?.jenis !== 'galat' && (
            <li className="island-empty">
              Tidak ada yang cocok. Fitur hanya dicari di area peta saat ini; alamat bergantung data OpenStreetMap.
            </li>
          )}
          {term !== '' && (
            <li className="cari-lokasi-sumber">
              Alamat: Photon/Nominatim · {SUMBER_ALAMAT} Kampung: {ATRIBUSI_TOPONIMI}
            </li>
          )}
        </ul>
      )}
    </div>
  )
}
