/**
 * Cari lokasi: parser koordinat lokal (desimal, belahan, DMS, UTM 48S) dan
 * pencarian tempat/alamat OpenStreetMap lewat Photon publik komoot sebagai
 * sumber utama, dengan Nominatim publik sebagai cadangan bila Photon gagal
 * atau hasilnya kosong. Keduanya tanpa kunci API dan berbasis data yang
 * sama; Photon dipilih karena memang dibuat untuk pencarian sambil mengetik
 * (toleran typo dan bisa dibias ke tengah peta).
 *
 * Parser murni tanpa jaringan: ketikan yang berbentuk koordinat dikenali
 * seketika, alamat dicari dengan jeda dan cache sesi (lihat hook di
 * CariLokasi.tsx) supaya pemakaian layanan publiknya tetap wajar.
 */

export type HasilLokasi = {
  kunci: string
  label: string
  sub: string
  lat: number
  lng: number
  sumber: 'koordinat' | 'alamat' | 'kampung'
  /** Layanan geocoding yang menghasilkan baris ini, untuk label sumber. */
  layanan?: 'photon' | 'nominatim'
  /** Kotak pembatas hasil [barat, selatan, timur, utara] bila layanan memberikannya. */
  extent?: [number, number, number, number]
}

export type TafsirKoordinat =
  | { jenis: 'koordinat'; lat: number; lng: number; tafsir: string }
  | { jenis: 'galat'; pesan: string }

/** Pusat acuan Kabupaten Cianjur untuk memilih tafsir urutan yang ambigu. */
export const ACUAN_CIANJUR = { lat: -6.82, lng: 107.14 }

export function formatKoordinat(lat: number, lng: number): string {
  return `${lat.toFixed(6)}, ${lng.toFixed(6)}`
}

function angka(teks: string): number {
  return Number(teks.replace(',', '.'))
}

function jarakKeCianjur(lat: number, lng: number): number {
  const dLat = lat - ACUAN_CIANJUR.lat
  const dLng = (lng - ACUAN_CIANJUR.lng) * Math.cos((ACUAN_CIANJUR.lat * Math.PI) / 180)
  return dLat * dLat + dLng * dLng
}

/**
 * Pasangan angka menjadi lat/lng. Urutan standar lat, lng; bila hanya masuk
 * akal sebagai lng, lat, ditafsir begitu dan diberi tahu. Bila keduanya
 * masuk akal, yang lebih dekat ke Cianjur yang dipilih.
 */
function pasanganKeLatLng(a: number, b: number, tafsirDasar: string): TafsirKoordinat {
  const standar = Math.abs(a) <= 90 && Math.abs(b) <= 180
  const tertukar = Math.abs(b) <= 90 && Math.abs(a) <= 180
  if (!standar && !tertukar) {
    return { jenis: 'galat', pesan: 'Koordinat di luar rentang: lintang -90 s.d. 90, bujur -180 s.d. 180.' }
  }
  if (standar && tertukar && a !== b) {
    if (jarakKeCianjur(b, a) < jarakKeCianjur(a, b)) {
      return { jenis: 'koordinat', lat: b, lng: a, tafsir: `${tafsirDasar}, urutan ditafsir bujur lalu lintang` }
    }
    return { jenis: 'koordinat', lat: a, lng: b, tafsir: tafsirDasar }
  }
  if (!standar) {
    return { jenis: 'koordinat', lat: b, lng: a, tafsir: `${tafsirDasar}, urutan ditafsir bujur lalu lintang` }
  }
  return { jenis: 'koordinat', lat: a, lng: b, tafsir: tafsirDasar }
}

// --- UTM -------------------------------------------------------------------

/**
 * Konversi UTM (WGS84) zona dan belahan mana pun ke lat/lng, deret
 * transversal Mercator standar. Zona 1-60; belahan 'selatan' memakai false
 * northing 10.000.000 m, belahan 'utara' tidak.
 */
export function utmKeLatLng(
  easting: number,
  northing: number,
  zona: number,
  belahan: 'utara' | 'selatan',
): { lat: number; lng: number } {
  const a = 6378137
  const f = 1 / 298.257223563
  const k0 = 0.9996
  const e2 = f * (2 - f)
  const ep2 = e2 / (1 - e2)
  const x = easting - 500000
  const y = belahan === 'selatan' ? northing - 10000000 : northing
  const m = y / k0
  const mu = m / (a * (1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256))
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2))
  const fp =
    mu +
    ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
    ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
    ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) +
    ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu)
  const sinFp = Math.sin(fp)
  const cosFp = Math.cos(fp)
  const tanFp = Math.tan(fp)
  const c = ep2 * cosFp ** 2
  const t = tanFp ** 2
  const n = a / Math.sqrt(1 - e2 * sinFp ** 2)
  const r = (a * (1 - e2)) / (1 - e2 * sinFp ** 2) ** 1.5
  const d = x / (n * k0)
  const latRad =
    fp -
    ((n * tanFp) / r) *
      (d ** 2 / 2 -
        ((5 + 3 * t + 10 * c - 4 * c ** 2 - 9 * ep2) * d ** 4) / 24 +
        ((61 + 90 * t + 298 * c + 45 * t ** 2 - 252 * ep2 - 3 * c ** 2) * d ** 6) / 720)
  const lngRad =
    ((d - ((1 + 2 * t + c) * d ** 3) / 6 + ((5 - 2 * c + 28 * t - 8 * c ** 2 + 8 * ep2 + 24 * t ** 2) * d ** 5) / 120) /
      cosFp)
  return {
    lat: (latRad * 180) / Math.PI,
    lng: zona * 6 - 183 + (lngRad * 180) / Math.PI, // meridian tengah zona
  }
}

/** Konversi UTM zona 48S (WGS84) ke lat/lng; zona bawaan wilayah Cianjur. */
export function utm48sKeLatLng(easting: number, northing: number): { lat: number; lng: number } {
  return utmKeLatLng(easting, northing, 48, 'selatan')
}

function parseUtm(teks: string): TafsirKoordinat | null {
  let easting: number | null = null
  let northing: number | null = null
  const zona = teks.match(/(?:utm\s*)?48\s*s\b[^0-9-]*(\d{5,6}(?:[.,]\d+)?)\D+?(\d{6,7}(?:[.,]\d+)?)/i)
  if (zona) {
    easting = angka(zona[1])
    northing = angka(zona[2])
  } else {
    const timur = teks.match(/(?:easting|mE|\bE)\s*[:=]?\s*(\d{5,6}(?:[.,]\d+)?)/i)
    const utara = teks.match(/(?:northing|mN|\bN)\s*[:=]?\s*(\d{6,7}(?:[.,]\d+)?)/i)
    if (timur && utara) {
      easting = angka(timur[1])
      northing = angka(utara[1])
    }
  }
  if (easting === null || northing === null) return null
  if (easting < 100000 || easting > 900000 || northing < 0 || northing > 10000000) {
    return { jenis: 'galat', pesan: 'UTM di luar rentang zona 48S: easting 100000-900000, northing 0-10000000.' }
  }
  const { lat, lng } = utm48sKeLatLng(easting, northing)
  return { jenis: 'koordinat', lat, lng, tafsir: 'UTM zona 48S' }
}

// --- Belahan dan DMS -------------------------------------------------------

type Sumbu = 'lat' | 'lng'
const BELAHAN: Record<string, { sumbu: Sumbu; tanda: 1 | -1 }> = {
  N: { sumbu: 'lat', tanda: 1 },
  U: { sumbu: 'lat', tanda: 1 },
  LU: { sumbu: 'lat', tanda: 1 },
  S: { sumbu: 'lat', tanda: -1 },
  LS: { sumbu: 'lat', tanda: -1 },
  E: { sumbu: 'lng', tanda: 1 },
  T: { sumbu: 'lng', tanda: 1 },
  BT: { sumbu: 'lng', tanda: 1 },
  W: { sumbu: 'lng', tanda: -1 },
  B: { sumbu: 'lng', tanda: -1 },
  BB: { sumbu: 'lng', tanda: -1 },
}
const POLA_BELAHAN = '(?:LS|BT|LU|BB|[NSEWUTB])'

function gabungSumbu(
  komponen: { sumbu: Sumbu; nilai: number }[],
  tafsir: string,
): TafsirKoordinat {
  const lat = komponen.find((k) => k.sumbu === 'lat')
  const lng = komponen.find((k) => k.sumbu === 'lng')
  if (!lat || !lng || komponen.length !== 2) {
    return { jenis: 'galat', pesan: 'Koordinat belahan harus berisi satu lintang (N/S) dan satu bujur (E/W).' }
  }
  if (Math.abs(lat.nilai) > 90 || Math.abs(lng.nilai) > 180) {
    return { jenis: 'galat', pesan: 'Koordinat di luar rentang: lintang -90 s.d. 90, bujur -180 s.d. 180.' }
  }
  return { jenis: 'koordinat', lat: lat.nilai, lng: lng.nilai, tafsir }
}

function parseDms(teks: string): TafsirKoordinat | null {
  if (!/[°'′"″]/.test(teks)) return null
  const pola = new RegExp(
    `(\\d{1,3})\\s*°\\s*(?:(\\d{1,2}(?:[.,]\\d+)?)\\s*['′])?\\s*(?:(\\d{1,2}(?:[.,]\\d+)?)\\s*["″])?\\s*(${POLA_BELAHAN})\\b`,
    'gi',
  )
  const komponen: { sumbu: Sumbu; nilai: number }[] = []
  for (const cocok of teks.matchAll(pola)) {
    const derajat = Number(cocok[1])
    const menit = cocok[2] ? angka(cocok[2]) : 0
    const detik = cocok[3] ? angka(cocok[3]) : 0
    if (menit >= 60 || detik >= 60) {
      return { jenis: 'galat', pesan: 'Menit dan detik koordinat harus di bawah 60.' }
    }
    const belahan = BELAHAN[cocok[4].toUpperCase()]
    komponen.push({ sumbu: belahan.sumbu, nilai: belahan.tanda * (derajat + menit / 60 + detik / 3600) })
  }
  if (komponen.length === 0) {
    return { jenis: 'galat', pesan: 'Format derajat tidak dikenali. Contoh: 6°49\'01"S 107°08\'31"E.' }
  }
  return gabungSumbu(komponen, 'Derajat-menit-detik')
}

function parseBelahan(teks: string): TafsirKoordinat | null {
  // Token demi token supaya "S 6.817 E 107.142" tidak menelan E sebagai
  // akhiran angka pertama, dan "6.817S 107.142E" tetap terbaca.
  const polaToken = new RegExp(`^(${POLA_BELAHAN})?(-?\\d{1,3}(?:[.,]\\d+)?)(${POLA_BELAHAN})?$`, 'i')
  const polaBelahanSaja = new RegExp(`^${POLA_BELAHAN}$`, 'i')
  const komponen: { sumbu: Sumbu; nilai: number }[] = []
  let menunggu: string | null = null
  let angkaMenunggu: number | null = null
  let adaBelahan = false
  const catat = (kode: string, mentah: number): TafsirKoordinat | null => {
    const belahan = BELAHAN[kode]
    if (mentah < 0 && belahan.tanda > 0) {
      return { jenis: 'galat', pesan: 'Tanda minus bertentangan dengan huruf belahan.' }
    }
    komponen.push({ sumbu: belahan.sumbu, nilai: belahan.tanda * Math.abs(mentah) })
    return null
  }
  for (const tokenMentah of teks.split(/[\s;]+/).filter(Boolean)) {
    const token = tokenMentah.replace(/,$/, '')
    if (polaBelahanSaja.test(token)) {
      adaBelahan = true
      if (angkaMenunggu !== null) {
        // Huruf sesudah angka: "6.817 S".
        const galat = catat(token.toUpperCase(), angkaMenunggu)
        if (galat) return galat
        angkaMenunggu = null
      } else if (menunggu) {
        return { jenis: 'galat', pesan: 'Format koordinat belahan tidak dikenali.' }
      } else {
        // Huruf sebelum angka: "S 6.817".
        menunggu = token.toUpperCase()
      }
      continue
    }
    const cocok = token.match(polaToken)
    if (!cocok) return adaBelahan ? { jenis: 'galat', pesan: 'Format koordinat belahan tidak dikenali.' } : null
    const kode = (cocok[3] ?? cocok[1] ?? menunggu)?.toUpperCase()
    menunggu = null
    if (!kode) {
      angkaMenunggu = angka(cocok[2])
      continue
    }
    adaBelahan = true
    const galat = catat(kode, angka(cocok[2]))
    if (galat) return galat
  }
  if (!adaBelahan) return null
  if (menunggu || angkaMenunggu !== null) {
    return { jenis: 'galat', pesan: 'Format koordinat belahan tidak dikenali.' }
  }
  return gabungSumbu(komponen, 'Koordinat belahan')
}

// --- Desimal ---------------------------------------------------------------

const POLA_ANGKA = '[+-]?\\d+(?:[.,]\\d+)?'

function parseDesimal(teks: string): TafsirKoordinat | null {
  const berlabel = teks.match(
    new RegExp(`(?:lat|lintang)\\s*[:=]?\\s*(${POLA_ANGKA})\\D+?(?:lng|lon|bujur)\\s*[:=]?\\s*(${POLA_ANGKA})`, 'i'),
  )
  if (berlabel) {
    const lat = angka(berlabel[1])
    const lng = angka(berlabel[2])
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return { jenis: 'galat', pesan: 'Koordinat di luar rentang: lintang -90 s.d. 90, bujur -180 s.d. 180.' }
    }
    return { jenis: 'koordinat', lat, lng, tafsir: 'Koordinat desimal berlabel' }
  }

  const bersih = teks.trim()
  // Hanya angka dan pemisah: alamat berangka seperti "Jalan Raya 123" tidak ikut.
  if (!/^[\d\s.,;+-]+$/.test(bersih)) return null

  let pasangan: [number, number] | null = null
  if (bersih.includes(';')) {
    const bagian = bersih.split(';').map((b) => b.trim())
    if (bagian.length === 2 && bagian.every((b) => new RegExp(`^${POLA_ANGKA}$`).test(b))) {
      pasangan = [angka(bagian[0]), angka(bagian[1])]
    }
  } else {
    const koma = bersih.split(',').map((b) => b.trim())
    if (koma.length === 2 && koma.every((b) => /^[+-]?\d+(?:\.\d+)?$/.test(b))) {
      pasangan = [Number(koma[0]), Number(koma[1])]
    } else if (koma.length === 4 && koma.every((b) => /^[+-]?\d+$/.test(b))) {
      // Koma desimal Indonesia tanpa pemisah lain: -6,817,107,142
      pasangan = [angka(`${koma[0]},${koma[1]}`), angka(`${koma[2]},${koma[3]}`)]
    } else {
      const spasi = bersih.split(/\s+/)
      if (spasi.length === 2 && spasi.every((b) => new RegExp(`^${POLA_ANGKA}$`).test(b))) {
        pasangan = [angka(spasi[0]), angka(spasi[1])]
      }
    }
  }
  if (!pasangan) {
    return { jenis: 'galat', pesan: 'Format koordinat tidak dikenali. Contoh: -6.817, 107.142.' }
  }
  return pasanganKeLatLng(pasangan[0], pasangan[1], 'Koordinat desimal')
}

/**
 * Tafsirkan ketikan sebagai koordinat. Mengembalikan null bila ketikan bukan
 * berbentuk koordinat (berarti cari sebagai alamat), atau galat bila
 * berbentuk koordinat tetapi tidak valid.
 */
export function parseKoordinat(teks: string): TafsirKoordinat | null {
  const bersih = teks.trim()
  if (!bersih || !/\d/.test(bersih)) return null
  return parseUtm(bersih) ?? parseDms(bersih) ?? parseBelahan(bersih) ?? parseDesimal(bersih)
}

export function hasilDariKoordinat(tafsir: Extract<TafsirKoordinat, { jenis: 'koordinat' }>): HasilLokasi {
  const koordinat = formatKoordinat(tafsir.lat, tafsir.lng)
  return {
    kunci: `koordinat-${koordinat}`,
    label: koordinat,
    sub: tafsir.tafsir,
    lat: tafsir.lat,
    lng: tafsir.lng,
    sumber: 'koordinat',
  }
}

// --- Pencarian alamat: Photon utama, Nominatim cadangan --------------------

/**
 * Jeda sebelum meminta ke layanan publik. Photon memang untuk autocomplete,
 * tetapi instansi publik komoot hanya untuk pemakaian wajar tanpa jaminan
 * ketersediaan, dan cadangan Nominatim membatasi 1 permintaan per detik,
 * jadi jedanya dipertahankan seperti sebelumnya.
 */
export const JEDA_CARI_ALAMAT_MS = 650
export const MIN_CARI_ALAMAT = 3
export const SUMBER_ALAMAT = '© OpenStreetMap contributors'
export const BATAS_WAKTU_CARI_MS = 8000

/** Kotak pandang sekitar Kabupaten Cianjur: kiri, atas, kanan, bawah. */
export const VIEWBOX_CIANJUR = '106.65,-6.30,107.50,-7.50'

export type BiasLokasi = { lat: number; lng: number }

/** Alamat hanya dicari untuk teks cukup panjang yang bukan koordinat. */
export function layakCariAlamat(query: string): boolean {
  const bersih = query.trim()
  return bersih.length >= MIN_CARI_ALAMAT && parseKoordinat(bersih) === null
}

function biasValid(bias: BiasLokasi | null | undefined): BiasLokasi {
  if (bias && Number.isFinite(bias.lat) && Number.isFinite(bias.lng) && Math.abs(bias.lat) <= 90 && Math.abs(bias.lng) <= 180) {
    return bias
  }
  return ACUAN_CIANJUR
}

/**
 * URL Photon publik. Tanpa parameter lang: instansi publik komoot hanya
 * mendukung en/de/fr/it dan menjawab 400 untuk bahasa lain, jadi nama lokal
 * dari data OSM yang dipakai. Tanpa bbox supaya hasil sah di luar Cianjur
 * tidak terkunci; bias lat/lon hanya mengutamakan yang dekat tengah peta.
 */
export function urlCariPhoton(query: string, bias?: BiasLokasi | null): string {
  const titik = biasValid(bias)
  const params = new URLSearchParams({
    q: query.trim(),
    limit: '5',
    lat: titik.lat.toFixed(5),
    lon: titik.lng.toFixed(5),
  })
  return `https://photon.komoot.io/api/?${params.toString()}`
}

export function urlCariAlamat(query: string): string {
  const params = new URLSearchParams({
    format: 'jsonv2',
    q: query.trim(),
    limit: '5',
    countrycodes: 'id',
    'accept-language': 'id',
    viewbox: VIEWBOX_CIANJUR,
    bounded: '0',
    addressdetails: '1',
  })
  return `https://nominatim.openstreetmap.org/search?${params.toString()}`
}

function extentValid(barat: number, selatan: number, timur: number, utara: number): HasilLokasi['extent'] {
  const semua = [barat, selatan, timur, utara]
  if (!semua.every(Number.isFinite)) return undefined
  if (Math.abs(selatan) > 90 || Math.abs(utara) > 90 || Math.abs(barat) > 180 || Math.abs(timur) > 180) return undefined
  if (barat > timur || selatan > utara) return undefined
  return [barat, selatan, timur, utara]
}

/** Batas kasar Kabupaten Cianjur untuk mengurutkan hasil alamat. */
export const BATAS_CIANJUR = { west: 106.776, south: -7.506, east: 107.485, north: -6.602 }

export function diDalamCianjur(lat: number, lng: number): boolean {
  return lng >= BATAS_CIANJUR.west && lng <= BATAS_CIANJUR.east && lat >= BATAS_CIANJUR.south && lat <= BATAS_CIANJUR.north
}

/**
 * Urutkan hasil alamat: yang di dalam Kabupaten Cianjur lebih dulu,
 * lalu yang terdekat ke pusat acuan Cianjur. Urutan layanan geocoding
 * dipertahankan di dalam kelompok yang sama-sama di dalam/luar.
 * Hasil koordinat ketikan pengguna selalu paling depan.
 */
export function urutkanHasilAlamat(hasil: HasilLokasi[]): HasilLokasi[] {
  return [...hasil].sort((a, b) => {
    const koorA = a.sumber === 'koordinat' ? 0 : 1
    const koorB = b.sumber === 'koordinat' ? 0 : 1
    if (koorA !== koorB) return koorA - koorB
    const dalamA = diDalamCianjur(a.lat, a.lng) ? 0 : 1
    const dalamB = diDalamCianjur(b.lat, b.lng) ? 0 : 1
    if (dalamA !== dalamB) return dalamA - dalamB
    return jarakKeCianjur(a.lat, a.lng) - jarakKeCianjur(b.lat, b.lng)
  })
}

/** Buang hasil ganda (objek OSM sama, atau nama dan titik yang sama). */
export function dedupeHasilAlamat(hasil: HasilLokasi[]): HasilLokasi[] {
  const terlihat = new Set<string>()
  return hasil.filter((h) => {
    const kunci = `${h.label.trim().toLowerCase()}|${h.lat.toFixed(5)}|${h.lng.toFixed(5)}`
    if (terlihat.has(h.kunci) || terlihat.has(kunci)) return false
    terlihat.add(h.kunci)
    terlihat.add(kunci)
    return true
  })
}

const LABEL_JENIS_PHOTON: Record<string, string> = {
  house: 'Bangunan',
  street: 'Jalan',
  locality: 'Kampung/Dusun',
  district: 'Kecamatan/Kelurahan',
  city: 'Kota/Kabupaten',
  county: 'Kabupaten',
  state: 'Provinsi',
  country: 'Negara',
  postcode: 'Kode pos',
  other: 'Tempat',
}

type FiturPhoton = {
  geometry?: { coordinates?: unknown }
  properties?: {
    osm_id?: number
    osm_type?: string
    type?: string
    name?: string
    street?: string
    housenumber?: string
    postcode?: string
    district?: string
    city?: string
    county?: string
    state?: string
    country?: string
    extent?: unknown
  }
}

/**
 * Petakan GeoJSON Photon menjadi hasil lokasi. Respons yang bukan
 * FeatureCollection dilempar sebagai galat supaya pemanggil jatuh ke
 * cadangan, bukan dianggap "tidak ditemukan".
 */
export function petakanHasilPhoton(data: unknown): HasilLokasi[] {
  const fitur = (data as { features?: unknown } | null)?.features
  if (!Array.isArray(fitur)) throw new Error('Respons Photon tidak valid')
  const hasil: HasilLokasi[] = []
  for (const baris of fitur as FiturPhoton[]) {
    const koordinat = baris?.geometry?.coordinates
    if (!Array.isArray(koordinat) || koordinat.length < 2) continue
    const lng = Number(koordinat[0])
    const lat = Number(koordinat[1])
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue
    const p = baris.properties ?? {}
    const jalan = [p.street?.trim(), p.housenumber?.trim()].filter(Boolean).join(' ')
    const label =
      p.name?.trim() ||
      jalan ||
      p.district?.trim() ||
      p.city?.trim() ||
      p.county?.trim() ||
      (p.type ? (LABEL_JENIS_PHOTON[p.type] ?? p.type) : '') ||
      formatKoordinat(lat, lng)
    const bagian = [jalan, p.district, p.city, p.county, p.state, p.postcode, p.country]
      .map((b) => b?.trim())
      .filter((b): b is string => Boolean(b))
    const subBagian: string[] = []
    for (const b of bagian) {
      if (b.toLowerCase() === label.toLowerCase()) continue
      if (subBagian.some((s) => s.toLowerCase() === b.toLowerCase())) continue
      subBagian.push(b)
    }
    const sub =
      subBagian.slice(0, 4).join(', ') ||
      (p.type ? (LABEL_JENIS_PHOTON[p.type] ?? p.type) : 'Alamat')
    // extent Photon urutannya [barat, utara, timur, selatan].
    const e = Array.isArray(p.extent) && p.extent.length === 4 ? p.extent.map(Number) : null
    hasil.push({
      kunci: `alamat-photon-${p.osm_type ?? 'x'}-${p.osm_id ?? `${lat},${lng}`}`,
      label,
      sub,
      lat,
      lng,
      sumber: 'alamat',
      layanan: 'photon',
      extent: e ? extentValid(e[0], e[3], e[2], e[1]) : undefined,
    })
  }
  return dedupeHasilAlamat(hasil)
}

type BarisNominatim = {
  place_id?: number
  display_name?: string
  name?: string
  lat?: string
  lon?: string
  type?: string
  boundingbox?: string[]
  address?: Record<string, string | undefined>
}

export function petakanHasilAlamat(data: unknown): HasilLokasi[] {
  if (!Array.isArray(data)) return []
  const hasil: HasilLokasi[] = []
  for (const baris of data as BarisNominatim[]) {
    const lat = Number(baris.lat)
    const lng = Number(baris.lon)
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue
    const bagian = (baris.display_name ?? '').split(',').map((b) => b.trim()).filter(Boolean)
    const label = baris.name?.trim() || bagian[0] || formatKoordinat(lat, lng)
    const sisa = bagian.filter((b) => b !== label)
    const sub = sisa.slice(0, 3).join(', ') || baris.type || 'Alamat'
    // boundingbox Nominatim urutannya [selatan, utara, barat, timur].
    const bb = Array.isArray(baris.boundingbox) && baris.boundingbox.length === 4 ? baris.boundingbox.map(Number) : null
    hasil.push({
      kunci: `alamat-${baris.place_id ?? `${lat},${lng}`}`,
      label,
      sub,
      lat,
      lng,
      sumber: 'alamat',
      layanan: 'nominatim',
      extent: bb ? extentValid(bb[2], bb[0], bb[3], bb[1]) : undefined,
    })
  }
  return dedupeHasilAlamat(hasil)
}

type AmbilJson = (url: string, init: { signal: AbortSignal; headers: Record<string, string> }) => Promise<{
  ok: boolean
  status: number
  json: () => Promise<unknown>
}>

async function ambilJson(
  url: string,
  signal: AbortSignal | undefined,
  fetchFn: AmbilJson,
  batasWaktuMs: number,
): Promise<unknown> {
  const kontrol = new AbortController()
  const teruskanBatal = () => kontrol.abort()
  if (signal?.aborted) kontrol.abort()
  else signal?.addEventListener('abort', teruskanBatal, { once: true })
  let waktuHabis = false
  const batas = setTimeout(() => {
    waktuHabis = true
    kontrol.abort()
  }, batasWaktuMs)
  try {
    const res = await fetchFn(url, { signal: kontrol.signal, headers: { Accept: 'application/json' } })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  } catch (err) {
    if (waktuHabis) throw new Error('Kehabisan waktu')
    throw err
  } finally {
    clearTimeout(batas)
    signal?.removeEventListener('abort', teruskanBatal)
  }
}

function dibatalkanPemanggil(err: unknown, signal: AbortSignal | undefined): boolean {
  return Boolean(signal?.aborted) && err instanceof Error && err.name === 'AbortError'
}

/**
 * Cari alamat: Photon dulu; Nominatim hanya bila Photon gagal (jaringan,
 * batas waktu, HTTP galat, respons tidak valid) atau hasilnya kosong.
 * Keduanya tidak pernah dipanggil paralel untuk satu ketikan.
 */
export async function cariAlamat(
  query: string,
  opsi: {
    bias?: BiasLokasi | null
    signal?: AbortSignal
    fetchFn?: AmbilJson
    batasWaktuMs?: number
  } = {},
): Promise<HasilLokasi[]> {
  const fetchFn: AmbilJson = opsi.fetchFn ?? ((url, init) => fetch(url, init))
  const batasWaktuMs = opsi.batasWaktuMs ?? BATAS_WAKTU_CARI_MS
  try {
    const data = await ambilJson(urlCariPhoton(query, opsi.bias), opsi.signal, fetchFn, batasWaktuMs)
    const hasil = petakanHasilPhoton(data)
    if (hasil.length > 0) return hasil
  } catch (err) {
    if (dibatalkanPemanggil(err, opsi.signal)) throw err
    // Photon gagal: lanjut ke cadangan di bawah.
  }
  const dataCadangan = await ambilJson(urlCariAlamat(query), opsi.signal, fetchFn, batasWaktuMs)
  return petakanHasilAlamat(dataCadangan)
}

/** Cache hasil alamat selama sesi, supaya query sama tidak diminta ulang. */
export class CacheCariAlamat {
  private isi = new Map<string, HasilLokasi[]>()

  private kunci(query: string, bias?: BiasLokasi | null): string {
    const titik = biasValid(bias)
    // Bias dibulatkan ~1 km: geser peta sedikit tidak menghanguskan cache,
    // pindah daerah tetap mencari ulang dengan bias baru.
    return `${query.trim().toLowerCase().replace(/\s+/g, ' ')}|${titik.lat.toFixed(2)},${titik.lng.toFixed(2)}`
  }

  ambil(query: string, bias?: BiasLokasi | null): HasilLokasi[] | undefined {
    return this.isi.get(this.kunci(query, bias))
  }

  simpan(query: string, hasil: HasilLokasi[], bias?: BiasLokasi | null): void {
    this.isi.set(this.kunci(query, bias), hasil)
  }
}
