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

/** Zoom minimum label kampung tampil di peta jalan. */
export const ZOOM_LABEL_KAMPUNG = 14

/**
 * Di satelit Esri label referensi Esri sudah tampil, jadi label kampung
 * RBI mulai satu zoom lebih dekat dan jumlahnya separuh peta jalan,
 * supaya nama tempat tidak diduplikasi dan citra tidak tertutup pil.
 */
export const ZOOM_LABEL_KAMPUNG_SATELIT = 15

export type PetaDasarLabel = 'peta' | 'satelit-esri'

/** Batas jumlah label menurut zoom dan peta dasar, sebelum declutter. */
export function batasLabelKampung(zoom: number, petaDasar: PetaDasarLabel = 'peta'): number {
  const zoomMin = petaDasar === 'satelit-esri' ? ZOOM_LABEL_KAMPUNG_SATELIT : ZOOM_LABEL_KAMPUNG
  if (zoom < zoomMin) return 0
  const dasar = zoom >= 17 ? 110 : zoom === 16 ? 80 : zoom === 15 ? 56 : 36
  return petaDasar === 'satelit-esri' ? Math.ceil(dasar / 2) : dasar
}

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

/** Keterangan hasil pencarian kampung: pembeda desa dan kecamatan selalu terbaca. */
export function keteranganKampung(kampung: KampungToponimi): string {
  return `Desa ${kampung.desa} · Kec. ${kampung.kecamatan}`
}

/** Benar bila ada kampung yang namanya persis atau berawalan kueri. */
export function adaKampungPersis(hasil: KampungToponimi[], query: string): boolean {
  const term = normal(query)
  return term.length >= 2 && hasil.some((k) => normal(k.nama).startsWith(term))
}

export type BboxLabel = { west: number; south: number; east: number; north: number }

export type OpsiLabelKampung = {
  petaDasar?: PetaDasarLabel
  /** Ukuran area peta dalam piksel; bawaan ditaksir dari zoom dan bbox. */
  lebarPx?: number
  tinggiPx?: number
  /** Batas keras tambahan; bawaan mengikuti zoom dan peta dasar. */
  batas?: number
}

/**
 * Nama tempat kegiatan yang bukan permukiman (dealer, gedung, sekolah,
 * dan sejenisnya) ikut terbawa dataset toponimi. Untuk label peta nama
 * seperti itu diturunkan prioritasnya, bukan dihapus dari pencarian
 * atau pilihan dusun.
 */
const KATA_BUKAN_PERMUKIMAN =
  /^(dealer|gedung|komplek|kompleks|sekolah|kantor|pasar|hotel|restoran|rumah sakit|puskesmas|masjid|gereja|bank|spbu|terminal|stasiun)\b/

function penaltiLabel(nama: string): number {
  return KATA_BUKAN_PERMUKIMAN.test(normal(nama)) ? 1 : 0
}

type KotakLabel = { kiri: number; atas: number; kanan: number; bawah: number }

function kotakLabel(x: number, y: number, nama: string): KotakLabel {
  // Taksiran lebar teks 10,5px semibold; diberi bantalan antarlabel.
  const lebar = Math.min(170, 14 + nama.length * 5.6)
  const tinggi = 15
  return { kiri: x - lebar / 2 - 3, kanan: x + lebar / 2 + 3, atas: y - tinggi / 2 - 2, bawah: y + tinggi / 2 + 2 }
}

function bertumpuk(a: KotakLabel, b: KotakLabel): boolean {
  return a.kiri < b.kanan && a.kanan > b.kiri && a.atas < b.bawah && a.bawah > b.atas
}

/**
 * Label kampung di dalam bbox, sudah di-declutter: jumlah dibatasi
 * menurut zoom dan peta dasar, kandidat diprioritaskan tersebar merata
 * (satu wakil terdekat pusat tiap sel grid lebih dulu, nama permukiman
 * sebelum nama tempat kegiatan), lalu label yang kotaknya bertumpuk
 * dengan label terpilih dilewati. Hasilnya label tidak saling menutupi
 * walau titik kampungnya rapat seperti di Kota Cianjur.
 */
export function kampungDiBbox(
  dataset: DesaToponimi[],
  bbox: BboxLabel,
  zoom: number,
  opsi: OpsiLabelKampung = {},
): KampungToponimi[] {
  const petaDasar = opsi.petaDasar ?? 'peta'
  const batas = Math.min(opsi.batas ?? Number.POSITIVE_INFINITY, batasLabelKampung(zoom, petaDasar))
  if (batas <= 0) return []
  const rentangLon = Math.max(bbox.east - bbox.west, 1e-9)
  const rentangLat = Math.max(bbox.north - bbox.south, 1e-9)
  // Piksel per derajat bujur pada zoom ini (dunia 256 * 2^zoom piksel).
  const pxPerDerajat = (256 * 2 ** zoom) / 360
  const lebarPx = opsi.lebarPx && opsi.lebarPx > 0 ? opsi.lebarPx : rentangLon * pxPerDerajat
  const tinggiPx = opsi.tinggiPx && opsi.tinggiPx > 0 ? opsi.tinggiPx : rentangLat * pxPerDerajat

  type Kandidat = {
    kampung: KampungToponimi
    x: number
    y: number
    sel: number
    peringkatSel: number
    penalti: number
  }
  const kandidat: Kandidat[] = []
  for (const desa of dataset) {
    for (const kampung of desa.kampung) {
      if (kampung.lon < bbox.west || kampung.lon > bbox.east || kampung.lat < bbox.south || kampung.lat > bbox.north) {
        continue
      }
      kandidat.push({
        kampung,
        x: ((kampung.lon - bbox.west) / rentangLon) * lebarPx,
        y: ((bbox.north - kampung.lat) / rentangLat) * tinggiPx,
        sel: 0,
        peringkatSel: 0,
        penalti: penaltiLabel(kampung.nama),
      })
    }
  }
  if (kandidat.length === 0) return []

  // Grid sebaran: kira-kira satu sel per label yang diizinkan.
  const aspek = Math.max(lebarPx, 1) / Math.max(tinggiPx, 1)
  const kolom = Math.max(1, Math.round(Math.sqrt(batas * aspek)))
  const baris = Math.max(1, Math.ceil(batas / kolom))
  const lebarSel = lebarPx / kolom
  const tinggiSel = tinggiPx / baris
  const perSel = new Map<number, Kandidat[]>()
  for (const k of kandidat) {
    const cx = Math.min(kolom - 1, Math.max(0, Math.floor(k.x / lebarSel)))
    const cy = Math.min(baris - 1, Math.max(0, Math.floor(k.y / tinggiSel)))
    k.sel = cy * kolom + cx
    const daftar = perSel.get(k.sel) ?? []
    daftar.push(k)
    perSel.set(k.sel, daftar)
  }
  for (const [sel, daftar] of perSel) {
    const cx = sel % kolom
    const cy = Math.floor(sel / kolom)
    const pusatX = (cx + 0.5) * lebarSel
    const pusatY = (cy + 0.5) * tinggiSel
    daftar
      .sort(
        (a, b) =>
          a.penalti - b.penalti ||
          (a.x - pusatX) ** 2 + (a.y - pusatY) ** 2 - ((b.x - pusatX) ** 2 + (b.y - pusatY) ** 2) ||
          a.kampung.nama.localeCompare(b.kampung.nama),
      )
      .forEach((k, i) => {
        k.peringkatSel = i
      })
  }
  kandidat.sort(
    (a, b) =>
      a.peringkatSel - b.peringkatSel ||
      a.penalti - b.penalti ||
      a.sel - b.sel ||
      a.kampung.nama.localeCompare(b.kampung.nama),
  )

  const hasil: KampungToponimi[] = []
  const kotakTerpilih: KotakLabel[] = []
  for (const k of kandidat) {
    if (hasil.length >= batas) break
    const kotak = kotakLabel(k.x, k.y, k.kampung.nama)
    if (kotakTerpilih.some((lain) => bertumpuk(kotak, lain))) continue
    kotakTerpilih.push(kotak)
    hasil.push(k.kampung)
  }
  return hasil
}
