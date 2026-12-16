import type { FeatureCollection, Geometry } from 'geojson'

/** Properti satu desa dari `GET /api/v1/desa/geojson`. Nama pengurus Pokmas tidak pernah ikut. */
export type DesaProps = {
  id: number
  nama: string
  kecamatan: string
  kode_bps: string | null
  punya_batas: boolean
  target_kk: number
  jp_kk: number
  bjp_kk: number
  sr: number
  jiwa: number
  unit_count: number
  /** (JP + BJP) / target × 100. Null bila target 0. */
  cakupan_persen: number | null
  punya_pokmas: boolean
  pokmas_konflik: boolean
}

export type DesaGeo = FeatureCollection<Geometry, DesaProps>

export async function fetchDesaGeo(): Promise<DesaGeo> {
  const res = await fetch('/api/v1/desa/geojson')
  if (!res.ok) throw new Error(`Data cakupan desa gagal dimuat (${res.status})`)
  return (await res.json()) as DesaGeo
}

/** Skala warna tangerine untuk cakupan SPM. Desa tanpa target abu-abu. */
// Tiap kelas dibedakan bukan hanya warna: ketebalan/pola garis batas poligon dan
// pola arsir swatch legenda ikut berubah, supaya tetap terbaca tanpa membedakan warna.
export const CAKUPAN_BINS = [
  { max: 25, color: '#FDE3D8', label: '< 25%', weight: 0.8, dashArray: '2 4', pola: 'titik' },
  { max: 50, color: '#F7B99C', label: '25 – 50%', weight: 1.2, dashArray: '6 4', pola: 'garis-putus' },
  { max: 75, color: '#EE8A63', label: '50 – 75%', weight: 1.8, dashArray: '10 3', pola: 'garis-panjang' },
  { max: Infinity, color: '#C2461F', label: '≥ 75%', weight: 2.6, dashArray: undefined, pola: 'penuh' },
] as const

export const CAKUPAN_TANPA_TARGET = { color: '#E5E7EB', label: 'Tanpa target', weight: 0.8, dashArray: '1 6', pola: 'titik-renggang' }

export function cakupanBin(persen: number | null) {
  return persen === null ? CAKUPAN_TANPA_TARGET : CAKUPAN_BINS.find((b) => persen < b.max)!
}

export function cakupanColor(persen: number | null): string {
  return cakupanBin(persen).color
}

/** Gaya poligon desa choropleth cakupan SPM; dipakai sama di /peta dan lapisan referensi /simulasi. */
export function gayaPoligonDesa(cakupanPersen: number | null) {
  const bin = cakupanBin(cakupanPersen)
  return {
    color: '#7c2d12',
    weight: bin.weight,
    dashArray: bin.dashArray as string | undefined,
    opacity: 0.75,
    fillColor: cakupanColor(cakupanPersen),
    fillOpacity: 0.6,
  }
}
