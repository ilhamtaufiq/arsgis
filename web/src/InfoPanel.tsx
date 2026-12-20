import type { DesaProps } from './cakupanApi'
import { FEATURE_META, ikonHtml } from './featureIcons'
import { AsetAksi } from './AsetEditor'
import type { PipeFeature } from './types'
import { formatPersen } from './format'
import { OmAsetPanel } from './om/OmAsetPanel'
import { SrPelangganPanel } from './pelanggan/SrPelangganPanel'

type Props = { feature: PipeFeature | null; onClose: () => void; bolehEdit?: boolean; pelangganSorotId?: number | null }

export function InfoPanel({ feature, onClose, bolehEdit = false, pelangganSorotId = null }: Props) {
  if (!feature) {
    return <aside className="info empty">Klik pipa atau titik di peta untuk melihat detailnya.</aside>
  }
  const p = feature.properties
  const rows: [string, string | number | null][] = [
    ['Nama', p.nama],
    ['Diameter (mm)', p.diameter_mm],
    ['Material', p.material],
    ['Tahun pasang', p.tahun_pasang],
    ['Kondisi', p.kondisi],
    ['Status', p.status],
  ]
  // Atribut kapasitas/debit dan atribut khusus pompa/sumur bor hanya untuk
  // jenis yang relevan, supaya panel tidak menampilkan baris kosong lain.
  if (['reservoir', 'bak_penahan_tekanan', 'menara_air'].includes(p.feature_type)) {
    rows.push(['Kapasitas (m³)', p.kapasitas_m3 ?? null])
  }
  if (['bronkaptering', 'intake', 'pompa', 'meter_induk', 'sumur_bor'].includes(p.feature_type)) {
    rows.push(['Debit (L/detik)', p.debit_lps ?? null])
  }
  if (p.feature_type === 'pompa') {
    rows.push(['Head pompa (m)', p.head_m ?? null], ['Daya pompa (kW)', p.daya_kw ?? null])
  }
  if (p.feature_type === 'sumur_bor') {
    rows.push(['Kedalaman sumur (m)', p.kedalaman_m ?? null], ['Jenis pompa', p.jenis_pompa ?? null])
  }
  return (
    <aside className="info">
      <div className="info-head">
        <span className="info-icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ikonHtml(p.feature_type, p.terlayani, 26) }} />
        <strong>{FEATURE_META[p.feature_type]?.label ?? p.feature_type}</strong>
        <button type="button" onClick={onClose} aria-label="Tutup">×</button>
      </div>
      <dl>
        {rows.filter(([, v]) => v !== null && v !== '').map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {rows.some(([, v]) => v === null || v === '') && (
        <p className="info-kosong">
          Belum terisi: {rows.filter(([, v]) => v === null || v === '').map(([k]) => k).join(', ')}.
          {bolehEdit ? ' Lengkapi lewat tombol Ubah atribut di bawah.' : ''}
        </p>
      )}
      {p.pekerjaan_nama && <p className="info-pekerjaan">Paket pekerjaan: {p.pekerjaan_nama}</p>}
      {p.feature_type === 'sr' && bolehEdit && (
        <SrPelangganPanel
          key={`sr-pelanggan-${feature.id}`}
          srId={feature.id}
          networkId={p.network_id}
          bolehKelola={bolehEdit}
          pelangganSorotId={pelangganSorotId}
        />
      )}
      {bolehEdit && <AsetAksi key={feature.id} feature={feature} />}
      {p.feature_type !== 'sr' && <OmAsetPanel key={`om-${feature.id}`} featureId={feature.id} networkId={p.network_id} kondisi={p.kondisi} />}
    </aside>
  )
}

const nf = (n: number) => n.toLocaleString('id-ID')

/** Kartu capaian SPM satu desa. Data dari endpoint publik, tanpa nama pengurus. */
export function DesaInfo({ desa, onClose }: { desa: DesaProps; onClose: () => void }) {
  const pokmas = desa.pokmas_konflik
    ? 'Ada perbedaan antar unit'
    : desa.punya_pokmas
      ? 'Terisi'
      : 'Belum terisi'
  const rows: [string, string][] = [
    ['Kecamatan', desa.kecamatan],
    ['Target', `${nf(desa.target_kk)} KK`],
    ['JP (perpipaan)', `${nf(desa.jp_kk)} KK`],
    ['BJP', `${nf(desa.bjp_kk)} KK`],
    ['Sambungan rumah', nf(desa.sr)],
    ['Jiwa terlayani', nf(desa.jiwa)],
    ['Unit SPAM', nf(desa.unit_count)],
    ['Profil Pokmas', pokmas],
    ['Batas desa', desa.punya_batas ? 'Ada' : 'Belum ada'],
  ]
  return (
    <aside className="info">
      <div className="info-head">
        <div className="info-title">
          <strong>{desa.nama}</strong>
          <span className="info-sub">
            {desa.cakupan_persen === null ? 'tanpa target' : `cakupan SPM ${formatPersen(desa.cakupan_persen)}`}
          </span>
        </div>
        <button type="button" onClick={onClose} aria-label="Tutup">×</button>
      </div>
      <dl>
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <a href={`/desa/${desa.id}`} className="info-link">Buka detail desa →</a>
    </aside>
  )
}
