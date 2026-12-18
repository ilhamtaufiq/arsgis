import { CAKUPAN_BINS, CAKUPAN_TANPA_TARGET } from './cakupanApi'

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
