import { utmKeLatLng } from './cariLokasi'
import type { ModelImpor } from './simulasi'

/**
 * Georeferensi koordinat impor .inp dan gambar latar denah editor simulasi.
 *
 * Modul murni (tanpa Leaflet/React/jaringan) supaya deteksi jenis koordinat,
 * transformasi, dan validasi gambar latar bisa diuji unit. Konversi UTM
 * memakai utmKeLatLng dari cariLokasi.ts (generalisasi konversi zona 48S
 * yang sudah ada), bukan implementasi kedua.
 *
 * Jenis koordinat pada [COORDINATES]/[VERTICES] berkas .inp:
 * - geografis: bujur/lintang derajat, dipakai apa adanya.
 * - utm: easting/northing meter pada satu zona dan belahan.
 * - lokal: koordinat kanvas gambar EPANET tanpa acuan bumi; bentuk layout
 *   dipertahankan, pusat layout ditempel ke titik acuan di peta dengan
 *   skala meter per satuan dan putaran yang bisa diatur.
 */

export type JenisKoordinatImpor = 'geografis' | 'utm' | 'lokal'

export const LABEL_JENIS_KOORDINAT: Record<JenisKoordinatImpor, string> = {
  geografis: 'Bujur/lintang (geografis)',
  utm: 'UTM',
  lokal: 'Lokal kanvas (tanpa acuan bumi)',
}

export type PengaturanGeoreferensi = {
  jenis: JenisKoordinatImpor
  /** Zona UTM 1-60; bawaan 48 untuk wilayah Cianjur. */
  zonaUtm: number
  belahanUtm: 'utara' | 'selatan'
  /** Titik acuan penempelan layout lokal (pusat layout ditempel ke sini). */
  acuanLat: number
  acuanLng: number
  /** Skala layout lokal: meter per satu satuan koordinat berkas. */
  skalaMeterPerSatuan: number
  /** Putaran layout lokal dalam derajat, searah jarum jam. */
  putaranDerajat: number
}

/** Pusat acuan Kabupaten Cianjur, sama dengan tampilan awal peta. */
export const ACUAN_BAWAAN = { lat: -6.82, lng: 107.14 }

export function pengaturanBawaan(
  jenis: JenisKoordinatImpor,
  acuan: { lat: number; lng: number } = ACUAN_BAWAAN,
): PengaturanGeoreferensi {
  return {
    jenis,
    zonaUtm: 48,
    belahanUtm: 'selatan',
    acuanLat: acuan.lat,
    acuanLng: acuan.lng,
    skalaMeterPerSatuan: 1,
    putaranDerajat: 0,
  }
}

/** Semua titik mentah model impor: koordinat node dan titik belok link. */
export function semuaTitikImpor(model: ModelImpor): [number, number][] {
  const titik: [number, number][] = []
  for (const n of model.nodes) if (n.koordinat) titik.push(n.koordinat)
  for (const l of model.links) titik.push(...l.vertices)
  return titik
}

function geografisWajar([x, y]: [number, number]): boolean {
  return x >= -180 && x <= 180 && y >= -90 && y <= 90
}

function utmWajar([x, y]: [number, number]): boolean {
  // Easting UTM yang sah kira-kira 100.000-900.000 m; northing 0-10.000.000 m.
  // Northing kecil (< 100.000) hanya masuk akal sangat dekat khatulistiwa dan
  // lebih mungkin kanvas lokal berskala besar, jadi tidak dianggap UTM.
  return x >= 100000 && x <= 900000 && y >= 100000 && y <= 10000000
}

/**
 * Deteksi jenis koordinat dari seluruh titik berkas. Null bila berkas tidak
 * punya koordinat sama sekali (tidak ada yang bisa ditransformasikan).
 * Hasil deteksi hanya tebakan awal: pengguna bisa mengoreksinya manual di
 * dialog pratinjau, karena kanvas lokal berskala besar bisa menyerupai UTM
 * dan kanvas kecil bisa masuk rentang bujur/lintang.
 */
export function deteksiJenisKoordinat(model: ModelImpor): JenisKoordinatImpor | null {
  const titik = semuaTitikImpor(model)
  if (titik.length === 0) return null
  if (titik.every(geografisWajar)) return 'geografis'
  if (titik.every(utmWajar)) return 'utm'
  return 'lokal'
}

/** Pusat kotak pembatas titik mentah; pusat layout yang ditempel ke acuan. */
export function pusatLayout(titik: [number, number][]): [number, number] {
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const [x, y] of titik) {
    minX = Math.min(minX, x)
    maxX = Math.max(maxX, x)
    minY = Math.min(minY, y)
    maxY = Math.max(maxY, y)
  }
  return [(minX + maxX) / 2, (minY + maxY) / 2]
}

/** Pesan galat pengaturan, atau null bila pengaturan bisa diterapkan. */
export function validasiPengaturan(
  model: ModelImpor,
  p: PengaturanGeoreferensi,
): string | null {
  const titik = semuaTitikImpor(model)
  if (titik.length === 0) return 'Berkas tidak punya koordinat yang bisa ditempatkan di peta.'
  if (p.jenis === 'geografis') {
    if (!titik.every(geografisWajar)) {
      return 'Koordinat berkas di luar rentang bujur/lintang (-180 s.d. 180, -90 s.d. 90), jadi tidak bisa diperlakukan sebagai geografis. Pilih UTM atau lokal.'
    }
    return null
  }
  if (p.jenis === 'utm') {
    if (!Number.isInteger(p.zonaUtm) || p.zonaUtm < 1 || p.zonaUtm > 60) {
      return 'Zona UTM harus bilangan bulat 1 sampai 60.'
    }
    if (!titik.every(([x, y]) => x >= 100000 && x <= 900000 && y >= 0 && y <= 10000000)) {
      return 'Koordinat berkas di luar rentang UTM (easting 100.000-900.000 m, northing 0-10.000.000 m). Periksa jenis koordinatnya.'
    }
    return null
  }
  if (!Number.isFinite(p.acuanLat) || p.acuanLat < -90 || p.acuanLat > 90) {
    return 'Lintang titik acuan harus antara -90 dan 90.'
  }
  if (!Number.isFinite(p.acuanLng) || p.acuanLng < -180 || p.acuanLng > 180) {
    return 'Bujur titik acuan harus antara -180 dan 180.'
  }
  if (!Number.isFinite(p.skalaMeterPerSatuan) || p.skalaMeterPerSatuan <= 0) {
    return 'Skala harus lebih dari 0 meter per satuan.'
  }
  if (!Number.isFinite(p.putaranDerajat)) return 'Putaran harus berupa angka derajat.'
  return null
}

const RADIUS_BUMI_M = 6371000

/**
 * Transformasikan satu titik mentah menjadi [bujur, lintang] menurut
 * pengaturan. `pusat` adalah pusat layout mentah (hanya dipakai lokal).
 * Geografis dikembalikan persis apa adanya.
 */
export function transformasiTitik(
  titik: [number, number],
  p: PengaturanGeoreferensi,
  pusat: [number, number],
): [number, number] {
  if (p.jenis === 'geografis') return [titik[0], titik[1]]
  if (p.jenis === 'utm') {
    const { lat, lng } = utmKeLatLng(titik[0], titik[1], p.zonaUtm, p.belahanUtm)
    return [lng, lat]
  }
  // Lokal: geser relatif terhadap pusat layout, skalakan ke meter, putar
  // searah jarum jam, lalu tempel ke titik acuan. Sumbu y berkas dianggap
  // menghadap utara sebelum diputar, seperti kanvas EPANET.
  const dx = (titik[0] - pusat[0]) * p.skalaMeterPerSatuan
  const dy = (titik[1] - pusat[1]) * p.skalaMeterPerSatuan
  const sudut = (p.putaranDerajat * Math.PI) / 180
  const timurM = dx * Math.cos(sudut) + dy * Math.sin(sudut)
  const utaraM = -dx * Math.sin(sudut) + dy * Math.cos(sudut)
  const lat = p.acuanLat + ((utaraM / RADIUS_BUMI_M) * 180) / Math.PI
  const lng =
    p.acuanLng +
    ((timurM / (RADIUS_BUMI_M * Math.cos((p.acuanLat * Math.PI) / 180))) * 180) / Math.PI
  return [lng, lat]
}

function ringkasPengaturan(p: PengaturanGeoreferensi): string {
  if (p.jenis === 'geografis') return 'koordinat bujur/lintang dipakai apa adanya'
  if (p.jenis === 'utm') {
    return `koordinat UTM zona ${p.zonaUtm}${p.belahanUtm === 'selatan' ? 'S' : 'N'} dikonversi ke bujur/lintang`
  }
  return (
    `koordinat lokal ditempel ke titik acuan ${p.acuanLat.toFixed(6)}, ${p.acuanLng.toFixed(6)} ` +
    `dengan skala ${p.skalaMeterPerSatuan} meter per satuan dan putaran ${p.putaranDerajat} derajat`
  )
}

/**
 * Salinan model impor dengan seluruh koordinat node dan titik belok sudah
 * menjadi bujur/lintang. Model asal tidak diubah. Peringatan lama yang
 * menyatakan koordinat bukan bujur/lintang diganti catatan transformasi;
 * peringatan lain (termasuk presisi kasar geografis) dipertahankan.
 * Melempar Error dengan pesan validasi bila pengaturan tidak sah.
 */
export function terapkanGeoreferensi(model: ModelImpor, p: PengaturanGeoreferensi): ModelImpor {
  const galat = validasiPengaturan(model, p)
  if (galat) throw new Error(galat)
  const pusat = pusatLayout(semuaTitikImpor(model))
  const ubah = (t: [number, number]) => transformasiTitik(t, p, pusat)
  const peringatan = model.peringatan.filter(
    (w) => !w.startsWith('Koordinat pada berkas bukan bujur/lintang'),
  )
  if (p.jenis !== 'geografis') {
    peringatan.push(
      `Posisi jaringan hasil penempatan manual: ${ringkasPengaturan(p)}. ` +
        'Periksa kesesuaiannya dengan peta dasar sebelum menyimpan atau menjadikannya aset; ' +
        'node dan titik belok tetap bisa digeser manual sesudahnya.',
    )
  }
  return {
    ...model,
    nodes: model.nodes.map((n) => ({ ...n, koordinat: n.koordinat ? ubah(n.koordinat) : null })),
    links: model.links.map((l) => ({ ...l, vertices: l.vertices.map(ubah) })),
    peringatan,
    koordinatGeografis: true,
  }
}

// ---------------------------------------------------------------------------
// Gambar latar denah (sesi browser saja)
// ---------------------------------------------------------------------------

/** Batas gambar latar: berkas PNG/JPG paling besar 10 MB. */
export const GAMBAR_LATAR_MAKS_BYTES = 10 * 1024 * 1024
/** Batas dimensi gambar latar: paling besar 8000 x 8000 piksel. */
export const GAMBAR_LATAR_MAKS_PIKSEL = 8000

export type KeadaanGambarLatar = {
  namaFile: string
  /** Object URL sesi browser; tidak pernah dikirim ke server. */
  url: string
  lebarPiksel: number
  tinggiPiksel: number
  pusatLat: number
  pusatLng: number
  /** Lebar gambar di peta dalam meter; tinggi mengikuti rasio aspek. */
  lebarM: number
  /** Putaran gambar dalam derajat, searah jarum jam. */
  putaranDerajat: number
  /** Kepekatan 0-1. */
  transparansi: number
  /** Terkunci: gambar tidak menangkap klik/seret, editor bebas di atasnya. */
  terkunci: boolean
}

/**
 * Validasi berkas gambar latar dari metadata berkas dan dimensinya.
 * Mengembalikan pesan galat Bahasa Indonesia, atau null bila diterima.
 */
export function validasiGambarLatar(
  namaFile: string,
  tipeMime: string,
  ukuranBytes: number,
  lebarPiksel: number,
  tinggiPiksel: number,
): string | null {
  const nama = namaFile.toLowerCase()
  const ekstensiCocok = nama.endsWith('.png') || nama.endsWith('.jpg') || nama.endsWith('.jpeg')
  const mimeCocok = tipeMime === 'image/png' || tipeMime === 'image/jpeg' || tipeMime === ''
  if (!ekstensiCocok || !mimeCocok) {
    return 'Gambar latar harus berkas PNG atau JPG.'
  }
  if (ukuranBytes > GAMBAR_LATAR_MAKS_BYTES) {
    return `Berkas gambar ${(ukuranBytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB melebihi batas 10 MB. Kecilkan atau kompres gambar lalu coba lagi.`
  }
  if (
    !Number.isFinite(lebarPiksel) ||
    !Number.isFinite(tinggiPiksel) ||
    lebarPiksel <= 0 ||
    tinggiPiksel <= 0
  ) {
    return 'Dimensi gambar tidak terbaca; berkas mungkin rusak.'
  }
  if (lebarPiksel > GAMBAR_LATAR_MAKS_PIKSEL || tinggiPiksel > GAMBAR_LATAR_MAKS_PIKSEL) {
    return `Dimensi gambar ${lebarPiksel} x ${tinggiPiksel} piksel melebihi batas ${GAMBAR_LATAR_MAKS_PIKSEL} x ${GAMBAR_LATAR_MAKS_PIKSEL} piksel. Kecilkan gambar lalu coba lagi.`
  }
  return null
}

/** Tinggi gambar di peta (meter) dari lebar dan rasio aspek pikselnya. */
export function tinggiGambarM(g: Pick<KeadaanGambarLatar, 'lebarM' | 'lebarPiksel' | 'tinggiPiksel'>): number {
  return (g.lebarM * g.tinggiPiksel) / g.lebarPiksel
}

/**
 * Ukuran tampil gambar dalam piksel layar pada zoom peta tertentu
 * (Web Mercator): meter per piksel = 156543,03392 x cos(lintang) / 2^zoom.
 */
export function ukuranGambarPikselLayar(
  g: Pick<KeadaanGambarLatar, 'lebarM' | 'lebarPiksel' | 'tinggiPiksel' | 'pusatLat'>,
  zoom: number,
): { lebar: number; tinggi: number } {
  const meterPerPiksel = (156543.03392 * Math.cos((g.pusatLat * Math.PI) / 180)) / 2 ** zoom
  return { lebar: g.lebarM / meterPerPiksel, tinggi: tinggiGambarM(g) / meterPerPiksel }
}
