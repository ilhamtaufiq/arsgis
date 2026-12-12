import './feature-legend.css'
import { FEATURE_META, ikonHtml } from './featureIcons'
import type { FeatureType } from './types'
import { useMapStore } from './store'

// Urutan tampil: jaringan dulu (pipa, valve, reservoir), lalu titik pelayanan, lalu aset baru.
const URUTAN: FeatureType[] = [
  'pipa',
  'tapping',
  'valve',
  'reservoir',
  'bronkaptering',
  'sr',
  'intake',
  'mata_air',
  'pompa',
  'bak_penahan_tekanan',
  'menara_air',
  'hidran_umum',
  'meter_induk',
]

/**
 * Filter sekaligus legenda jenis fitur: kotak centang mengendalikan jenis yang diminta dan
 * ditampilkan, angka adalah jumlah fitur jenis itu di area tampil (unit terpilih bila ada).
 * Tertutup secara default supaya tidak menutupi peta; ikon sama dengan penanda di peta.
 */
export function FeatureLegend({ hitung, srBoleh }: { hitung: Map<FeatureType, number>; srBoleh: boolean }) {
  const jenisAktif = useMapStore((s) => s.jenisAktif)
  const toggleJenis = useMapStore((s) => s.toggleJenis)
  const tampil = URUTAN.filter((t) => srBoleh || t !== 'sr')
  const aktif = tampil.filter((t) => jenisAktif.includes(t)).length
  return (
    <details className="feature-legend">
      <summary>Jenis fitur ({aktif}/{tampil.length})</summary>
      <ul>
        {tampil.map((t) => (
          <li key={t}>
            <label className="feature-legend-filter">
              <input
                type="checkbox"
                checked={jenisAktif.includes(t)}
                onChange={() => toggleJenis(t)}
                aria-label={`Tampilkan ${FEATURE_META[t].label}`}
              />
            {t === 'pipa' ? (
              <span className="feature-legend-garis" style={{ background: FEATURE_META.pipa.color }} aria-hidden="true" />
            ) : (
              <span
                className="feature-legend-ikon"
                aria-hidden="true"
                dangerouslySetInnerHTML={{ __html: ikonHtml(t, null, 20) }}
              />
            )}
              {FEATURE_META[t].label}
              <span className="feature-legend-jumlah">{hitung.get(t) ?? 0}</span>
            </label>
          </li>
        ))}
      </ul>
    </details>
  )
}
