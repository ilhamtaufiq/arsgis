/**
 * Deteksi elevasi tanah dari DEM (digital elevation model) untuk titik
 * mana pun di peta: node editor simulasi, junction turunan panel simulasi,
 * form aset, cek titik, dan pin pencarian lokasi.
 *
 * Sumber utama DEMNAS Badan Informasi Geospasial (BIG) dari Ina-Geoportal,
 * resolusi ±8,3 m, dilayani backend arsgis dari tile GeoTIFF di server
 * (POST /api/v1/elevasi). Titik di luar cakupan DEMNAS — atau bila tile
 * belum terpasang di server — diisi cadangan API elevasi Open-Meteo
 * berbasis Copernicus DEM GLO-90 (90 m, maks 100 koordinat per permintaan).
 *
 * Keduanya model permukaan (DSM): vegetasi dan bangunan ikut terukur, jadi
 * nilainya bisa meleset beberapa meter dari tanah sebenarnya — cukup untuk
 * simulasi awal dan perencanaan, bukan pengganti pengukuran GPS/survei.
 * Hanya koordinat yang dikirim.
 *
 * Modul ini murni (fetch bisa disuntikkan) supaya bisa diuji unit tanpa
 * memanggil API sungguhan.
 */

/** Sumber satu nilai elevasi. */
export type SumberElevasi = 'demnas' | 'copernicus'

export type HasilElevasi = { nilai: number | null; sumber: SumberElevasi | null }

/** Label sumber ringkas untuk UI, sesuai sumber nilai yang tampil. */
export function labelSumberElevasi(sumber: SumberElevasi | null): string {
  return sumber === 'copernicus' ? 'DEM Copernicus 90 m (Open-Meteo)' : 'DEMNAS BIG ±8,3 m'
}

/** Label umum bila sumber per titik tidak diketahui pemanggil. */
export const SUMBER_ELEVASI = 'DEMNAS BIG ±8,3 m (cadangan DEM Copernicus 90 m)'

/** Atribusi wajib DEMNAS/BIG dan Open-Meteo/Copernicus, tampil di tempat nilai DEM dipakai. */
export const ATRIBUSI_ELEVASI =
  'Elevasi dari DEMNAS, Ina-Geoportal, Badan Informasi Geospasial (BIG); titik di luar cakupannya dari Open-Meteo (CC BY 4.0) berdasarkan Copernicus DEM GLO-90. Keduanya model permukaan, bisa meleset beberapa meter; bukan data survei.'

export type TitikElevasi = { lat: number; lng: number }

export type OpsiElevasi = {
  /** Fetch pengganti untuk test. Default fetch global. */
  fetchFn?: typeof fetch
  /** Sinyal pembatalan dari pemanggil; abort melempar AbortError. */
  signal?: AbortSignal
  /** Batas waktu per permintaan batch (ms). Default 8000. */
  batasWaktuMs?: number
  /** Pakai cache sesi + localStorage. Default true. */
  pakaiCache?: boolean
}

const MAKS_PER_PERMINTAAN = 100
const MAKS_PER_PERMINTAAN_DEMNAS = 500
const KUNCI_CACHE = 'arsgis:elevasi-dem-v2'
const MAKS_ENTRI_CACHE = 2000

/** Kunci cache per koordinat dibulatkan ~1 m; DEM-nya sendiri 8–90 m. */
export function kunciKoordinat(lat: number, lng: number): string {
  return `${lat.toFixed(5)},${lng.toFixed(5)}`
}

export function urlElevasi(titik: TitikElevasi[]): string {
  const lat = titik.map((t) => t.lat.toFixed(6)).join(',')
  const lng = titik.map((t) => t.lng.toFixed(6)).join(',')
  return `https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=${lng}`
}

/**
 * Petakan respons Open-Meteo menjadi elevasi per titik. Bentuk yang salah
 * atau jumlah yang tidak sama menghasilkan null untuk semua titik batch
 * itu; nilai per titik yang bukan angka wajar menjadi null titik itu saja.
 */
export function petakanElevasi(data: unknown, jumlah: number): (number | null)[] {
  const kosong = Array.from({ length: jumlah }, () => null)
  if (typeof data !== 'object' || data === null) return kosong
  const daftar = (data as { elevation?: unknown }).elevation
  if (!Array.isArray(daftar) || daftar.length !== jumlah) return kosong
  return daftar.map((v) =>
    typeof v === 'number' && Number.isFinite(v) && v >= -500 && v <= 9000
      ? Math.round(v * 10) / 10
      : null,
  )
}

/**
 * Petakan respons backend DEMNAS ({data:[{elevasi,sumber}]}) menjadi hasil
 * per titik. Bentuk salah/jumlah tidak sama menjadi null semua.
 */
export function petakanElevasiDemnas(data: unknown, jumlah: number): HasilElevasi[] {
  const kosong = Array.from({ length: jumlah }, () => ({ nilai: null, sumber: null }))
  if (typeof data !== 'object' || data === null) return kosong
  const daftar = (data as { data?: unknown }).data
  if (!Array.isArray(daftar) || daftar.length !== jumlah) return kosong
  return daftar.map((isi) => {
    if (typeof isi !== 'object' || isi === null) return { nilai: null, sumber: null }
    const { elevasi, sumber } = isi as { elevasi?: unknown; sumber?: unknown }
    if (
      typeof elevasi === 'number' &&
      Number.isFinite(elevasi) &&
      elevasi >= -500 &&
      elevasi <= 9000 &&
      sumber === 'demnas'
    ) {
      return { nilai: Math.round(elevasi * 10) / 10, sumber: 'demnas' as const }
    }
    return { nilai: null, sumber: null }
  })
}

// Cache sesi + localStorage: elevasi tanah tidak berubah, jadi titik yang
// sama tidak perlu diminta lagi. Hanya nilai DEMNAS yang disimpan ke
// localStorage; nilai cadangan Copernicus cukup cache sesi, supaya titik
// yang sama dicoba lagi ke DEMNAS pada kunjungan berikutnya (mis. setelah
// tile terpasang di server). Kegagalan localStorage tidak menggagalkan.
const cacheSesi = new Map<string, HasilElevasi>()
let cacheLokalDimuat = false

function muatCacheLokal(): void {
  if (cacheLokalDimuat) return
  cacheLokalDimuat = true
  try {
    const mentah = localStorage.getItem(KUNCI_CACHE)
    if (!mentah) return
    const isi = JSON.parse(mentah) as Record<string, unknown>
    for (const [kunci, nilai] of Object.entries(isi)) {
      if (typeof nilai === 'number' && Number.isFinite(nilai)) {
        cacheSesi.set(kunci, { nilai, sumber: 'demnas' })
      }
    }
  } catch {
    // Abaikan: cache hanya penghemat permintaan.
  }
}

function simpanCacheLokal(): void {
  try {
    const entri = [...cacheSesi.entries()]
      .filter(([, hasil]) => hasil.sumber === 'demnas' && hasil.nilai !== null)
      .slice(-MAKS_ENTRI_CACHE)
      .map(([kunci, hasil]) => [kunci, hasil.nilai])
    localStorage.setItem(KUNCI_CACHE, JSON.stringify(Object.fromEntries(entri)))
  } catch {
    // Abaikan.
  }
}

/** Kosongkan cache elevasi (untuk test dan bila pengguna ingin ambil ulang). */
export function bersihkanCacheElevasi(): void {
  cacheSesi.clear()
  cacheLokalDimuat = true
  try {
    localStorage.removeItem(KUNCI_CACHE)
  } catch {
    // Abaikan.
  }
}

function koordinatWajar(t: TitikElevasi): boolean {
  return (
    Number.isFinite(t.lat) && Number.isFinite(t.lng) && t.lat >= -90 && t.lat <= 90 && t.lng >= -180 && t.lng <= 180
  )
}

type GrupTitik = { kunci: string; titik: TitikElevasi; indeks: number[] }

/** Satu permintaan dengan batas waktu; pembatalan pemanggil diteruskan. */
async function mintaJson(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  opsi: OpsiElevasi,
): Promise<unknown> {
  const kontrol = new AbortController()
  const batas = setTimeout(() => kontrol.abort(), opsi.batasWaktuMs ?? 8000)
  const teruskanBatal = () => kontrol.abort()
  opsi.signal?.addEventListener('abort', teruskanBatal, { once: true })
  try {
    const res = await fetchFn(url, {
      ...init,
      signal: kontrol.signal,
      headers: { Accept: 'application/json', ...(init.headers as Record<string, string>) },
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  } catch (err) {
    if (opsi.signal?.aborted) throw err
    throw err
  } finally {
    clearTimeout(batas)
    opsi.signal?.removeEventListener('abort', teruskanBatal)
  }
}

/**
 * Ambil elevasi (meter di atas permukaan laut) beserta sumbernya untuk
 * banyak titik sekaligus: DEMNAS dari backend lebih dulu, titik yang
 * kosong diisi cadangan Copernicus. Hasil sejajar urutan titik masukan;
 * titik yang gagal di kedua sumber menjadi {nilai: null, sumber: null}
 * tanpa menggagalkan titik lain. Titik yang sama hanya diminta sekali.
 */
export async function ambilElevasiSumber(
  titik: TitikElevasi[],
  opsi: OpsiElevasi = {},
): Promise<HasilElevasi[]> {
  const hasil: HasilElevasi[] = titik.map(() => ({ nilai: null, sumber: null }))
  if (titik.length === 0) return hasil
  const fetchFn = opsi.fetchFn ?? fetch
  const pakaiCache = opsi.pakaiCache ?? true
  if (pakaiCache) muatCacheLokal()

  const perKunci = new Map<string, { titik: TitikElevasi; indeks: number[] }>()
  titik.forEach((t, i) => {
    if (!koordinatWajar(t)) return
    const kunci = kunciKoordinat(t.lat, t.lng)
    const ada = perKunci.get(kunci)
    if (ada) ada.indeks.push(i)
    else perKunci.set(kunci, { titik: t, indeks: [i] })
  })

  let perluMinta: GrupTitik[] = []
  for (const [kunci, grup] of perKunci) {
    const tersimpan = pakaiCache ? cacheSesi.get(kunci) : undefined
    if (tersimpan !== undefined && tersimpan.nilai !== null) {
      for (const i of grup.indeks) hasil[i] = tersimpan
    } else {
      perluMinta.push({ kunci, ...grup })
    }
  }

  const catat = (grup: GrupTitik, nilai: HasilElevasi) => {
    if (nilai.nilai === null) return
    for (const indeks of grup.indeks) hasil[indeks] = nilai
    if (pakaiCache) cacheSesi.set(grup.kunci, nilai)
  }

  // 1) DEMNAS dari backend arsgis.
  const sisa: GrupTitik[] = []
  for (let awal = 0; awal < perluMinta.length; awal += MAKS_PER_PERMINTAAN_DEMNAS) {
    if (opsi.signal?.aborted) throw new DOMException('Deteksi elevasi dibatalkan.', 'AbortError')
    const batch = perluMinta.slice(awal, awal + MAKS_PER_PERMINTAAN_DEMNAS)
    try {
      const data = await mintaJson(
        fetchFn,
        '/api/v1/elevasi',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ titik: batch.map((b) => ({ lat: b.titik.lat, lng: b.titik.lng })) }),
        },
        opsi,
      )
      const nilai = petakanElevasiDemnas(data, batch.length)
      batch.forEach((grup, i) => {
        if (nilai[i].nilai !== null) catat(grup, nilai[i])
        else sisa.push(grup)
      })
    } catch (err) {
      if (opsi.signal?.aborted) throw err
      // Backend tidak terjangkau/tile belum terpasang: semua titik batch
      // ini lanjut ke cadangan.
      sisa.push(...batch)
    }
  }
  perluMinta = sisa
  if (pakaiCache) simpanCacheLokal()

  // 2) Cadangan Copernicus 90 m lewat Open-Meteo, per 100 koordinat.
  for (let awal = 0; awal < perluMinta.length; awal += MAKS_PER_PERMINTAAN) {
    if (opsi.signal?.aborted) throw new DOMException('Deteksi elevasi dibatalkan.', 'AbortError')
    const batch = perluMinta.slice(awal, awal + MAKS_PER_PERMINTAAN)
    try {
      const data = await mintaJson(fetchFn, urlElevasi(batch.map((b) => b.titik)), {}, opsi)
      const nilai = petakanElevasi(data, batch.length)
      batch.forEach((grup, i) => {
        if (nilai[i] !== null) catat(grup, { nilai: nilai[i], sumber: 'copernicus' })
      })
    } catch (err) {
      if (opsi.signal?.aborted) throw err
      // Kegagalan batch cadangan hanya mengosongkan batch ini.
    }
  }
  return hasil
}

/**
 * Ambil elevasi saja (tanpa sumber) untuk banyak titik. Pemanggil yang
 * menampilkan label sumber sebaiknya memakai ambilElevasiSumber.
 */
export async function ambilElevasi(
  titik: TitikElevasi[],
  opsi: OpsiElevasi = {},
): Promise<(number | null)[]> {
  return (await ambilElevasiSumber(titik, opsi)).map((h) => h.nilai)
}
