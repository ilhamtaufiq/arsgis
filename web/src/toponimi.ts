/**
 * Toponimi kampung RBI 25K Kabupaten Cianjur.
 *
 * Dataset statis hasil scripts/konversi-toponimi-rbi.py dari arsip RBI
 * cadangan Lapak GIS: 3.004 nama permukiman/kampung di 343 dari 360
 * desa, dikaitkan ke desa dengan point-in-polygon batas desa RBI.
 * Dipakai untuk pilihan dusun form pelanggan, label kampung di peta,
 * dan pencarian kampung. Nama RBI adalah daftar bantu; ejaan bisa
 * berbeda dari nama dusun administratif resmi desa.
 */

export const ATRIBUSI_TOPONIMI =
  'Nama kampung dari toponimi RBI 25K Badan Informasi Geospasial (BIG), cadangan unduhan Lapak GIS, edisi data 2022. Nama bisa berbeda dari nama dusun resmi desa.'

export const URL_TOPONIMI = '/data/toponimi-kampung.json'

/** Zoom minimum label kampung tampil di peta. */
export const ZOOM_LABEL_KAMPUNG = 14

export type KampungToponimi = {
  nama: string
  lon: number
  lat: number
  desa: string
  kecamatan: string
}

export type DesaToponimi = {
  kodeBPS: string | null
  nama: string
  kecamatan: string
  kampung: KampungToponimi[]
}

type DatasetMentah = {
  sumber: string
  edisiData: string
  desa: {
    kodeBPS: string | null
    nama: string
    kecamatan: string
    kampung: [string, number, number][]
  }[]
}

export function parseToponimi(data: DatasetMentah): DesaToponimi[] {
  return (data.desa ?? []).map((d) => ({
    kodeBPS: d.kodeBPS ?? null,
    nama: d.nama,
    kecamatan: d.kecamatan,
    kampung: (d.kampung ?? []).map(([nama, lon, lat]) => ({
      nama,
      lon,
      lat,
      desa: d.nama,
      kecamatan: d.kecamatan,
    })),
  }))
}

let cache: Promise<DesaToponimi[]> | null = null

/** Muat dataset toponimi sekali; kegagalan tidak di-cache agar bisa dicoba lagi. */
export function muatToponimi(): Promise<DesaToponimi[]> {
  if (!cache) {
    cache = fetch(URL_TOPONIMI)
      .then((r) => {
        if (!r.ok) throw new Error(`toponimi kampung gagal dimuat (${r.status})`)
        return r.json() as Promise<DatasetMentah>
      })
      .then(parseToponimi)
      .catch((e) => {
        cache = null
        throw e
      })
  }
  return cache
}

const normal = (teks: string) =>
  teks
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/**
 * Kampung di satu desa, dicocokkan dari nama desa + kecamatan data
 * aplikasi terhadap dataset RBI. Nama desa yang sama di kecamatan
 * berbeda tidak tertukar; bila kecamatan tidak cocok persis, jatuh ke
 * nama desa yang unik. Desa tanpa kampung mengembalikan daftar kosong.
 */
export function kampungDiDesa(
  dataset: DesaToponimi[],
  namaDesa: string,
  kecamatan: string,
): KampungToponimi[] {
  const desa = normal(namaDesa)
  const kec = normal(kecamatan)
  const persis = dataset.find((d) => normal(d.nama) === desa && normal(d.kecamatan) === kec)
  if (persis) return persis.kampung
  const senama = dataset.filter((d) => normal(d.nama) === desa)
  return senama.length === 1 ? senama[0].kampung : []
}

/** Cari kampung berdasarkan potongan nama; hasil persis/awalan didahulukan. */
export function cariKampung(
  dataset: DesaToponimi[],
  query: string,
  batas = 8,
): KampungToponimi[] {
  const term = normal(query)
  if (term.length < 2) return []
  const cocok: { kampung: KampungToponimi; skor: number }[] = []
  for (const desa of dataset) {
    for (const kampung of desa.kampung) {
      const nama = normal(kampung.nama)
      if (!nama.includes(term)) continue
      const skor = nama === term ? 0 : nama.startsWith(term) ? 1 : 2
      cocok.push({ kampung, skor })
    }
  }
  cocok.sort(
    (a, b) =>
      a.skor - b.skor ||
      a.kampung.nama.localeCompare(b.kampung.nama) ||
      a.kampung.desa.localeCompare(b.kampung.desa),
  )
  return cocok.slice(0, batas).map((c) => c.kampung)
}

/** Kampung di dalam bbox peta untuk label; kosong di bawah zoom label. */
export function kampungDiBbox(
  dataset: DesaToponimi[],
  bbox: { west: number; south: number; east: number; north: number },
  zoom: number,
  batas = 120,
): KampungToponimi[] {
  if (zoom < ZOOM_LABEL_KAMPUNG) return []
  const hasil: KampungToponimi[] = []
  for (const desa of dataset) {
    for (const kampung of desa.kampung) {
      if (
        kampung.lon >= bbox.west &&
        kampung.lon <= bbox.east &&
        kampung.lat >= bbox.south &&
        kampung.lat <= bbox.north
      ) {
        hasil.push(kampung)
        if (hasil.length >= batas) return hasil
      }
    }
  }
  return hasil
}
