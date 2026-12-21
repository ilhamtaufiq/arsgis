import { unzipSync } from 'fflate'
import { jarakM } from './simulasi'
import { idBaru, type LinkEditor, type ModelEditor, type NodeEditor } from './editorModel'

/**
 * Impor peta KML/KMZ/GPX menjadi model editor simulasi (/simulasi).
 *
 * Jaringan yang digambar di Google Earth atau direkam GPS langsung menjadi
 * model EPANET yang bisa diedit: garis menjadi pipa, titik diklasifikasikan
 * dari namanya meniru aturan impor KML backend (crates/pipa-import:
 * jenis_titik + diameter_mm dari pola inci), ujung garis di-snap menjadi
 * junction, dan titik yang menempel di tengah garis membelah pipa di titik
 * itu (sambungan T tersambung).
 *
 * Modul ini murni (tanpa Leaflet/React/jaringan) supaya parser dan
 * konversinya bisa diuji unit. XML dibaca parser kecil sendiri karena
 * DOMParser tidak tersedia di test runner Node.
 */

export class PetaTidakValid extends Error {}

/** Batas ukuran berkas unggahan (byte), sama untuk KML/KMZ/GPX. */
export const MAKS_BERKAS_PETA_BYTES = 20 * 1024 * 1024
const MAKS_ENTRI_KMZ = 200
const MAKS_KML_DIBUKA_BYTES = 20 * 1024 * 1024

export type FormatPeta = 'kml' | 'kmz' | 'gpx'

export type KoordinatPeta = { lng: number; lat: number; /** Elevasi meter; null bila absen atau 0. */ elevasiM: number | null }

export type TitikPeta = { nama: string | null; koordinat: KoordinatPeta }
export type GarisPeta = { nama: string | null; coords: KoordinatPeta[] }

export type HasilParsePeta = {
  format: FormatPeta
  titik: TitikPeta[]
  garis: GarisPeta[]
  /** Polygon yang diabaikan (tidak dijadikan pipa). */
  polygonDiabaikan: number
  /** GroundOverlay dan geometri lain yang bukan fitur jaringan. */
  lainDiabaikan: number
  peringatan: string[]
}

export type KategoriTitik = 'reservoir' | 'tangki' | 'sr' | 'pompa' | 'katup' | 'junction'

export const LABEL_KATEGORI: Record<KategoriTitik, string> = {
  reservoir: 'Reservoir',
  tangki: 'Tangki',
  sr: 'SR / hidran (demand)',
  pompa: 'Pompa (jadi junction)',
  katup: 'Katup (jadi junction)',
  junction: 'Junction',
}

export type AsumsiImporPeta = {
  /** Ujung garis/titik dalam jarak ini (meter) dianggap satu node. */
  toleransiSnapM: number
  /** Diameter asumsi (mm) untuk garis yang namanya tidak menyebut diameter. */
  diameterDefaultMm: number
  /** Demand asumsi per titik SR/hidran (L/detik). */
  demandPerSrLps: number
  /** Head reservoir (meter) bila titik sumber tidak punya elevasi. */
  headReservoirDefaultM: number
}

export const ASUMSI_IMPOR_PETA_DEFAULT: AsumsiImporPeta = {
  toleransiSnapM: 10,
  diameterDefaultMm: 50,
  demandPerSrLps: 0.005,
  headReservoirDefaultM: 30,
}

export type LaporanImporPeta = {
  titikPerKategori: Record<KategoriTitik, number>
  jumlahGaris: number
  diameterTerbaca: number
  diameterKosong: number
  /** Penggabungan node karena snapping (titik rangkap + ujung garis menempel). */
  gabunganSnap: number
  /** Pipa yang dibelah karena titik/ujung menempel di tengah segmen. */
  pembelahanT: number
  garisDilewati: number
  peringatan: string[]
}

// ---------------------------------------------------------------------------
// Parser XML kecil (elemen, atribut, teks, CDATA, entitas; namespace dibuang)
// ---------------------------------------------------------------------------

type XmlNode = {
  tag: string
  attrs: Record<string, string>
  children: XmlNode[]
  text: string
}

function decodeEntitas(s: string): string {
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (utuh, isi: string) => {
    if (isi.startsWith('#x') || isi.startsWith('#X')) {
      const n = parseInt(isi.slice(2), 16)
      return Number.isNaN(n) ? utuh : String.fromCodePoint(n)
    }
    if (isi.startsWith('#')) {
      const n = parseInt(isi.slice(1), 10)
      return Number.isNaN(n) ? utuh : String.fromCodePoint(n)
    }
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[isi] ?? utuh
  })
}

function parseXml(teks: string, formatLabel: string): XmlNode {
  const akar: XmlNode = { tag: '#akar', attrs: {}, children: [], text: '' }
  const tumpukan: XmlNode[] = [akar]
  let i = 0
  const gagal = (pesan: string): never => {
    throw new PetaTidakValid(`Berkas ${formatLabel} tidak valid: ${pesan}. Periksa berkasnya, lalu coba lagi.`)
  }
  while (i < teks.length) {
    const buka = teks.indexOf('<', i)
    if (buka === -1) {
      tumpukan[tumpukan.length - 1].text += decodeEntitas(teks.slice(i))
      break
    }
    if (buka > i) tumpukan[tumpukan.length - 1].text += decodeEntitas(teks.slice(i, buka))
    if (teks.startsWith('<!--', buka)) {
      const akhir = teks.indexOf('-->', buka + 4)
      if (akhir === -1) gagal('komentar XML tidak ditutup')
      i = akhir + 3
      continue
    }
    if (teks.startsWith('<![CDATA[', buka)) {
      const akhir = teks.indexOf(']]>', buka + 9)
      if (akhir === -1) gagal('CDATA tidak ditutup')
      tumpukan[tumpukan.length - 1].text += teks.slice(buka + 9, akhir)
      i = akhir + 3
      continue
    }
    if (teks.startsWith('<?', buka) || teks.startsWith('<!', buka)) {
      const akhir = teks.indexOf('>', buka + 2)
      if (akhir === -1) gagal('deklarasi XML tidak ditutup')
      i = akhir + 1
      continue
    }
    const tutup = teks.indexOf('>', buka + 1)
    if (tutup === -1) gagal('tag tidak ditutup')
    const isiTag = teks.slice(buka + 1, tutup)
    i = tutup + 1
    if (isiTag.startsWith('/')) {
      const nama = isiTag.slice(1).trim().split(':').pop() ?? ''
      const node = tumpukan.pop()
      if (!node || node.tag !== nama || tumpukan.length === 0) gagal(`tag penutup </${nama}> tidak cocok`)
      continue
    }
    const mandiri = isiTag.endsWith('/')
    const badan = mandiri ? isiTag.slice(0, -1) : isiTag
    const spasi = badan.search(/\s/)
    const namaMentah = spasi === -1 ? badan : badan.slice(0, spasi)
    const tag = namaMentah.split(':').pop() ?? namaMentah
    if (!tag) gagal('tag tanpa nama')
    const attrs: Record<string, string> = {}
    if (spasi !== -1) {
      const pola = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
      let m: RegExpExecArray | null
      while ((m = pola.exec(badan.slice(spasi))) !== null) {
        attrs[m[1].split(':').pop() ?? m[1]] = decodeEntitas(m[2] ?? m[3] ?? '')
      }
    }
    const node: XmlNode = { tag, attrs, children: [], text: '' }
    tumpukan[tumpukan.length - 1].children.push(node)
    if (!mandiri) tumpukan.push(node)
  }
  if (tumpukan.length !== 1) gagal('ada tag yang tidak ditutup')
  const root = akar.children[0]
  if (!root) gagal('berkas kosong')
  return root
}

function anak(node: XmlNode, tag: string): XmlNode[] {
  return node.children.filter((c) => c.tag === tag)
}

function anakPertama(node: XmlNode, tag: string): XmlNode | null {
  return node.children.find((c) => c.tag === tag) ?? null
}

function keturunan(node: XmlNode, tag: string, hasil: XmlNode[] = []): XmlNode[] {
  for (const c of node.children) {
    if (c.tag === tag) hasil.push(c)
    keturunan(c, tag, hasil)
  }
  return hasil
}

function teksAnak(node: XmlNode, tag: string): string | null {
  const t = anakPertama(node, tag)?.text.trim()
  return t ? t : null
}

function elevasiValid(v: number | undefined): number | null {
  // Alt 0 pada KML Google Earth berarti tidak diisi, bukan permukaan laut.
  return v !== undefined && Number.isFinite(v) && v !== 0 ? v : null
}

function koordinatValid(lng: number, lat: number): boolean {
  return Number.isFinite(lng) && Number.isFinite(lat) && lng >= -180 && lng <= 180 && lat >= -90 && lat <= 90
}

// ---------------------------------------------------------------------------
// KML / KMZ
// ---------------------------------------------------------------------------

function parseKoordinatKml(raw: string): KoordinatPeta[] {
  const hasil: KoordinatPeta[] = []
  for (const tuple of raw.trim().split(/\s+/)) {
    if (!tuple) continue
    const [lngS, latS, altS] = tuple.split(',')
    const lng = Number(lngS)
    const lat = Number(latS)
    if (!koordinatValid(lng, lat)) continue
    hasil.push({ lng, lat, elevasiM: elevasiValid(altS === undefined ? undefined : Number(altS)) })
  }
  return hasil
}

export function parseKml(teks: string): HasilParsePeta {
  const root = parseXml(teks, 'KML')
  if (root.tag !== 'kml') {
    throw new PetaTidakValid('Berkas ini bukan KML (elemen akarnya bukan <kml>). Pilih berkas .kml/.kmz hasil Google Earth atau .gpx dari GPS.')
  }
  const hasil: HasilParsePeta = {
    format: 'kml',
    titik: [],
    garis: [],
    polygonDiabaikan: 0,
    lainDiabaikan: keturunan(root, 'GroundOverlay').length,
    peringatan: [],
  }
  let titikRusak = 0
  let garisRusak = 0

  for (const placemark of keturunan(root, 'Placemark')) {
    const nama = teksAnak(placemark, 'name')
    // Geometri di dalam Placemark ini, termasuk yang dibungkus MultiGeometry.
    const geometri: XmlNode[] = []
    const kumpulkan = (node: XmlNode) => {
      for (const c of node.children) {
        if (c.tag === 'Placemark') continue
        if (['Point', 'LineString', 'Polygon', 'Track', 'MultiTrack'].includes(c.tag)) geometri.push(c)
        else kumpulkan(c)
      }
    }
    kumpulkan(placemark)
    if (geometri.length === 0) {
      hasil.lainDiabaikan++
      continue
    }
    for (const g of geometri) {
      if (g.tag === 'Polygon') {
        hasil.polygonDiabaikan++
        continue
      }
      if (g.tag === 'Point') {
        const coords = parseKoordinatKml(anakPertama(g, 'coordinates')?.text ?? '')
        if (coords.length !== 1) {
          titikRusak++
          continue
        }
        hasil.titik.push({ nama, koordinat: coords[0] })
        continue
      }
      // LineString, gx:Track, gx:MultiTrack.
      const ruas: KoordinatPeta[][] = []
      if (g.tag === 'LineString') {
        ruas.push(parseKoordinatKml(anakPertama(g, 'coordinates')?.text ?? ''))
      } else {
        const tracks = g.tag === 'Track' ? [g] : anak(g, 'Track')
        for (const track of tracks) {
          const coords: KoordinatPeta[] = []
          for (const c of anak(track, 'coord')) {
            const [lngS, latS, altS] = c.text.trim().split(/\s+/)
            const lng = Number(lngS)
            const lat = Number(latS)
            if (koordinatValid(lng, lat)) {
              coords.push({ lng, lat, elevasiM: elevasiValid(altS === undefined ? undefined : Number(altS)) })
            }
          }
          ruas.push(coords)
        }
      }
      for (const coords of ruas) {
        if (coords.length < 2) {
          garisRusak++
          continue
        }
        hasil.garis.push({ nama, coords })
      }
    }
  }
  if (titikRusak > 0) hasil.peringatan.push(`${titikRusak} titik tanpa koordinat bujur/lintang yang valid dilewati.`)
  if (garisRusak > 0) hasil.peringatan.push(`${garisRusak} garis kurang dari 2 titik valid dilewati.`)
  if (hasil.titik.length === 0 && hasil.garis.length === 0) {
    throw new PetaTidakValid('Berkas KML tidak berisi titik atau garis jaringan. Gambar pipa sebagai garis (path) dan sumber/SR sebagai titik di Google Earth, lalu ekspor lagi.')
  }
  return hasil
}

/** Buka KMZ (zip) dan parse doc.kml di dalamnya, meniru aturan backend. */
export function parseKmz(bytes: Uint8Array): HasilParsePeta {
  if (bytes.length > MAKS_BERKAS_PETA_BYTES) {
    throw new PetaTidakValid(`Berkas KMZ melebihi ${MAKS_BERKAS_PETA_BYTES / (1024 * 1024)} MB. Kecilkan peta atau bagi menjadi beberapa berkas.`)
  }
  let jumlahEntri = 0
  let totalKml = 0
  let isi: Record<string, Uint8Array>
  try {
    isi = unzipSync(bytes, {
      filter: (f) => {
        jumlahEntri++
        if (jumlahEntri > MAKS_ENTRI_KMZ) {
          throw new PetaTidakValid(`KMZ berisi lebih dari ${MAKS_ENTRI_KMZ} berkas di dalamnya. Ekspor ulang peta dari Google Earth sebagai satu KMZ jaringan.`)
        }
        const kml = !f.name.endsWith('/') && f.name.toLowerCase().endsWith('.kml')
        if (kml) {
          totalKml += f.originalSize
          if (totalKml > MAKS_KML_DIBUKA_BYTES) {
            throw new PetaTidakValid(`Isi KML di dalam KMZ melebihi ${MAKS_KML_DIBUKA_BYTES / (1024 * 1024)} MB setelah dibuka. Kecilkan peta atau bagi menjadi beberapa berkas.`)
          }
        }
        return kml
      },
    })
  } catch (e) {
    if (e instanceof PetaTidakValid) throw e
    throw new PetaTidakValid('Berkas KMZ tidak bisa dibuka (bukan zip yang valid atau rusak). Ekspor ulang dari Google Earth, lalu coba lagi.')
  }
  const namaKml = Object.keys(isi)
  const dipilih =
    namaKml.find((n) => n.toLowerCase() === 'doc.kml') ?? namaKml[0]
  if (!dipilih) {
    throw new PetaTidakValid('KMZ tidak berisi berkas .kml di dalamnya. Ekspor peta dari Google Earth sebagai KMZ, atau unggah berkas .kml-nya langsung.')
  }
  let teks: string
  try {
    teks = new TextDecoder('utf-8', { fatal: true }).decode(isi[dipilih])
  } catch {
    throw new PetaTidakValid('Isi KML di dalam KMZ bukan teks UTF-8. Ekspor ulang peta dari Google Earth.')
  }
  return { ...parseKml(teks), format: 'kmz' }
}

// ---------------------------------------------------------------------------
// GPX
// ---------------------------------------------------------------------------

function titikGpx(node: XmlNode): KoordinatPeta | null {
  const lat = Number(node.attrs.lat)
  const lng = Number(node.attrs.lon)
  if (!koordinatValid(lng, lat)) return null
  const ele = teksAnak(node, 'ele')
  return { lng, lat, elevasiM: elevasiValid(ele === null ? undefined : Number(ele)) }
}

export function parseGpx(teks: string): HasilParsePeta {
  const root = parseXml(teks, 'GPX')
  if (root.tag !== 'gpx') {
    throw new PetaTidakValid('Berkas ini bukan GPX (elemen akarnya bukan <gpx>). Pilih berkas .gpx dari aplikasi GPS, atau .kml/.kmz dari Google Earth.')
  }
  const hasil: HasilParsePeta = { format: 'gpx', titik: [], garis: [], polygonDiabaikan: 0, lainDiabaikan: 0, peringatan: [] }
  let rusak = 0
  for (const wpt of anak(root, 'wpt')) {
    const k = titikGpx(wpt)
    if (!k) {
      rusak++
      continue
    }
    hasil.titik.push({ nama: teksAnak(wpt, 'name'), koordinat: k })
  }
  const ruasDari = (induk: XmlNode, tagSeg: string, tagTitik: string, nama: string | null) => {
    for (const seg of anak(induk, tagSeg)) {
      const coords: KoordinatPeta[] = []
      for (const p of anak(seg, tagTitik)) {
        const k = titikGpx(p)
        if (k) coords.push(k)
      }
      if (coords.length >= 2) hasil.garis.push({ nama, coords })
      else rusak++
    }
  }
  for (const trk of anak(root, 'trk')) ruasDari(trk, 'trkseg', 'trkpt', teksAnak(trk, 'name'))
  for (const rte of anak(root, 'rte')) {
    const coords: KoordinatPeta[] = []
    for (const p of anak(rte, 'rtept')) {
      const k = titikGpx(p)
      if (k) coords.push(k)
    }
    if (coords.length >= 2) hasil.garis.push({ nama: teksAnak(rte, 'name'), coords })
    else rusak++
  }
  if (rusak > 0) hasil.peringatan.push(`${rusak} titik/ruas GPX tanpa koordinat valid dilewati.`)
  if (hasil.titik.length === 0 && hasil.garis.length === 0) {
    throw new PetaTidakValid('Berkas GPX tidak berisi waypoint atau track. Rekam jalur pipa sebagai track dan tandai sumber/SR sebagai waypoint, lalu ekspor lagi.')
  }
  return hasil
}

/** Deteksi format dari ekstensi (dan awalan zip untuk KMZ) lalu parse. */
export function parseBerkasPeta(namaFile: string, bytes: Uint8Array): HasilParsePeta {
  if (bytes.length === 0) throw new PetaTidakValid('Berkas kosong. Pilih berkas .kml, .kmz, atau .gpx yang berisi jaringan.')
  if (bytes.length > MAKS_BERKAS_PETA_BYTES) {
    throw new PetaTidakValid(`Berkas melebihi ${MAKS_BERKAS_PETA_BYTES / (1024 * 1024)} MB. Kecilkan peta atau bagi menjadi beberapa berkas.`)
  }
  const ekstensi = namaFile.toLowerCase().split('.').pop() ?? ''
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04
  if (ekstensi === 'kmz' || zip) return parseKmz(bytes)
  if (ekstensi !== 'kml' && ekstensi !== 'gpx') {
    throw new PetaTidakValid('Format berkas tidak dikenal. Pilih berkas .kml/.kmz dari Google Earth atau .gpx dari aplikasi GPS.')
  }
  let teks: string
  try {
    teks = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new PetaTidakValid('Berkas bukan teks UTF-8. Ekspor ulang peta dari Google Earth/aplikasi GPS.')
  }
  return ekstensi === 'kml' ? parseKml(teks) : parseGpx(teks)
}

// ---------------------------------------------------------------------------
// Klasifikasi titik dan diameter dari nama (cermin aturan backend)
// ---------------------------------------------------------------------------

/**
 * Kategori titik dari kata kunci nama, meniru jenis_titik di
 * crates/pipa-import (urutan aturan sama) lalu dipetakan ke elemen EPANET:
 * bronkaptering/intake/mata air/sumur bor menjadi reservoir, menara/BPT menjadi
 * tangki, SR/hidran menjadi junction ber-demand, pompa/katup menjadi
 * junction bertanda (di EPANET keduanya link).
 */
export function kategoriTitik(nama: string | null): KategoriTitik {
  if (!nama) return 'junction'
  const upper = nama.toUpperCase()
  const words = upper.split(/[^A-Z0-9]+/).filter(Boolean)
  const awalan = (p: string) => words.some((w) => w.startsWith(p))
  const ada = (k: string) => words.includes(k)
  const berurutan = (a: string, b: string) => words.some((w, i) => w === a && words[i + 1] === b)
  if (awalan('BRONCAP') || awalan('BRONKAP')) return 'reservoir'
  if (upper.includes('VALVE') || ada('KATUP')) return 'katup'
  if (upper.includes('RESERVOIR') || ada('RV') || ada('INTAKE')) return 'reservoir'
  if (awalan('TAPPING')) return 'junction'
  // Frasa "sumur bor" dan pola SB adalah sumber, sama seperti backend;
  // pola SB tidak menang atas SR/pompa yang eksplisit.
  if (berurutan('SUMUR', 'BOR')) return 'reservoir'
  if (words.some((w) => w === 'SB' || /^SB\d+$/.test(w)) && !ada('SR') && !ada('POMPA') && !ada('PUMP')) return 'reservoir'
  if (ada('SR')) return 'sr'
  if (ada('SUMUR')) return 'reservoir'
  if (berurutan('MATA', 'AIR')) return 'reservoir'
  if (ada('BPT') || berurutan('BAK', 'TEKAN') || berurutan('BAK', 'PENAHAN')) return 'tangki'
  if (berurutan('KRAN', 'UMUM') || ada('HIDRAN') || ada('HU')) return 'sr'
  if (awalan('MENARA') || ada('TANGKI') || ada('TANDON')) return 'tangki'
  if (ada('POMPA') || ada('PUMP')) return 'pompa'
  if (ada('RUMAH')) return 'sr'
  return 'junction'
}

/** Diameter mm dari pola `<angka> IN` di nama, sama persis dengan backend. */
export function diameterDariNama(nama: string | null): number | null {
  if (!nama) return null
  const tokens = nama.split(/\s+/)
  for (let i = 1; i < tokens.length; i++) {
    if (tokens[i].toLowerCase() !== 'in') continue
    const inci = Number(tokens[i - 1].replace(',', '.'))
    if (!Number.isFinite(inci)) continue
    const mm = Math.round(inci * 25.4)
    if (mm > 0) return mm
  }
  return null
}

// ---------------------------------------------------------------------------
// Konversi ke model editor (snapping + pembelahan sambungan T)
// ---------------------------------------------------------------------------

const PRIORITAS: Record<KategoriTitik, number> = {
  reservoir: 5,
  tangki: 4,
  sr: 3,
  pompa: 2,
  katup: 2,
  junction: 1,
}

type NodeKerja = { node: NodeEditor; kategori: KategoriTitik }

type GarisKerja = {
  nama: string | null
  diameterMm: number | null
  coords: KoordinatPeta[]
  dari: string
  ke: string
}

/** Jarak meter titik ke segmen + titik proyeksinya, di bidang lokal segmen. */
function proyeksiSegmen(
  p: KoordinatPeta,
  a: KoordinatPeta,
  b: KoordinatPeta,
): { jarakM: number; t: number; titik: KoordinatPeta } {
  const kx = 111320 * Math.cos((a.lat * Math.PI) / 180)
  const ky = 110540
  const bx = (b.lng - a.lng) * kx
  const by = (b.lat - a.lat) * ky
  const px = (p.lng - a.lng) * kx
  const py = (p.lat - a.lat) * ky
  const len2 = bx * bx + by * by
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, (px * bx + py * by) / len2))
  const dx = px - t * bx
  const dy = py - t * by
  return {
    jarakM: Math.hypot(dx, dy),
    t,
    titik: { lng: a.lng + (b.lng - a.lng) * t, lat: a.lat + (b.lat - a.lat) * t, elevasiM: p.elevasiM },
  }
}

function nodeDariKategori(
  kategori: KategoriTitik,
  nama: string | null,
  k: KoordinatPeta,
  asumsi: AsumsiImporPeta,
  idTerpakai: Set<string>,
): NodeEditor {
  const awalan = kategori === 'reservoir' ? 'R' : kategori === 'tangki' ? 'T' : 'J'
  const id = idBaru(idTerpakai, awalan)
  idTerpakai.add(id)
  return {
    id,
    nama: nama ?? undefined,
    jenis: kategori === 'reservoir' ? 'reservoir' : kategori === 'tangki' ? 'tank' : 'junction',
    lat: k.lat,
    lng: k.lng,
    elevasiM: kategori === 'reservoir' ? 0 : (k.elevasiM ?? 0),
    demandLps: kategori === 'sr' ? asumsi.demandPerSrLps : 0,
    headM: kategori === 'reservoir' ? (k.elevasiM ?? asumsi.headReservoirDefaultM) : 30,
    tank:
      kategori === 'tangki'
        ? { levelAwalM: 2, levelMinM: 0.5, levelMaksM: 3, diameterM: 5 }
        : null,
  }
}

/**
 * Ubah hasil parse peta menjadi model editor. `idTerpakai` berisi ID model
 * yang sudah ada bila hasil impor ditambahkan ke model sekarang, supaya ID
 * baru tidak bentrok.
 */
export function konversiPetaKeModel(
  parse: HasilParsePeta,
  asumsi: AsumsiImporPeta,
  idTerpakaiAwal: Iterable<string> = [],
): { model: ModelEditor; laporan: LaporanImporPeta } {
  const tol = Math.max(0, asumsi.toleransiSnapM)
  const idNode = new Set(idTerpakaiAwal)
  const laporan: LaporanImporPeta = {
    titikPerKategori: { reservoir: 0, tangki: 0, sr: 0, pompa: 0, katup: 0, junction: 0 },
    jumlahGaris: parse.garis.length,
    diameterTerbaca: 0,
    diameterKosong: 0,
    gabunganSnap: 0,
    pembelahanT: 0,
    garisDilewati: 0,
    peringatan: [...parse.peringatan],
  }
  if (parse.polygonDiabaikan > 0) {
    laporan.peringatan.push(`${parse.polygonDiabaikan} polygon diabaikan; polygon tidak dijadikan pipa. Gambar jaringan sebagai garis (path).`)
  }
  if (parse.lainDiabaikan > 0) {
    laporan.peringatan.push(`${parse.lainDiabaikan} elemen bukan jaringan (mis. gambar overlay/placemark tanpa geometri) diabaikan.`)
  }

  // 1. Titik menjadi node; titik yang berdekatan dalam toleransi digabung.
  const nodes: NodeKerja[] = []
  const namaPompaKatup: string[] = []
  for (const titik of parse.titik) {
    const kategori = kategoriTitik(titik.nama)
    laporan.titikPerKategori[kategori]++
    if ((kategori === 'pompa' || kategori === 'katup') && titik.nama) namaPompaKatup.push(titik.nama)
    const dekat = nodes
      .map((n) => ({ n, d: jarakM([titik.koordinat.lng, titik.koordinat.lat], [n.node.lng, n.node.lat]) }))
      .filter((x) => x.d <= tol)
      .sort((a, b) => a.d - b.d)[0]?.n
    if (dekat) {
      laporan.gabunganSnap++
      if (PRIORITAS[kategori] > PRIORITAS[dekat.kategori]) {
        const pengganti = nodeDariKategori(kategori, titik.nama, titik.koordinat, asumsi, new Set())
        dekat.node = { ...pengganti, id: dekat.node.id, lat: dekat.node.lat, lng: dekat.node.lng }
        dekat.kategori = kategori
      } else if (kategori === 'sr' && dekat.kategori === 'sr') {
        dekat.node = { ...dekat.node, demandLps: dekat.node.demandLps + asumsi.demandPerSrLps }
      }
      continue
    }
    nodes.push({ node: nodeDariKategori(kategori, titik.nama, titik.koordinat, asumsi, idNode), kategori })
  }
  if (namaPompaKatup.length > 0) {
    laporan.peringatan.push(
      `${namaPompaKatup.length} titik pompa/katup (${namaPompaKatup.slice(0, 3).join(', ')}${namaPompaKatup.length > 3 ? ', …' : ''}) menjadi junction bertanda nama aslinya, karena di EPANET pompa dan katup adalah link antar node. Ubah manual di editor: hapus junction itu bila perlu, lalu gambar pompa/katup antara dua node.`,
    )
  }

  // 2. Ujung garis di-snap ke node terdekat; yang jauh menjadi junction baru.
  const nodeUntukUjung = (k: KoordinatPeta): { id: string; lng: number; lat: number } => {
    const dekat = nodes
      .map((n) => ({ n, d: jarakM([k.lng, k.lat], [n.node.lng, n.node.lat]) }))
      .filter((x) => x.d <= tol)
      .sort((a, b) => a.d - b.d)[0]?.n
    if (dekat) {
      laporan.gabunganSnap++
      return { id: dekat.node.id, lng: dekat.node.lng, lat: dekat.node.lat }
    }
    const node = nodeDariKategori('junction', null, k, asumsi, idNode)
    nodes.push({ node, kategori: 'junction' })
    return { id: node.id, lng: node.lng, lat: node.lat }
  }

  const garisKerja: GarisKerja[] = []
  for (const garis of parse.garis) {
    const diameterMm = diameterDariNama(garis.nama)
    if (diameterMm === null) laporan.diameterKosong++
    else laporan.diameterTerbaca++
    const coords = garis.coords.filter(
      (c, i) => i === 0 || jarakM([c.lng, c.lat], [garis.coords[i - 1].lng, garis.coords[i - 1].lat]) > 0.1,
    )
    if (coords.length < 2) {
      laporan.garisDilewati++
      continue
    }
    const awal = nodeUntukUjung(coords[0])
    const akhir = nodeUntukUjung(coords[coords.length - 1])
    const panjang = coords.reduce(
      (s, c, i) => (i === 0 ? s : s + jarakM([coords[i - 1].lng, coords[i - 1].lat], [c.lng, c.lat])),
      0,
    )
    if (awal.id === akhir.id || panjang < 1) {
      laporan.garisDilewati++
      continue
    }
    const coordsSnap = coords.map((c, i) =>
      i === 0
        ? { ...c, lng: awal.lng, lat: awal.lat }
        : i === coords.length - 1
          ? { ...c, lng: akhir.lng, lat: akhir.lat }
          : c,
    )
    garisKerja.push({ nama: garis.nama, diameterMm, coords: coordsSnap, dari: awal.id, ke: akhir.id })
  }
  if (laporan.garisDilewati > 0) {
    laporan.peringatan.push(
      `${laporan.garisDilewati} garis dilewati karena kedua ujungnya menjadi node yang sama setelah snapping atau panjangnya di bawah 1 meter.`,
    )
  }

  // 3. Sambungan T: node yang menempel di tengah segmen membelah pipa.
  for (const { node } of [...nodes]) {
    const titikNode: KoordinatPeta = { lng: node.lng, lat: node.lat, elevasiM: null }
    let i = 0
    while (i < garisKerja.length) {
      const g = garisKerja[i]
      if (g.dari === node.id || g.ke === node.id) {
        i++
        continue
      }
      // Titik yang menempel tepat di titik belok interior membelah di situ.
      const idxBelok = g.coords.findIndex(
        (c, idx) =>
          idx > 0 &&
          idx < g.coords.length - 1 &&
          jarakM([node.lng, node.lat], [c.lng, c.lat]) <= tol,
      )
      if (idxBelok !== -1) {
        const titikBelah: KoordinatPeta = { lng: node.lng, lat: node.lat, elevasiM: null }
        garisKerja.splice(
          i,
          1,
          { ...g, coords: [...g.coords.slice(0, idxBelok), titikBelah], ke: node.id },
          { ...g, coords: [titikBelah, ...g.coords.slice(idxBelok + 1)], dari: node.id },
        )
        laporan.pembelahanT++
        i += 2
        continue
      }
      let terbaik: { seg: number; t: number; titik: KoordinatPeta } | null = null
      for (let s = 1; s < g.coords.length; s++) {
        const a = g.coords[s - 1]
        const b = g.coords[s]
        const p = proyeksiSegmen(titikNode, a, b)
        if (p.jarakM > tol) continue
        // Proyeksi yang menempel ke ujung segmen bukan sambungan T.
        const keA = jarakM([p.titik.lng, p.titik.lat], [a.lng, a.lat])
        const keB = jarakM([p.titik.lng, p.titik.lat], [b.lng, b.lat])
        if (keA <= tol || keB <= tol) continue
        if (!terbaik) terbaik = { seg: s, t: p.t, titik: p.titik }
      }
      if (!terbaik) {
        i++
        continue
      }
      const titikBelah: KoordinatPeta = { lng: node.lng, lat: node.lat, elevasiM: null }
      const kiri: GarisKerja = {
        ...g,
        coords: [...g.coords.slice(0, terbaik.seg), titikBelah],
        ke: node.id,
      }
      const kanan: GarisKerja = {
        ...g,
        coords: [titikBelah, ...g.coords.slice(terbaik.seg)],
        dari: node.id,
      }
      garisKerja.splice(i, 1, kiri, kanan)
      laporan.pembelahanT++
      i += 2
    }
  }

  // 4. Garis kerja menjadi link pipa.
  const idLink = new Set(idTerpakaiAwal)
  const links: LinkEditor[] = garisKerja.map((g) => {
    const id = idBaru(idLink, 'P')
    idLink.add(id)
    return {
      id,
      nama: g.nama ?? undefined,
      jenis: 'pipa' as const,
      dari: g.dari,
      ke: g.ke,
      vertices: g.coords.slice(1, -1).map((c) => [c.lng, c.lat] as [number, number]),
      panjangManualM: null,
      diameterMm: g.diameterMm ?? asumsi.diameterDefaultMm,
      kekasaranC: 130,
      status: 'buka' as const,
      pompa: null,
      katup: null,
    }
  })

  return { model: { nodes: nodes.map((n) => n.node), links }, laporan }
}
