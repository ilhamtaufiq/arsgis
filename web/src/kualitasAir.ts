import { buatInpEditor, type ModelEditor } from './editorModel'
import { formatDurasiInp, polaSah } from './simulasi24Jam'

/**
 * Kualitas air EPANET: umur air dan sisa klorin (extended period).
 * Semua fungsi di sini murni; menjalankan solver-nya di epanetRun.ts
 * (jalankanEpanetKualitas) dan tampilannya di PanelKualitasAir.tsx.
 *
 * Kemampuan solver yang terbukti pada epanet-js 0.9.0 terpin (diuji
 * di kualitasAir.test.ts dengan EPANET nyata):
 * - [OPTIONS] QUALITY AGE menjalankan analisis umur air (jam);
 *   QUALITY CHEMICAL mg/L menjalankan analisis zat kimia.
 * - [SOURCES] Node CONCEN konsentrasi menetapkan konsentrasi sumber
 *   pada reservoir/tangki, [QUALITY] menetapkan kualitas awal node,
 *   dan [REACTIONS] GLOBAL BULK + ORDER BULK 1 menjalankan peluruhan
 *   orde satu di badan air (bulk decay), termasuk di dalam tangki
 *   dengan pencampuran tangki bawaan EPANET.
 * - Hasil kualitas per node per langkah waktu dibaca lewat
 *   openQ/initQ/runQ/nextQ dan NodeProperty.Quality, sesudah
 *   solveH() menyelesaikan dan menyimpan hidrolik extended period;
 *   tanpa solveH solver menolak dengan error 104 (tidak ada hidrolik
 *   untuk analisis kualitas). Langkah yang terbaca mengikuti
 *   peristiwa hidrolik, jadi jaraknya tidak selalu sama.
 *
 * Berkas .inp kualitas disusun dari keluaran buatInpEditor pada model
 * yang sama (model asli tidak diubah): pola demand per jam ditempelkan
 * ke junction berdemand seperti simulasi 24 jam, lalu [PATTERNS],
 * [SOURCES]/[QUALITY]/[REACTIONS] untuk mode klorin, dan [TIMES]
 * disisipkan sebelum [END]. Tanpa AI: konsentrasi sumber, koefisien
 * peluruhan, dan pola adalah asumsi yang dinyatakan pengguna, dan
 * hasilnya perkiraan model, bukan hasil pengukuran lapangan.
 */

export type ModeKualitas = 'umur' | 'klorin'

export type OpsiKualitas = {
  mode: ModeKualitas
  /** Durasi extended period (jam). Umur air butuh durasi panjang agar stabil. */
  durasiJam: number
  /** Langkah hidrolik (jam). */
  langkahJam: number
  /** 24 pengali demand per jam mulai pukul 00.00, sama dengan panel 24 jam. */
  pola: number[]
  /** Konsentrasi klorin sumber (mg/L); hanya mode klorin. */
  konsentrasiSumberMgL: number
  /**
   * Koefisien peluruhan bulk orde satu (per hari), ditulis positif di
   * panel dan menjadi GLOBAL BULK negatif di .inp. Hanya mode klorin.
   */
  bulkDecayPerHari: number
}

/** Bawaan durasi: 72 jam supaya umur air sempat mendekati stabil. */
export const DURASI_DEFAULT_KUALITAS_JAM = 72
/** Batas durasi supaya deret yang disimpan di memori tetap wajar. */
export const DURASI_MAKS_KUALITAS_JAM = 168
export const LANGKAH_DEFAULT_KUALITAS_JAM = 1
/** Pilihan langkah hidrolik (jam) yang ditawarkan panel. */
export const PILIHAN_LANGKAH_KUALITAS_JAM: readonly number[] = [0.5, 1, 2]
/** Asumsi awal konsentrasi sumber; ditampilkan apa adanya di panel. */
export const KONSENTRASI_SUMBER_DEFAULT_MGL = 0.5
/** Asumsi awal peluruhan bulk; ditampilkan apa adanya di panel. */
export const BULK_DECAY_DEFAULT_PER_HARI = 0.5
/** Ambang awal daftar node berumur di atas nilai ini (jam). */
export const AMBANG_UMUR_DEFAULT_JAM = 24
/** Ambang awal daftar node bersisa klorin di bawah nilai ini (mg/L). */
export const AMBANG_KLORIN_DEFAULT_MGL = 0.2

/** Node yang diperlakukan sebagai sumber air: reservoir dan tangki. */
export function nodeSumber(model: ModelEditor) {
  return model.nodes.filter((n) => n.jenis === 'reservoir' || n.jenis === 'tank')
}

/**
 * Periksa opsi terhadap model. Mengembalikan daftar kesalahan berbahasa
 * Indonesia; kosong berarti opsi siap dijalankan.
 */
export function validasiOpsiKualitas(model: ModelEditor, opsi: OpsiKualitas): string[] {
  const kesalahan: string[] = []
  if (!polaSah(opsi.pola)) {
    kesalahan.push(
      'Pola demand harus berisi 24 pengali antara 0 dan 10, dan tidak semuanya nol. Periksa pola pada panel Simulasi 24 jam.',
    )
  }
  if (
    !Number.isFinite(opsi.durasiJam) ||
    opsi.durasiJam <= 0 ||
    opsi.durasiJam > DURASI_MAKS_KUALITAS_JAM
  ) {
    kesalahan.push(`Durasi harus lebih dari 0 dan paling lama ${DURASI_MAKS_KUALITAS_JAM} jam.`)
  }
  if (!PILIHAN_LANGKAH_KUALITAS_JAM.includes(opsi.langkahJam)) {
    kesalahan.push(
      `Langkah hidrolik harus salah satu dari ${PILIHAN_LANGKAH_KUALITAS_JAM.map((v) => String(v).replace('.', ',')).join(', ')} jam.`,
    )
  } else if (Number.isFinite(opsi.durasiJam) && opsi.langkahJam > opsi.durasiJam) {
    kesalahan.push('Langkah hidrolik tidak boleh lebih besar dari durasi simulasi.')
  }
  if (model.nodes.filter((n) => n.jenis === 'junction' && n.demandLps > 0).length === 0) {
    kesalahan.push(
      'Tidak ada junction berdemand pada model, jadi air tidak mengalir ke pemakai. Isi demand junction terlebih dahulu.',
    )
  }
  if (nodeSumber(model).length === 0) {
    kesalahan.push(
      opsi.mode === 'klorin'
        ? 'Model tidak punya reservoir atau tangki sebagai sumber klorin. Tambahkan salah satunya terlebih dahulu.'
        : 'Model tidak punya reservoir atau tangki sebagai sumber air. Tambahkan salah satunya terlebih dahulu.',
    )
  }
  if (opsi.mode === 'klorin') {
    if (
      !Number.isFinite(opsi.konsentrasiSumberMgL) ||
      opsi.konsentrasiSumberMgL <= 0 ||
      opsi.konsentrasiSumberMgL > 10
    ) {
      kesalahan.push('Konsentrasi klorin sumber harus lebih dari 0 dan paling besar 10 mg/L.')
    }
    if (
      !Number.isFinite(opsi.bulkDecayPerHari) ||
      opsi.bulkDecayPerHari < 0 ||
      opsi.bulkDecayPerHari > 5
    ) {
      kesalahan.push('Koefisien peluruhan bulk harus antara 0 dan 5 per hari.')
    }
  }
  return kesalahan
}

function angka(n: number, desimal = 4): string {
  return Number(n.toFixed(desimal)).toString()
}

/**
 * Susun berkas .inp kualitas extended period dari model editor. Model
 * asli tidak diubah. Pola yang sama ditempelkan ke semua junction
 * berdemand. Mode klorin: reservoir menjadi sumber CONCEN (tangki
 * hanya menjadi sumber bila model tidak punya reservoir, supaya
 * pencampuran dan peluruhan di dalam tangki tetap terhitung),
 * kualitas awal junction dan
 * tangki sama dengan konsentrasi sumber (jaringan dianggap terisi air
 * berkonsentrasi sumber pada awal simulasi), dan peluruhan bulk orde
 * satu berlaku di semua pipa dan tangki; peluruhan dinding pipa
 * (wall decay) tidak dimodelkan. Mengembalikan null bila opsi tidak
 * sah menurut validasiOpsiKualitas.
 */
export function buatInpKualitas(model: ModelEditor, judul: string, opsi: OpsiKualitas): string | null {
  if (validasiOpsiKualitas(model, opsi).length > 0) return null
  const idTerpakai = new Set([...model.nodes.map((n) => n.id), ...model.links.map((l) => l.id)])
  let idPola = 'POLA24'
  while (idTerpakai.has(idPola)) idPola = `_${idPola}`
  const junctionBerdemand = new Set(
    model.nodes.filter((n) => n.jenis === 'junction' && n.demandLps > 0).map((n) => n.id),
  )

  const baris = buatInpEditor(model, judul).split('\n')
  let bagian = ''
  const hasil: string[] = []
  for (const b of baris) {
    const trim = b.trim()
    if (trim.startsWith('[')) bagian = trim.toUpperCase()
    else if (bagian === '[JUNCTIONS]' && trim && !trim.startsWith(';')) {
      const id = trim.split(/\s+/)[0]
      if (junctionBerdemand.has(id)) {
        hasil.push(`${b} ${idPola}`)
        continue
      }
    }
    hasil.push(b)
    if (bagian === '[OPTIONS]' && trim.toUpperCase().startsWith('HEADLOSS')) {
      hasil.push(opsi.mode === 'umur' ? 'QUALITY AGE' : 'QUALITY CHEMICAL mg/L')
    }
    if (trim.toUpperCase() === '[END]') {
      // Sisipkan bagian kualitas sebelum [END]; baris [END] sudah
      // terlanjur didorong, jadi ambil kembali.
      hasil.pop()
      hasil.push('[PATTERNS]', ';ID Pengali per jam mulai pukul 00.00')
      for (let i = 0; i < 24; i += 6) {
        hasil.push(`${idPola} ${opsi.pola.slice(i, i + 6).map((v) => angka(v, 3)).join(' ')}`)
      }
      hasil.push('')
      if (opsi.mode === 'klorin') {
        const reservoir = model.nodes.filter((n) => n.jenis === 'reservoir')
        const sumberKlorin = reservoir.length > 0 ? reservoir : nodeSumber(model)
        hasil.push('[SOURCES]', ';Node Jenis KonsentrasiMgL')
        for (const n of sumberKlorin) {
          hasil.push(`${n.id} CONCEN ${angka(opsi.konsentrasiSumberMgL, 4)}`)
        }
        hasil.push('', '[QUALITY]', ';Node KualitasAwalMgL')
        for (const n of model.nodes) {
          if (n.jenis === 'junction' || n.jenis === 'tank') {
            hasil.push(`${n.id} ${angka(opsi.konsentrasiSumberMgL, 4)}`)
          }
        }
        hasil.push(
          '',
          '[REACTIONS]',
          `GLOBAL BULK ${angka(-opsi.bulkDecayPerHari, 4)}`,
          'ORDER BULK 1',
          '',
        )
      }
      hasil.push(
        '[TIMES]',
        `DURATION ${formatDurasiInp(opsi.durasiJam)}`,
        `HYDRAULIC TIMESTEP ${formatDurasiInp(opsi.langkahJam)}`,
        'QUALITY TIMESTEP 0:05',
        'PATTERN TIMESTEP 1:00',
        `REPORT TIMESTEP ${formatDurasiInp(opsi.langkahJam)}`,
        'START CLOCKTIME 12:00 AM',
        '',
        '[END]',
      )
    }
  }
  return hasil.join('\n')
}

// ---------------------------------------------------------------------------
// Deret waktu hasil solver dan ringkasannya
// ---------------------------------------------------------------------------

export type HasilKualitas = {
  /** Jam simulasi tiap titik, menaik, mulai 0. Termasuk langkah peristiwa solver. */
  jamList: number[]
  /** Nilai kualitas per node per titik: umur (jam) atau klorin (mg/L). */
  nodes: Map<string, (number | null)[]>
  /** Isi report.rpt dari EPANET. */
  laporan: string
}

/** Nilai kualitas semua node pada satu titik waktu, untuk pewarnaan peta. */
export function nilaiKualitasPadaIndeks(
  hasil: HasilKualitas,
  indeks: number,
): Map<string, number | null> {
  const i = Math.min(Math.max(indeks, 0), Math.max(hasil.jamList.length - 1, 0))
  const nilai = new Map<string, number | null>()
  for (const [id, deret] of hasil.nodes) nilai.set(id, deret[i] ?? null)
  return nilai
}

export type RingkasanKualitas = {
  /** Junction paling ekstrem pada titik waktu: tertua (umur) atau klorin terendah. */
  ekstrem: { nodeId: string; nilai: number } | null
  /**
   * Junction yang melewati ambang pada titik waktu: umur di atas
   * ambang (terbesar dulu) atau klorin di bawah ambang (terkecil dulu).
   */
  daftarAmbang: { nodeId: string; nilai: number }[]
  /** Jumlah junction yang nilainya terbaca pada titik waktu. */
  jumlahJunction: number
}

/**
 * Ringkasan pada satu titik waktu. Hanya junction yang dinilai:
 * reservoir dan tangki adalah sumber, jadi umur 0 atau konsentrasi
 * sumber pada node itu tidak menggambarkan air yang diterima pemakai.
 */
export function ringkasanKualitas(
  model: ModelEditor,
  hasil: HasilKualitas,
  mode: ModeKualitas,
  indeks: number,
  ambang: number,
): RingkasanKualitas {
  const nilai = nilaiKualitasPadaIndeks(hasil, indeks)
  const junction: { nodeId: string; nilai: number }[] = []
  for (const n of model.nodes) {
    if (n.jenis !== 'junction') continue
    const v = nilai.get(n.id)
    if (v === null || v === undefined || !Number.isFinite(v)) continue
    junction.push({ nodeId: n.id, nilai: v })
  }
  const terurut = [...junction].sort((a, b) =>
    mode === 'umur' ? b.nilai - a.nilai : a.nilai - b.nilai,
  )
  return {
    ekstrem: terurut[0] ?? null,
    daftarAmbang: terurut.filter((j) => (mode === 'umur' ? j.nilai > ambang : j.nilai < ambang)),
    jumlahJunction: junction.length,
  }
}

// ---------------------------------------------------------------------------
// Warna dan legenda node
// ---------------------------------------------------------------------------

/** Warna node menurut umur air (jam). Null = belum disimulasikan. */
export function warnaUmur(jam: number | null): string {
  if (jam === null || !Number.isFinite(jam)) return '#64748b'
  if (jam < 6) return '#16a34a'
  if (jam < 12) return '#a3b81c'
  if (jam < 24) return '#f59e0b'
  if (jam < 48) return '#ea580c'
  return '#dc2626'
}

export const LEGENDA_UMUR: { label: string; warna: string }[] = [
  { label: '< 6 jam', warna: warnaUmur(3) },
  { label: '6–12', warna: warnaUmur(9) },
  { label: '12–24', warna: warnaUmur(18) },
  { label: '24–48', warna: warnaUmur(36) },
  { label: '> 48', warna: warnaUmur(60) },
]

/** Warna node menurut sisa klorin (mg/L). Null = belum disimulasikan. */
export function warnaKlorin(mgL: number | null): string {
  if (mgL === null || !Number.isFinite(mgL)) return '#64748b'
  if (mgL < 0.1) return '#dc2626'
  if (mgL < 0.2) return '#f59e0b'
  if (mgL < 0.5) return '#16a34a'
  if (mgL < 1) return '#0d9488'
  return '#2563eb'
}

export const LEGENDA_KLORIN: { label: string; warna: string }[] = [
  { label: '< 0,1 mg/L', warna: warnaKlorin(0.05) },
  { label: '0,1–0,2', warna: warnaKlorin(0.15) },
  { label: '0,2–0,5', warna: warnaKlorin(0.3) },
  { label: '0,5–1,0', warna: warnaKlorin(0.7) },
  { label: '> 1,0', warna: warnaKlorin(1.5) },
]

export function warnaKualitas(mode: ModeKualitas, nilai: number | null): string {
  return mode === 'umur' ? warnaUmur(nilai) : warnaKlorin(nilai)
}
