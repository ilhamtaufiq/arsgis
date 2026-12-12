import { CAKUPAN_BINS, CAKUPAN_TANPA_TARGET } from './cakupanApi'
import { ASET_BARU, ASET_COLOR, ASET_LABEL } from './asetStyle'

/** Legenda titik aset baru. Belum dipasang di App karena belum ada kontrol layer untuk jenis ini. */
export function AsetLegend() {
  return (
    <div className="legend" aria-label="Legenda aset">
      <strong>Aset</strong>
      <ul>
        {ASET_BARU.map((k) => (
          <li key={k}>
            <span className="swatch" style={{ background: ASET_COLOR[k], borderRadius: '50%' }} />
            {ASET_LABEL[k]}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Legenda warna cakupan SPM per desa. */
export function Legend() {
  return (
    <div className="legend" aria-label="Legenda cakupan SPM">
      <strong>
        Cakupan <abbr title="Standar Pelayanan Minimal">SPM</abbr> per desa
      </strong>
      <ul>
        {CAKUPAN_BINS.map((b) => (
          <li key={b.label}>
            <span className={`swatch pola-${b.pola}`} style={{ backgroundColor: b.color }} aria-hidden="true" />
            {b.label}
          </li>
        ))}
        <li>
          <span className={`swatch pola-${CAKUPAN_TANPA_TARGET.pola}`} style={{ backgroundColor: CAKUPAN_TANPA_TARGET.color }} aria-hidden="true" />
          {CAKUPAN_TANPA_TARGET.label}
        </li>
      </ul>
    </div>
  )
}
