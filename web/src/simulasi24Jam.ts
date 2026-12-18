import { buatInpEditor, type ModelEditor } from './editorModel'
import type { HasilNode, HasilPipa } from './simulasi'

/**
 * Simulasi 24 jam (extended period) EPANET: pola demand per jam,
 * durasi dan langkah hidrolik, kontrol pompa, serta ringkasan deret
 * waktu. Semua fungsi di sini murni; menjalankan solver-nya di
 * epanetRun.ts (jalankanEpanet24Jam) dan tampilannya di
 * PanelSimulasi24Jam.tsx.
 *
 * Kemampuan solver yang terbukti pada epanet-js 0.9.0 terpin
 * (diuji di simulasi24Jam.test.ts dengan EPANET nyata):
 * - [PATTERNS] + [TIMES] DURATION/HYDRAULIC TIMESTEP menjalankan
 *   extended period; hasil per langkah dibaca lewat
 *   openH/initH/runH/nextH, termasuk langkah peristiwa di antara jam
 *   utuh saat tangki menyentuh batas atau kontrol bekerja.
 * - [CONTROLS] sederhana bekerja: LINK ... OPEN/CLOSED IF NODE ...
 *   ABOVE/BELOW (level tangki) dan AT CLOCKTIME (pola jam pompa).
 * - Level tangki dibaca dari tekanan node tangki (head dikurangi
 *   elevasi). Properti TankLevel pada engine ini mengembalikan level
 *   awal yang konstan sepanjang simulasi, jadi tidak dipakai.
 *
 * Berkas .inp 24 jam disusun dari keluaran buatInpEditor pada model
 * yang sama (model asli tidak diubah): pola ditempelkan ke junction
 * berdemand, lalu [PATTERNS], [CONTROLS]/[STATUS] bila ada, dan
 * [TIMES] disisipkan sebelum [END]. Tanpa AI: pola dan kontrol adalah
 * asumsi yang dinyatakan pengguna.
 */

/**
 * Preset pola demand desa pagi–sore: pengali per jam mulai pukul
 * 00.00. Rendah pada malam hari, puncak pagi (pukul 07.00) dan sore
 * (pukul 19.00). Rata-rata pola ini mendekati 1,0 sehingga demand
 * dasar junction dapat dibaca sebagai demand rata-rata harian.
 * Ini asumsi awal yang ditampilkan apa adanya di panel dan dapat
 * diubah per jam, bukan hasil pengukuran.
 */
export const POLA_DESA_PAGI_SORE: readonly number[] = [
  0.3, 0.25, 0.25, 0.25, 0.4, 0.8, 1.5, 1.8, 1.6, 1.2, 1.0, 0.95, 1.05, 1.0, 0.9, 0.9, 1.0, 1.3,
  1.7, 1.8, 1.5, 1.0, 0.6, 0.4,
]

export const DURASI_DEFAULT_JAM = 24
export const LANGKAH_DEFAULT_JAM = 1
/** Batas durasi supaya deret yang disimpan di memori tetap wajar. */
export const DURASI_MAKS_JAM = 72
/** Pilihan langkah hidrolik (jam) yang ditawarkan panel. */
export const PILIHAN_LANGKAH_JAM: readonly number[] = [0.25, 0.5, 1, 2]

export type KontrolPompa =
  | { mode: 'tanpa' }
  | {
      mode: 'level'
      pompaId: string
      tangkiId: string
      /** Pompa menyala bila level tangki turun di bawah nilai ini (m). */
      levelNyalaM: number
      /** Pompa mati bila level tangki naik di atas nilai ini (m). */
      levelMatiM: number
    }
  | {
      mode: 'pola-jam'
      pompaId: string
      /** Status pompa per jam mulai pukul 00.00; true = nyala. */
      statusPerJam: boolean[]
    }

export type Opsi24Jam = {
  /** 24 pengali demand per jam mulai pukul 00.00. */
  pola: number[]
  durasiJam: number
  langkahJam: number
  kontrol: KontrolPompa
}

export const OPSI_24_JAM_DEFAULT: Opsi24Jam = {
  pola: [...POLA_DESA_PAGI_SORE],
  durasiJam: DURASI_DEFAULT_JAM,
  langkahJam: LANGKAH_DEFAULT_JAM,
  kontrol: { mode: 'tanpa' },
}

/** Rata-rata pengali pola; null bila pola tidak sah. */
export function rataRataPola(pola: number[]): number | null {
  if (!polaSah(pola)) return null
  return pola.reduce((s, v) => s + v, 0) / pola.length
}

export function polaSah(pola: number[]): boolean {
  return (
    pola.length === 24 &&
    pola.every((v) => Number.isFinite(v) && v >= 0 && v <= 10) &&
    pola.some((v) => v > 0)
  )
}

/**
 * Periksa opsi terhadap model. Mengembalikan daftar kesalahan berbahasa
 * Indonesia; kosong berarti opsi siap dijalankan.
 */
export function validasiOpsi24Jam(model: ModelEditor, opsi: Opsi24Jam): string[] {
  const kesalahan: string[] = []
  if (!polaSah(opsi.pola)) {
    kesalahan.push(
      'Pola demand harus berisi 24 pengali antara 0 dan 10, dan tidak semuanya nol. Periksa isian pengali per jam.',
    )
  }
  if (
    !Number.isFinite(opsi.durasiJam) ||
    opsi.durasiJam <= 0 ||
    opsi.durasiJam > DURASI_MAKS_JAM
  ) {
    kesalahan.push(`Durasi harus lebih dari 0 dan paling lama ${DURASI_MAKS_JAM} jam.`)
  }
  if (!PILIHAN_LANGKAH_JAM.includes(opsi.langkahJam)) {
    kesalahan.push(
      `Langkah hidrolik harus salah satu dari ${PILIHAN_LANGKAH_JAM.map((v) => String(v).replace('.', ',')).join(', ')} jam.`,
    )
  } else if (Number.isFinite(opsi.durasiJam) && opsi.langkahJam > opsi.durasiJam) {
    kesalahan.push('Langkah hidrolik tidak boleh lebih besar dari durasi simulasi.')
  }
  const junctionBerdemand = model.nodes.filter((n) => n.jenis === 'junction' && n.demandLps > 0)
  if (junctionBerdemand.length === 0) {
    kesalahan.push(
      'Tidak ada junction berdemand pada model, jadi pola per jam tidak berpengaruh. Isi demand junction terlebih dahulu.',
    )
  }
  const kontrol = opsi.kontrol
  if (kontrol.mode !== 'tanpa') {
    const pompa = model.links.find((l) => l.id === kontrol.pompaId && l.jenis === 'pompa')
    if (!pompa) kesalahan.push(`Pompa ${kontrol.pompaId} tidak ada pada model.`)
  }
  if (kontrol.mode === 'level') {
    const tangki = model.nodes.find((n) => n.id === kontrol.tangkiId && n.jenis === 'tank')
    if (!tangki) {
      kesalahan.push(`Tangki ${kontrol.tangkiId} tidak ada pada model.`)
    }
    if (
      !Number.isFinite(kontrol.levelNyalaM) ||
      !Number.isFinite(kontrol.levelMatiM) ||
      kontrol.levelNyalaM < 0 ||
      kontrol.levelMatiM <= kontrol.levelNyalaM
    ) {
      kesalahan.push(
        'Level mati pompa harus lebih tinggi dari level nyala, dan keduanya tidak negatif, supaya pompa tidak menyala-mati tanpa henti pada level yang sama.',
      )
    } else if (tangki?.tank) {
      if (kontrol.levelNyalaM < tangki.tank.levelMinM || kontrol.levelMatiM > tangki.tank.levelMaksM) {
        kesalahan.push(
          `Level kontrol harus berada di dalam rentang tangki ${tangki.id} (${String(tangki.tank.levelMinM).replace('.', ',')}–${String(tangki.tank.levelMaksM).replace('.', ',')} m); di luar rentang itu kontrol tidak akan pernah bekerja.`,
        )
      }
    }
  }
  if (kontrol.mode === 'pola-jam') {
    if (kontrol.statusPerJam.length !== 24 || kontrol.statusPerJam.every((v) => v === kontrol.statusPerJam[0])) {
      kesalahan.push(
        'Pola status pompa harus berisi 24 jam dengan paling sedikit satu jam nyala dan satu jam mati; pola yang seragam sama dengan tanpa kontrol.',
      )
    }
  }
  return kesalahan
}

function angka(n: number, desimal = 4): string {
  return Number(n.toFixed(desimal)).toString()
}

/** Jam utuh 0–23 menjadi format CLOCKTIME EPANET, mis. 6 -> "6:00 AM". */
export function formatClocktime(jam: number): string {
  const j = ((jam % 24) + 24) % 24
  if (j === 0) return '12:00 AM'
  if (j < 12) return `${j}:00 AM`
  if (j === 12) return '12:00 PM'
  return `${j - 12}:00 PM`
}

/** Durasi/langkah jam menjadi format H:MM EPANET, mis. 0,25 -> "0:15". */
export function formatDurasiInp(jam: number): string {
  const totalMenit = Math.round(jam * 60)
  const h = Math.floor(totalMenit / 60)
  const m = totalMenit % 60
  return `${h}:${String(m).padStart(2, '0')}`
}

/** Label jam simulasi, mis. 6,5 -> "06:30", 30 -> "Hari 2 06:00". */
export function labelJam(jam: number): string {
  const hari = Math.floor(jam / 24)
  const sisa = jam - hari * 24
  const h = Math.floor(sisa)
  const m = Math.round((sisa - h) * 60)
  const hh = m === 60 ? h + 1 : h
  const mm = m === 60 ? 0 : m
  const waktu = `${String(hh % 24).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
  return hari > 0 ? `Hari ${hari + 1} ${waktu}` : waktu
}

/**
 * Baris [CONTROLS] dan [STATUS] untuk kontrol pompa. Pola jam memakai
 * status awal di [STATUS] lalu kontrol AT CLOCKTIME pada tiap jam
 * peralihan; kontrol CLOCKTIME berulang tiap hari pada EPANET,
 * sehingga durasi lebih dari 24 jam mengikuti pola yang sama.
 */
export function barisKontrolPompa(kontrol: KontrolPompa): { controls: string[]; status: string[] } {
  if (kontrol.mode === 'tanpa') return { controls: [], status: [] }
  if (kontrol.mode === 'level') {
    return {
      controls: [
        `LINK ${kontrol.pompaId} OPEN IF NODE ${kontrol.tangkiId} BELOW ${angka(kontrol.levelNyalaM, 3)}`,
        `LINK ${kontrol.pompaId} CLOSED IF NODE ${kontrol.tangkiId} ABOVE ${angka(kontrol.levelMatiM, 3)}`,
      ],
      status: [],
    }
  }
  const controls: string[] = []
  for (let jam = 1; jam < 24; jam++) {
    if (kontrol.statusPerJam[jam] !== kontrol.statusPerJam[jam - 1]) {
      controls.push(
        `LINK ${kontrol.pompaId} ${kontrol.statusPerJam[jam] ? 'OPEN' : 'CLOSED'} AT CLOCKTIME ${formatClocktime(jam)}`,
      )
    }
  }
  // Peralihan melewati tengah malam untuk hari berikutnya.
  if (kontrol.statusPerJam[0] !== kontrol.statusPerJam[23]) {
    controls.push(
      `LINK ${kontrol.pompaId} ${kontrol.statusPerJam[0] ? 'OPEN' : 'CLOSED'} AT CLOCKTIME ${formatClocktime(0)}`,
    )
  }
  return {
    controls,
    status: kontrol.statusPerJam[0] ? [] : [`${kontrol.pompaId} Closed`],
  }
}

/**
 * Susun berkas .inp extended period dari model editor. Model asli
 * tidak diubah. Pola yang sama ditempelkan ke semua junction
 * berdemand; junction berdemand nol dan node lain tidak disentuh.
 * Mengembalikan null bila opsi tidak sah menurut validasiOpsi24Jam.
 */
export function buatInp24Jam(model: ModelEditor, judul: string, opsi: Opsi24Jam): string | null {
  if (validasiOpsi24Jam(model, opsi).length > 0) return null
  const idTerpakai = new Set([...model.nodes.map((n) => n.id), ...model.links.map((l) => l.id)])
  let idPola = 'POLA24'
  while (idTerpakai.has(idPola)) idPola = `_${idPola}`
  const junctionBerdemand = new Set(
    model.nodes.filter((n) => n.jenis === 'junction' && n.demandLps > 0).map((n) => n.id),
  )

  const baris = buatInpEditor(model, judul).split('\n')
  let dalamJunctions = false
  const hasil: string[] = []
  for (const b of baris) {
    const trim = b.trim()
    if (trim.startsWith('[')) dalamJunctions = trim.toUpperCase() === '[JUNCTIONS]'
    else if (dalamJunctions && trim && !trim.startsWith(';')) {
      const id = trim.split(/\s+/)[0]
      if (junctionBerdemand.has(id)) {
        hasil.push(`${b} ${idPola}`)
        continue
      }
    }
    if (trim.toUpperCase() === '[END]') {
      const { controls, status } = barisKontrolPompa(opsi.kontrol)
      hasil.push('[PATTERNS]', ';ID Pengali per jam mulai pukul 00.00')
      for (let i = 0; i < 24; i += 6) {
        hasil.push(`${idPola} ${opsi.pola.slice(i, i + 6).map((v) => angka(v, 3)).join(' ')}`)
      }
      hasil.push('')
      if (status.length) hasil.push('[STATUS]', ';Link StatusAwal', ...status, '')
      if (controls.length) hasil.push('[CONTROLS]', ...controls, '')
      hasil.push(
        '[TIMES]',
        `DURATION ${formatDurasiInp(opsi.durasiJam)}`,
        `HYDRAULIC TIMESTEP ${formatDurasiInp(opsi.langkahJam)}`,
        'PATTERN TIMESTEP 1:00',
        `REPORT TIMESTEP ${formatDurasiInp(opsi.langkahJam)}`,
        'START CLOCKTIME 12:00 AM',
        '',
      )
    }
    hasil.push(b)
  }
  return hasil.join('\n')
}

// ---------------------------------------------------------------------------
// Deret waktu hasil solver dan ringkasannya
// ---------------------------------------------------------------------------

export type TitikNode = {
  tekananM: number | null
  demandLps: number | null
  /** Level air tangki (m); null untuk node bukan tangki. */
  levelTangkiM: number | null
}

export type TitikLink = {
  debitLps: number | null
  kecepatanMps: number | null
  /** Status link dari solver: 1 terbuka/nyala, 0 tertutup/mati. */
  status: number | null
}

export type HasilDeretWaktu = {
  /** Jam simulasi tiap titik, menaik, mulai 0. Termasuk langkah peristiwa solver. */
  jamList: number[]
  nodes: Map<string, TitikNode[]>
  links: Map<string, TitikLink[]>
  /** Isi report.rpt dari EPANET. */
  laporan: string
}

/** Hasil pada satu titik waktu dalam bentuk yang dipakai pewarnaan peta. */
export function hasilPadaIndeks(
  hasil: HasilDeretWaktu,
  indeks: number,
): { nodes: Map<string, HasilNode>; pipes: Map<string, HasilPipa>; laporan: string } {
  const i = Math.min(Math.max(indeks, 0), Math.max(hasil.jamList.length - 1, 0))
  const nodes = new Map<string, HasilNode>()
  for (const [id, deret] of hasil.nodes) {
    const t = deret[i]
    nodes.set(id, { id, tekananM: t?.tekananM ?? null, demandLps: t?.demandLps ?? null })
  }
  const pipes = new Map<string, HasilPipa>()
  for (const [id, deret] of hasil.links) {
    const t = deret[i]
    pipes.set(id, { id, debitLps: t?.debitLps ?? null, kecepatanMps: t?.kecepatanMps ?? null })
  }
  return { nodes, pipes, laporan: hasil.laporan }
}

export type Ringkasan24Jam = {
  /** Tekanan junction terendah sepanjang simulasi. */
  tekananTerendah: { nodeId: string; jam: number; nilaiM: number } | null
  /** Tangki yang levelnya menyentuh level minimum (kosong menurut batas model). */
  tangkiKosong: { tangkiId: string; jam: number }[]
  /** Tangki yang levelnya menyentuh level maksimum (meluber menurut batas model). */
  tangkiMeluber: { tangkiId: string; jam: number }[]
  /** Level awal dan akhir tiap tangki. */
  levelTangki: { tangkiId: string; awalM: number | null; akhirM: number | null }[]
  /** Jam operasi tiap pompa, diintegrasikan dari status antar titik waktu. */
  jamOperasiPompa: { pompaId: string; jamOperasi: number }[]
}

const EPS_LEVEL = 1e-6

export function ringkasan24Jam(model: ModelEditor, hasil: HasilDeretWaktu): Ringkasan24Jam {
  let tekananTerendah: Ringkasan24Jam['tekananTerendah'] = null
  for (const n of model.nodes) {
    if (n.jenis !== 'junction') continue
    const deret = hasil.nodes.get(n.id) ?? []
    deret.forEach((t, i) => {
      if (t.tekananM === null) return
      if (!tekananTerendah || t.tekananM < tekananTerendah.nilaiM) {
        tekananTerendah = { nodeId: n.id, jam: hasil.jamList[i] ?? 0, nilaiM: t.tekananM }
      }
    })
  }

  const tangkiKosong: Ringkasan24Jam['tangkiKosong'] = []
  const tangkiMeluber: Ringkasan24Jam['tangkiMeluber'] = []
  const levelTangki: Ringkasan24Jam['levelTangki'] = []
  for (const n of model.nodes) {
    if (n.jenis !== 'tank' || !n.tank) continue
    const deret = hasil.nodes.get(n.id) ?? []
    levelTangki.push({
      tangkiId: n.id,
      awalM: deret[0]?.levelTangkiM ?? null,
      akhirM: deret[deret.length - 1]?.levelTangkiM ?? null,
    })
    const iKosong = deret.findIndex(
      (t) => t.levelTangkiM !== null && t.levelTangkiM <= (n.tank?.levelMinM ?? 0) + EPS_LEVEL,
    )
    if (iKosong >= 0) tangkiKosong.push({ tangkiId: n.id, jam: hasil.jamList[iKosong] ?? 0 })
    const iMeluber = deret.findIndex(
      (t) => t.levelTangkiM !== null && t.levelTangkiM >= (n.tank?.levelMaksM ?? 0) - EPS_LEVEL,
    )
    if (iMeluber >= 0) tangkiMeluber.push({ tangkiId: n.id, jam: hasil.jamList[iMeluber] ?? 0 })
  }

  const jamOperasiPompa: Ringkasan24Jam['jamOperasiPompa'] = []
  for (const l of model.links) {
    if (l.jenis !== 'pompa') continue
    const deret = hasil.links.get(l.id) ?? []
    let jamOperasi = 0
    for (let i = 0; i + 1 < hasil.jamList.length; i++) {
      if (deret[i]?.status === 1) jamOperasi += hasil.jamList[i + 1] - hasil.jamList[i]
    }
    jamOperasiPompa.push({ pompaId: l.id, jamOperasi })
  }

  return { tekananTerendah, tangkiKosong, tangkiMeluber, levelTangki, jamOperasiPompa }
}
