/**
 * Cari lokasi: parser koordinat lokal (desimal, belahan, DMS, UTM 48S) dan
 * pembentukan permintaan geocoding Nominatim OpenStreetMap.
 *
 * Parser murni tanpa jaringan: ketikan yang berbentuk koordinat dikenali
 * seketika, alamat dicari ke Nominatim publik dengan jeda dan cache sesi
 * (lihat hook di CariLokasi.tsx) sesuai kebijakan pemakaian layanan itu.
 */

export type HasilLokasi = {
  kunci: string
  label: string
  sub: string
  lat: number
  lng: number
  sumber: 'koordinat' | 'alamat'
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

// --- UTM zona 48S ----------------------------------------------------------

/** Konversi UTM zona 48S (WGS84) ke lat/lng, deret transversal Mercator standar. */
export function utm48sKeLatLng(easting: number, northing: number): { lat: number; lng: number } {
  const a = 6378137
  const f = 1 / 298.257223563
  const k0 = 0.9996
  const e2 = f * (2 - f)
  const ep2 = e2 / (1 - e2)
  const x = easting - 500000
  const y = northing - 10000000 // belahan selatan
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
    lng: 105 + (lngRad * 180) / Math.PI, // meridian tengah zona 48
  }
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

// --- Nominatim -------------------------------------------------------------

/** Jeda sebelum meminta ke Nominatim publik, sesuai kebijakan pemakaiannya. */
export const JEDA_CARI_ALAMAT_MS = 650
export const MIN_CARI_ALAMAT = 3
export const SUMBER_ALAMAT = '© OpenStreetMap contributors'

/** Kotak pandang sekitar Kabupaten Cianjur: kiri, atas, kanan, bawah. */
export const VIEWBOX_CIANJUR = '106.65,-6.30,107.50,-7.50'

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

/** Alamat hanya dicari untuk teks cukup panjang yang bukan koordinat. */
export function layakCariAlamat(query: string): boolean {
  const bersih = query.trim()
  return bersih.length >= MIN_CARI_ALAMAT && parseKoordinat(bersih) === null
}

type BarisNominatim = {
  place_id?: number
  display_name?: string
  name?: string
  lat?: string
  lon?: string
  type?: string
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
    hasil.push({
      kunci: `alamat-${baris.place_id ?? `${lat},${lng}`}`,
      label,
      sub,
      lat,
      lng,
      sumber: 'alamat',
    })
  }
  return hasil
}

/** Cache hasil alamat selama sesi, supaya query sama tidak diminta ulang. */
export class CacheCariAlamat {
  private isi = new Map<string, HasilLokasi[]>()

  private kunci(query: string): string {
    return query.trim().toLowerCase().replace(/\s+/g, ' ')
  }

  ambil(query: string): HasilLokasi[] | undefined {
    return this.isi.get(this.kunci(query))
  }

  simpan(query: string, hasil: HasilLokasi[]): void {
    this.isi.set(this.kunci(query), hasil)
  }
}
