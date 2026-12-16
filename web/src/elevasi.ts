/**
 * Deteksi elevasi tanah dari DEM (digital elevation model) untuk titik
 * mana pun di peta: node editor simulasi, junction turunan panel simulasi,
 * form aset, cek titik, dan pin pencarian lokasi.
 *
 * Sumbernya API elevasi Open-Meteo berbasis Copernicus DEM GLO-90
 * (resolusi 90 m), gratis untuk nonkomersial tanpa kunci, maks 100
 * koordinat per permintaan. Ini model permukaan (DSM): vegetasi dan
 * bangunan ikut terukur, jadi nilainya bisa meleset beberapa meter dari
 * tanah sebenarnya — cukup untuk simulasi awal dan perencanaan, bukan
 * pengganti pengukuran GPS/survei. Hanya koordinat yang dikirim.
 *
 * Modul ini murni (fetch bisa disuntikkan) supaya bisa diuji unit tanpa
 * memanggil API sungguhan.
 */

/** Label sumber ringkas untuk UI. */
export const SUMBER_ELEVASI = 'DEM Copernicus 90 m (Open-Meteo)'

/** Atribusi wajib Open-Meteo + Copernicus, tampil di tempat nilai DEM dipakai. */
export const ATRIBUSI_ELEVASI =
  'Elevasi dari Open-Meteo (CC BY 4.0) berdasarkan Copernicus DEM GLO-90. Model permukaan 90 m, bisa meleset beberapa meter; bukan data survei.'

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
const KUNCI_CACHE = 'arsgis:elevasi-dem'
const MAKS_ENTRI_CACHE = 2000

/** Kunci cache per koordinat dibulatkan ~1 m; DEM-nya sendiri 90 m. */
export function kunciKoordinat(lat: number, lng: number): string {
  return `${lat.toFixed(5)},${lng.toFixed(5)}`
}

export function urlElevasi(titik: TitikElevasi[]): string {
  const lat = titik.map((t) => t.lat.toFixed(6)).join(',')
  const lng = titik.map((t) => t.lng.toFixed(6)).join(',')
  return `https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=${lng}`
}

/**
 * Petakan respons API menjadi elevasi per titik. Bentuk yang salah atau
 * jumlah yang tidak sama menghasilkan null untuk semua titik batch itu;
 * nilai per titik yang bukan angka wajar menjadi null titik itu saja.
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

// Cache sesi + localStorage: elevasi tanah tidak berubah, jadi titik yang
// sama tidak perlu diminta lagi. Kegagalan localStorage (penuh/diblokir)
// tidak boleh menggagalkan deteksi.
const cacheSesi = new Map<string, number>()
let cacheLokalDimuat = false

function muatCacheLokal(): void {
  if (cacheLokalDimuat) return
  cacheLokalDimuat = true
  try {
    const mentah = localStorage.getItem(KUNCI_CACHE)
    if (!mentah) return
    const isi = JSON.parse(mentah) as Record<string, unknown>
    for (const [kunci, nilai] of Object.entries(isi)) {
      if (typeof nilai === 'number' && Number.isFinite(nilai)) cacheSesi.set(kunci, nilai)
    }
  } catch {
    // Abaikan: cache hanya penghemat permintaan.
  }
}

function simpanCacheLokal(): void {
  try {
    const entri = [...cacheSesi.entries()].slice(-MAKS_ENTRI_CACHE)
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

/**
 * Ambil elevasi (meter di atas permukaan laut) untuk banyak titik sekaligus.
 * Hasil sejajar dengan urutan titik masukan; titik yang gagal (jaringan,
 * timeout, respons tidak valid, koordinat tidak wajar) menjadi null tanpa
 * menggagalkan titik lain. Permintaan dipecah per 100 koordinat dan titik
 * yang sama hanya diminta sekali.
 */
export async function ambilElevasi(
  titik: TitikElevasi[],
  opsi: OpsiElevasi = {},
): Promise<(number | null)[]> {
  const hasil: (number | null)[] = titik.map(() => null)
  if (titik.length === 0) return hasil
  const fetchFn = opsi.fetchFn ?? fetch
  const pakaiCache = opsi.pakaiCache ?? true
  if (pakaiCache) muatCacheLokal()

  // Kelompokkan per kunci koordinat supaya titik ganda satu permintaan.
  const perKunci = new Map<string, { titik: TitikElevasi; indeks: number[] }>()
  titik.forEach((t, i) => {
    if (!koordinatWajar(t)) return
    const kunci = kunciKoordinat(t.lat, t.lng)
    const ada = perKunci.get(kunci)
    if (ada) ada.indeks.push(i)
    else perKunci.set(kunci, { titik: t, indeks: [i] })
  })

  const perluMinta: { kunci: string; titik: TitikElevasi; indeks: number[] }[] = []
  for (const [kunci, grup] of perKunci) {
    const tersimpan = pakaiCache ? cacheSesi.get(kunci) : undefined
    if (tersimpan !== undefined) {
      for (const i of grup.indeks) hasil[i] = tersimpan
    } else {
      perluMinta.push({ kunci, ...grup })
    }
  }

  for (let awal = 0; awal < perluMinta.length; awal += MAKS_PER_PERMINTAAN) {
    if (opsi.signal?.aborted) throw new DOMException('Deteksi elevasi dibatalkan.', 'AbortError')
    const batch = perluMinta.slice(awal, awal + MAKS_PER_PERMINTAAN)
    const kontrol = new AbortController()
    const batas = setTimeout(() => kontrol.abort(), opsi.batasWaktuMs ?? 8000)
    const teruskanBatal = () => kontrol.abort()
    opsi.signal?.addEventListener('abort', teruskanBatal, { once: true })
    try {
      const res = await fetchFn(urlElevasi(batch.map((b) => b.titik)), {
        signal: kontrol.signal,
        headers: { Accept: 'application/json' },
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const nilai = petakanElevasi(await res.json(), batch.length)
      batch.forEach((grup, i) => {
        const v = nilai[i]
        if (v === null) return
        for (const indeks of grup.indeks) hasil[indeks] = v
        if (pakaiCache) cacheSesi.set(grup.kunci, v)
      })
      if (pakaiCache) simpanCacheLokal()
    } catch (err) {
      // Pembatalan dari pemanggil diteruskan; kegagalan lain (jaringan,
      // timeout, HTTP) hanya mengosongkan batch ini.
      if (opsi.signal?.aborted) throw err
    } finally {
      clearTimeout(batas)
      opsi.signal?.removeEventListener('abort', teruskanBatal)
    }
  }
  return hasil
}
