import { useState, type KeyboardEvent } from 'react'
import { useMapStore } from './store'
import { FEATURE_META, ikonHtml } from './featureIcons'
import type { DesaProps } from './cakupanApi'
import type { Network, PipeFeature } from './types'

type Props = {
  features: PipeFeature[]
  units: Network[]
  desa: DesaProps[]
}

type Hasil =
  | { grup: 'Unit SPAM'; kunci: string; label: string; sub: string; unit: Network }
  | { grup: 'Desa'; kunci: string; label: string; sub: string; desa: DesaProps }
  | { grup: 'Fitur'; kunci: string; label: string; sub: string; fitur: PipeFeature }

/**
 * Pencarian federasi di peta: unit SPAM, desa, dan fitur di area tampil, hasil berkelompok.
 * Pelanggan belum ikut karena belum ada endpoint pencarian pelanggan untuk peta.
 */
export function SearchBox({ features, units, desa }: Props) {
  const [query, setQuery] = useState('')
  const [focused, setFocused] = useState(false)
  const [cursor, setCursor] = useState(0)
  const select = useMapStore((s) => s.select)
  const setFocus = useMapStore((s) => s.setFocus)
  const setNetwork = useMapStore((s) => s.setNetwork)
  const selectDesa = useMapStore((s) => s.selectDesa)
  const setDesaFokus = useMapStore((s) => s.setDesaFokus)

  const term = query.trim().toLowerCase()
  const cocok = (teks: string) => teks.toLowerCase().includes(term)
  const hasil: Hasil[] = term
    ? [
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
  const showResults = term !== ''
  const highlighted = hasil.length ? Math.min(cursor, hasil.length - 1) : 0

  function pick(h: Hasil) {
    if (h.grup === 'Unit SPAM') {
      setNetwork(h.unit.id)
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
        <svg className="island-icon" viewBox="0 0 24 24" aria-hidden="true" width="18" height="18">
          <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M20 20l-4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
        <input
          aria-label="Cari unit, desa, atau fitur"
          aria-expanded={showResults && hasil.length > 0}
          placeholder="Cari unit, desa, atau fitur"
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
            ×
          </button>
        ) : (
          !focused && (
            <span className="island-count" title="Fitur yang tampil di area peta saat ini">
              {features.length} fitur di area ini
            </span>
          )
        )}
      </div>

      {showResults && (
        <ul className="island-results" role="listbox">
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
                  <span className="island-name">{h.label}</span>
                  <small>{h.sub}</small>
                </button>
              </li>
            )
          })}
          {hasil.length === 0 && (
            <li className="island-empty">Tidak ada unit, desa, atau fitur yang cocok. Fitur hanya dicari di area peta saat ini.</li>
          )}
        </ul>
      )}
    </div>
  )
}
