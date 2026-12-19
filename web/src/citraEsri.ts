import type { Bbox } from './types'

/**
 * Metadata citra Esri World Imagery di satu titik: tanggal akuisisi,
 * sumber, dan resolusi, dari operasi identify layanan publik World
 * Imagery (lapisan sitasi/metadata yang sama dengan popup ArcGIS).
 *
 * Citra basemap adalah mozaik banyak sumber dan tanggal; nilai di sini
 * berlaku untuk titik yang ditanyakan (titik tengah peta), bukan seluruh
 * tampilan. Nilai 99999 pada data Esri berarti metadata tidak tersedia.
 * Bila layanan gagal atau tidak ada metadata, hasilnya null dan UI
 * menyatakan tanggal tidak tersedia — tidak ada tanggal karangan.
 */

export type InfoCitraEsri = {
  /** Tanggal akuisisi (UTC), null bila metadata tidak memuatnya. */
  tanggal: Date | null
  sumber: string | null
  resolusiM: number | null
}

const URL_IDENTIFY =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/identify'

/** URL identify untuk titik tengah bbox tampilan saat ini. */
export function urlMetadataCitra(lat: number, lng: number, bbox: Bbox): string {
  const params = new URLSearchParams({
    geometry: `${lng},${lat}`,
    geometryType: 'esriGeometryPoint',
    sr: '4326',
    layers: 'all',
    tolerance: '0',
    mapExtent: `${bbox.west},${bbox.south},${bbox.east},${bbox.north}`,
    imageDisplay: '800,600,96',
    returnGeometry: 'false',
    f: 'json',
  })
  return `${URL_IDENTIFY}?${params}`
}

function angkaAtribut(nilai: unknown): number | null {
  const angka = typeof nilai === 'number' ? nilai : Number(nilai)
  return Number.isFinite(angka) && angka !== 99999 ? angka : null
}

function tanggalDariAtribut(atribut: Record<string, unknown>): Date | null {
  // SRC_DATE2: epoch milidetik. SRC_DATE: bilangan YYYYMMDD.
  const epoch = angkaAtribut(atribut.SRC_DATE2)
  if (epoch !== null && epoch > 0) {
    const tanggal = new Date(epoch)
    if (!Number.isNaN(tanggal.getTime())) return tanggal
  }
  const kode = angkaAtribut(atribut.SRC_DATE)
  if (kode !== null) {
    const teks = String(Math.trunc(kode))
    if (/^\d{8}$/.test(teks)) {
      const tahun = Number(teks.slice(0, 4))
      const bulan = Number(teks.slice(4, 6))
      const hari = Number(teks.slice(6, 8))
      const tanggal = new Date(Date.UTC(tahun, bulan - 1, hari))
      if (
        tanggal.getUTCFullYear() === tahun &&
        tanggal.getUTCMonth() === bulan - 1 &&
        tanggal.getUTCDate() === hari
      ) {
        return tanggal
      }
    }
  }
  return null
}

function teksAtribut(nilai: unknown): string | null {
  if (typeof nilai !== 'string') return null
  const teks = nilai.trim()
  return teks !== '' && teks !== '99999' ? teks : null
}

/**
 * Petakan respons identify menjadi info citra. Identify dapat
 * mengembalikan beberapa lapisan sitasi untuk skala berbeda; yang dipilih
 * hasil bertanggal dengan resolusi terkecil (paling rinci), karena itu
 * citra yang tampil pada zoom saat ini. Tanpa hasil yang berguna: null.
 */
export function petakanMetadataCitra(data: unknown): InfoCitraEsri | null {
  if (typeof data !== 'object' || data === null) return null
  const hasil = (data as { results?: unknown }).results
  if (!Array.isArray(hasil)) return null
  const kandidat: InfoCitraEsri[] = []
  for (const isi of hasil) {
    if (typeof isi !== 'object' || isi === null) continue
    const atribut = (isi as { attributes?: unknown }).attributes
    if (typeof atribut !== 'object' || atribut === null) continue
    const a = atribut as Record<string, unknown>
    const info: InfoCitraEsri = {
      tanggal: tanggalDariAtribut(a),
      sumber: teksAtribut(a.NICE_DESC) ?? teksAtribut(a.NICE_NAME),
      resolusiM: angkaAtribut(a.SRC_RES),
    }
    if (info.tanggal !== null || info.sumber !== null || info.resolusiM !== null) {
      kandidat.push(info)
    }
  }
  if (kandidat.length === 0) return null
  kandidat.sort((a, b) => {
    const tanggalA = a.tanggal !== null ? 0 : 1
    const tanggalB = b.tanggal !== null ? 0 : 1
    if (tanggalA !== tanggalB) return tanggalA - tanggalB
    return (a.resolusiM ?? Infinity) - (b.resolusiM ?? Infinity)
  })
  return kandidat[0]
}

const BULAN = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
]

/** Label kecil info citra untuk titik tengah peta. */
export function labelInfoCitra(info: InfoCitraEsri | null): string {
  if (info === null) return 'Tanggal citra Esri tidak tersedia di titik tengah peta.'
  const bagian: string[] = []
  if (info.tanggal !== null) {
    const t = info.tanggal
    bagian.push(`diambil ${t.getUTCDate()} ${BULAN[t.getUTCMonth()]} ${t.getUTCFullYear()}`)
  } else {
    bagian.push('tanggal tidak tersedia')
  }
  if (info.sumber) bagian.push(info.sumber)
  if (info.resolusiM !== null) {
    bagian.push(`resolusi ${String(info.resolusiM).replace('.', ',')} m`)
  }
  return `Citra Esri di titik tengah: ${bagian.join(' · ')}`
}

/** Ambil metadata citra di titik tengah bbox. Gagal jaringan menjadi null. */
export async function fetchMetadataCitra(
  bbox: Bbox,
  opsi: { fetchFn?: typeof fetch; signal?: AbortSignal } = {},
): Promise<InfoCitraEsri | null> {
  const lat = (bbox.south + bbox.north) / 2
  const lng = (bbox.west + bbox.east) / 2
  const fetchFn = opsi.fetchFn ?? fetch
  try {
    const res = await fetchFn(urlMetadataCitra(lat, lng, bbox), {
      signal: opsi.signal,
      headers: { Accept: 'application/json' },
    })
    if (!res.ok) return null
    return petakanMetadataCitra(await res.json())
  } catch (err) {
    if (opsi.signal?.aborted) throw err
    return null
  }
}
