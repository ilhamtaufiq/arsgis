import type { FeatureCollection } from 'geojson'

/**
 * Layer air tanah ARTESIS (Sistem Informasi Hidrogeologi Terpadu, Badan
 * Geologi Kementerian ESDM): Cekungan Air Tanah dan Zona Konservasi Air
 * Tanah untuk area Kabupaten Cianjur dan sekitarnya.
 *
 * GeoJSON-nya hasil konversi SHP unduhan ARTESIS oleh
 * scripts/konversi-artesis.py, disajikan statis dan hanya dimuat saat
 * layer dinyalakan. Atribut dibawa apa adanya dari data sumber:
 * CAT punya NAMOBJ/LOKASI/AREA/Q1/Q2, konservasi punya
 * ZONA/ZONA2/NAMA_CAT/QOPT.
 *
 * Catatan data: zona konservasi sebagian besar wilayah Cianjur kosong
 * data — poligon yang ada terutama cekungan Jakarta/Bogor dan Bandung
 * yang bersinggungan dengan kotak unduhan, untuk CAT Cianjur hanya satu
 * fitur. Itu keadaan datanya, bukan kesalahan layer.
 */

export const ATRIBUSI_ARTESIS =
  'Data air tanah dari ARTESIS, Badan Geologi, Kementerian ESDM.'

export const CATATAN_KONSERVASI =
  'Zona konservasi: sebagian besar Cianjur kosong data pada tema ini; poligon yang tampil terutama cekungan tetangga.'

export type JenisLapisanArtesis = 'cat' | 'konservasi'

export const URL_ARTESIS: Record<JenisLapisanArtesis, string> = {
  cat: '/data/artesis-cat.geojson',
  konservasi: '/data/artesis-konservasi.geojson',
}

/** Kelas ZONA persis dari data ARTESIS, urut dari imbuhan ke rusak. */
export const KELAS_ZONA_KONSERVASI: { zona: string; warna: string }[] = [
  { zona: 'Imbuhan', warna: '#2563eb' },
  { zona: 'Aman I', warna: '#15803d' },
  { zona: 'Aman II', warna: '#65a30d' },
  { zona: 'Aman III', warna: '#a3b18a' },
  { zona: 'Rawan', warna: '#eab308' },
  { zona: 'Kritis', warna: '#f97316' },
  { zona: 'Rusak', warna: '#dc2626' },
]

export function warnaZonaKonservasi(zona: unknown): string {
  return KELAS_ZONA_KONSERVASI.find((k) => k.zona === zona)?.warna ?? '#6b7280'
}

/** Warna garis/isian poligon Cekungan Air Tanah. */
export const WARNA_CAT = '#0f766e'

export type PropertiCat = {
  NAMOBJ?: string | null
  LOKASI?: string | null
  AREA?: string | number | null
  Q1?: string | number | null
  Q2?: string | number | null
}

export type PropertiKonservasi = {
  ZONA?: string | null
  ZONA2?: string | null
  NAMA_CAT?: string | null
  QOPT?: string | number | null
}

function esc(teks: string): string {
  return teks.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
}

function angkaIndonesia(nilai: unknown): string | null {
  const angka = typeof nilai === 'number' ? nilai : Number(String(nilai ?? '').replace(',', '.'))
  if (!Number.isFinite(angka)) return null
  return angka.toLocaleString('id-ID', { maximumFractionDigits: 1 })
}

/** Isi popup poligon CAT: nama, lokasi, luas (AREA km²), atribut Q1/Q2 apa adanya. */
export function popupCat(props: PropertiCat): string {
  const nama = props.NAMOBJ ? esc(String(props.NAMOBJ)) : 'Tanpa nama'
  const baris = [`<strong>Cekungan Air Tanah ${nama}</strong>`]
  if (props.LOKASI) baris.push(`<small>${esc(String(props.LOKASI))}</small>`)
  const luas = angkaIndonesia(props.AREA)
  if (luas) baris.push(`<small>Luas ±${luas} km²</small>`)
  const q1 = angkaIndonesia(props.Q1)
  const q2 = angkaIndonesia(props.Q2)
  if (q1 || q2) {
    baris.push(
      `<small>Potensi air tanah: bebas ${q1 ?? '–'} juta m³/tahun, tertekan ${q2 ?? '–'} juta m³/tahun</small>`,
    )
  }
  baris.push(`<small>${ATRIBUSI_ARTESIS}</small>`)
  return baris.join('<br/>')
}

/** Isi popup poligon zona konservasi: kelas zona dan CAT-nya. */
export function popupKonservasi(props: PropertiKonservasi): string {
  const zona = props.ZONA ? esc(String(props.ZONA)) : 'Tanpa kelas'
  const baris = [`<strong>Zona konservasi: ${zona}</strong>`]
  if (props.NAMA_CAT) baris.push(`<small>Cekungan Air Tanah ${esc(String(props.NAMA_CAT))}</small>`)
  const qopt = angkaIndonesia(props.QOPT)
  if (qopt) baris.push(`<small>QOPT ${qopt} (atribut ARTESIS)</small>`)
  baris.push(`<small>${ATRIBUSI_ARTESIS}</small>`)
  return baris.join('<br/>')
}

export async function fetchArtesis(
  jenis: JenisLapisanArtesis,
  signal?: AbortSignal,
): Promise<FeatureCollection> {
  const res = await fetch(URL_ARTESIS[jenis], { signal, headers: { Accept: 'application/geo+json' } })
  if (!res.ok) throw new Error(`Layer ARTESIS gagal dimuat (${res.status})`)
  return (await res.json()) as FeatureCollection
}
