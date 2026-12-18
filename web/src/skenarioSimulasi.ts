import type { LinkEditor, ModelEditor, NodeEditor } from './editorModel'
import {
  AMBANG_DEFAULT,
  analisisRekomendasi,
  type AmbangRekomendasi,
  type HasilUntukAnalisis,
} from './rekomendasi'

/**
 * Skenario simulasi EPANET: pengali demand (rata-rata, jam puncak,
 * proyeksi pertumbuhan) dan uji gangguan (satu pipa ditutup atau satu
 * reservoir dimatikan).
 *
 * Semua fungsi di sini murni dan hanya bekerja pada salinan model;
 * model asli pengguna tidak pernah diubah. Hasil skenario dijalankan
 * pemanggil di EPANET dari salinan itu, lalu dibandingkan dengan hasil
 * dasar di sini. Tanpa AI: pengali adalah asumsi yang dinyatakan
 * pengguna, bukan hasil perhitungan otomatis.
 */

export type PresetDemand = 'rata-rata' | 'jam-puncak' | 'pertumbuhan'

/** Asumsi awal pengali jam puncak; pengguna bisa mengubahnya di panel. */
export const PENGALI_JAM_PUNCAK_DEFAULT = 1.8
export const PERTUMBUHAN_PERSEN_DEFAULT = 2
export const PERTUMBUHAN_TAHUN_DEFAULT = 5

export type MasukanPengali = {
  /** Pengali jam puncak terhadap demand rata-rata, mis. 1,8. */
  pengaliPuncak: number | null
  /** Pertumbuhan demand per tahun dalam persen, mis. 2 berarti 2%/tahun. */
  persenPerTahun: number | null
  /** Jumlah tahun proyeksi pertumbuhan. */
  tahun: number | null
}

export const MASUKAN_PENGALI_DEFAULT: MasukanPengali = {
  pengaliPuncak: PENGALI_JAM_PUNCAK_DEFAULT,
  persenPerTahun: PERTUMBUHAN_PERSEN_DEFAULT,
  tahun: PERTUMBUHAN_TAHUN_DEFAULT,
}

function angkaPositif(v: number | null): v is number {
  return v !== null && Number.isFinite(v) && v > 0
}

/**
 * Pengali demand turunan preset. Null bila masukannya belum sah
 * (kosong, bukan angka, pengali puncak tidak positif, persen
 * pertumbuhan -100% atau kurang, atau tahun negatif/bukan bilangan
 * bulat), supaya panel bisa menyatakan alasannya dan tidak menjalankan
 * skenario dengan asumsi yang tidak jelas.
 */
export function pengaliPreset(preset: PresetDemand, masukan: MasukanPengali): number | null {
  if (preset === 'rata-rata') return 1
  if (preset === 'jam-puncak') {
    return angkaPositif(masukan.pengaliPuncak) ? masukan.pengaliPuncak : null
  }
  const { persenPerTahun, tahun } = masukan
  if (persenPerTahun === null || !Number.isFinite(persenPerTahun) || persenPerTahun <= -100) return null
  if (tahun === null || !Number.isFinite(tahun) || tahun < 0 || !Number.isInteger(tahun)) return null
  return (1 + persenPerTahun / 100) ** tahun
}

function salinNode(n: NodeEditor): NodeEditor {
  return { ...n, tank: n.tank ? { ...n.tank } : null }
}

function salinLink(l: LinkEditor): LinkEditor {
  return {
    ...l,
    vertices: l.vertices.map((v) => [...v] as [number, number]),
    pompa: l.pompa ? { ...l.pompa } : null,
    katup: l.katup ? { ...l.katup } : null,
  }
}

function salinModel(model: ModelEditor): ModelEditor {
  return { nodes: model.nodes.map(salinNode), links: model.links.map(salinLink) }
}

/**
 * Salinan model dengan demand junction dikali pengali. Demand
 * reservoir/tangki tidak disentuh (bukan demand pemakai). Model asli
 * tidak berubah; pengali tidak sah menghasilkan null.
 */
export function modelSkenarioDemand(model: ModelEditor, pengali: number): ModelEditor | null {
  if (!Number.isFinite(pengali) || pengali <= 0) return null
  const salinan = salinModel(model)
  for (const n of salinan.nodes) {
    if (n.jenis === 'junction') n.demandLps = n.demandLps * pengali
  }
  return salinan
}

export type ModelGangguan = {
  model: ModelEditor
  /** Link yang ditutup (status tutup) pada salinan. */
  linkDitutup: string[]
  /**
   * Pompa/katup yang dikeluarkan dari salinan. Berkas .inp pompa dan
   * katup tidak punya status tutup, jadi mengeluarkannya dari salinan
   * adalah cara yang setara untuk menghentikan alirannya.
   */
  linkDikeluarkan: string[]
}

/**
 * Uji gangguan satu pipa: salinan model dengan pipa itu berstatus
 * tutup. Null bila link tidak ada, bukan pipa, atau sudah tutup pada
 * model asli (tidak ada gangguan baru yang diuji).
 */
export function modelGangguanPipa(model: ModelEditor, linkId: string): ModelGangguan | null {
  const link = model.links.find((l) => l.id === linkId)
  if (!link || link.jenis !== 'pipa' || link.status !== 'buka') return null
  const salinan = salinModel(model)
  for (const l of salinan.links) {
    if (l.id === linkId) l.status = 'tutup'
  }
  return { model: salinan, linkDitutup: [linkId], linkDikeluarkan: [] }
}

/**
 * Uji gangguan satu reservoir dimatikan. EPANET tidak punya status
 * mati untuk reservoir, jadi caranya menutup semua link yang terhubung
 * langsung ke reservoir itu pada salinan: pipa menjadi berstatus
 * tutup, pompa/katup dikeluarkan dari salinan (lihat ModelGangguan).
 * Null bila node bukan reservoir atau tidak ada link terbuka yang
 * terhubung ke reservoir itu.
 */
export function modelGangguanReservoir(model: ModelEditor, reservoirId: string): ModelGangguan | null {
  const node = model.nodes.find((n) => n.id === reservoirId)
  if (!node || node.jenis !== 'reservoir') return null
  const terhubung = model.links.filter(
    (l) => (l.dari === reservoirId || l.ke === reservoirId) && l.status === 'buka',
  )
  if (terhubung.length === 0) return null
  const salinan = salinModel(model)
  const linkDitutup: string[] = []
  const linkDikeluarkan: string[] = []
  salinan.links = salinan.links.filter((l) => {
    if (!terhubung.some((t) => t.id === l.id)) return true
    if (l.jenis === 'pipa') {
      l.status = 'tutup'
      linkDitutup.push(l.id)
      return true
    }
    linkDikeluarkan.push(l.id)
    return false
  })
  return { model: salinan, linkDitutup, linkDikeluarkan }
}

export type RingkasanSkenario = {
  tekananMinM: number | null
  tekananMaksM: number | null
  kecepatanMaksMps: number | null
  kritis: number
  peringatan: number
  info: number
}

/**
 * Ringkasan hasil untuk perbandingan skenario, memakai analisis
 * rekomendasi yang sama dengan panel Rekomendasi (ambang yang sama),
 * jadi jumlah temuan kritis/peringatan konsisten antar panel.
 */
export function ringkasSkenario(
  model: ModelEditor,
  hasil: HasilUntukAnalisis,
  ambang: AmbangRekomendasi = AMBANG_DEFAULT,
): RingkasanSkenario {
  const r = analisisRekomendasi(model, hasil, ambang).ringkasan
  return {
    tekananMinM: r.tekananMinM,
    tekananMaksM: r.tekananMaksM,
    kecepatanMaksMps: r.kecepatanMaksMps,
    kritis: r.kritis,
    peringatan: r.peringatan,
    info: r.info,
  }
}

export type BarisPerbandinganSkenario = {
  label: string
  satuan: string
  dasar: number | null
  skenario: number | null
  /** Skenario dikurangi dasar; null bila salah satu belum ada. */
  selisih: number | null
  desimal: number
}

/**
 * Baris perbandingan hasil dasar melawan hasil skenario. Dasar null
 * (belum ada hasil dasar yang segar) menghasilkan kolom dasar dan
 * selisih kosong, bukan angka karangan.
 */
export function perbandinganSkenario(
  dasar: RingkasanSkenario | null,
  skenario: RingkasanSkenario,
): BarisPerbandinganSkenario[] {
  const baris = (
    label: string,
    satuan: string,
    nilaiDasar: number | null | undefined,
    nilaiSkenario: number | null,
    desimal: number,
  ): BarisPerbandinganSkenario => ({
    label,
    satuan,
    dasar: nilaiDasar ?? null,
    skenario: nilaiSkenario,
    selisih:
      nilaiDasar === null || nilaiDasar === undefined || nilaiSkenario === null
        ? null
        : nilaiSkenario - nilaiDasar,
    desimal,
  })
  return [
    baris('Tekanan terendah', 'm', dasar?.tekananMinM, skenario.tekananMinM, 1),
    baris('Tekanan tertinggi', 'm', dasar?.tekananMaksM, skenario.tekananMaksM, 1),
    baris('Kecepatan tertinggi', 'm/detik', dasar?.kecepatanMaksMps, skenario.kecepatanMaksMps, 2),
    baris('Temuan kritis', '', dasar?.kritis, skenario.kritis, 0),
    baris('Temuan peringatan', '', dasar?.peringatan, skenario.peringatan, 0),
  ]
}

export type NodeTerdampak = {
  id: string
  nama?: string
  tekananDasarM: number | null
  tekananSkenarioM: number
  /** Tekanan skenario dikurangi dasar; null bila hasil dasar tidak ada. */
  selisihM: number | null
  keadaan: 'negatif' | 'diBawahAmbang'
  /**
   * True bila pada hasil dasar node ini masih di atas atau sama dengan
   * ambang minimum, jadi jatuhnya baru terjadi pada skenario. Null
   * bila tidak ada hasil dasar untuk membandingkan.
   */
  baruTerdampak: boolean | null
}

/**
 * Junction yang pada hasil skenario tekanannya negatif atau di bawah
 * ambang tekanan minimum rekomendasi, terurut dari tekanan skenario
 * terendah. Reservoir/tangki tidak ikut; node tanpa nilai tekanan
 * skenario tidak dikarang masuk daftar.
 */
export function nodeTerdampak(
  model: ModelEditor,
  hasilDasar: HasilUntukAnalisis | null,
  hasilSkenario: HasilUntukAnalisis,
  ambang: AmbangRekomendasi = AMBANG_DEFAULT,
): NodeTerdampak[] {
  const daftar: NodeTerdampak[] = []
  for (const node of model.nodes) {
    if (node.jenis !== 'junction') continue
    const tekananSkenario = hasilSkenario.nodes.get(node.id)?.tekananM
    if (tekananSkenario === null || tekananSkenario === undefined || Number.isNaN(tekananSkenario)) continue
    if (tekananSkenario >= ambang.tekananMinM && tekananSkenario >= 0) continue
    const mentahDasar = hasilDasar?.nodes.get(node.id)?.tekananM
    const tekananDasar =
      mentahDasar === null || mentahDasar === undefined || Number.isNaN(mentahDasar) ? null : mentahDasar
    daftar.push({
      id: node.id,
      nama: node.nama,
      tekananDasarM: tekananDasar,
      tekananSkenarioM: tekananSkenario,
      selisihM: tekananDasar === null ? null : tekananSkenario - tekananDasar,
      keadaan: tekananSkenario < 0 ? 'negatif' : 'diBawahAmbang',
      baruTerdampak: tekananDasar === null ? null : tekananDasar >= ambang.tekananMinM,
    })
  }
  return daftar.sort((a, b) => a.tekananSkenarioM - b.tekananSkenarioM || a.id.localeCompare(b.id))
}
