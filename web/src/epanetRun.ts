import type { HasilNode, HasilPipa } from './simulasi'
import type { HasilDeretWaktu, TitikLink, TitikNode } from './simulasi24Jam'
import type { HasilKualitas } from './kualitasAir'

/**
 * Menjalankan simulasi EPANET di browser dengan paket `epanet-js`
 * (toolkit OWA-EPANET 2.2 ke WebAssembly, MIT, versi dikunci di package.json).
 *
 * Modul ini hanya dimuat lewat dynamic import dari panel simulasi, jadi
 * bundle peta awal tidak ikut membawa mesin WASM-nya.
 */

export type HasilSimulasi = {
  nodes: Map<string, HasilNode>
  pipes: Map<string, HasilPipa>
  /** Isi report.rpt dari EPANET. */
  laporan: string
}

/**
 * Jalankan model steady-state dari teks .inp.
 * `nodeIds`/`linkIds` adalah id yang hasilnya diambil; id yang tidak ada di
 * model menghasilkan nilai null, bukan error.
 */
export async function jalankanEpanet(inp: string, nodeIds: string[], linkIds: string[]): Promise<HasilSimulasi> {
  const { Project, Workspace, NodeProperty, LinkProperty } = await import('epanet-js')
  const ws = new Workspace()
  await ws.loadModule()
  const model = new Project(ws)
  try {
    ws.writeFile('model.inp', inp)
    model.open('model.inp', 'report.rpt', 'out.bin')
    model.solveH()

    const nodes = new Map<string, HasilNode>()
    for (const id of nodeIds) {
      try {
        const idx = model.getNodeIndex(id)
        nodes.set(id, {
          id,
          tekananM: model.getNodeValue(idx, NodeProperty.Pressure),
          demandLps: model.getNodeValue(idx, NodeProperty.Demand),
        })
      } catch {
        nodes.set(id, { id, tekananM: null, demandLps: null })
      }
    }
    const pipes = new Map<string, HasilPipa>()
    for (const id of linkIds) {
      try {
        const idx = model.getLinkIndex(id)
        pipes.set(id, {
          id,
          debitLps: model.getLinkValue(idx, LinkProperty.Flow),
          kecepatanMps: model.getLinkValue(idx, LinkProperty.Velocity),
        })
      } catch {
        pipes.set(id, { id, debitLps: null, kecepatanMps: null })
      }
    }
    model.close()
    let laporan = ''
    try {
      laporan = ws.readFile('report.rpt', 'utf8')
    } catch {
      laporan = ''
    }
    return { nodes, pipes, laporan }
  } catch (e) {
    try {
      model.close()
    } catch {
      // Model mungkin belum terbuka; abaikan.
    }
    throw e instanceof Error ? e : new Error(String(e))
  }
}

/** Batas pengaman jumlah langkah solver pada satu simulasi extended period. */
const MAKS_LANGKAH_24_JAM = 10000

/**
 * Jalankan simulasi extended period (24 jam dan sejenisnya) dari teks
 * .inp yang memuat [PATTERNS] dan [TIMES], misalnya hasil
 * buatInp24Jam. Hasil dibaca per langkah hidrolik lewat
 * openH/initH/runH/nextH epanet-js 0.9.0, termasuk langkah peristiwa
 * di antara jam utuh saat tangki menyentuh batas atau kontrol pompa
 * bekerja, jadi jamList tidak selalu berjarak sama.
 *
 * Level tangki dibaca dari tekanan node tangki (head dikurangi
 * elevasi). Properti TankLevel pada engine terpin ini mengembalikan
 * level awal yang konstan sepanjang simulasi (terbukti pada tes
 * simulasi24Jam.test.ts), sedangkan tekanan node tangki dan volume
 * tangki berubah mengikuti isi tangki.
 *
 * `tankIds` adalah id node tangki yang levelnya diambil; node lain
 * levelTangkiM-nya null. Id yang tidak ada di model menghasilkan
 * nilai null pada semua titik, bukan error.
 */
export async function jalankanEpanet24Jam(
  inp: string,
  nodeIds: string[],
  linkIds: string[],
  tankIds: string[],
): Promise<HasilDeretWaktu> {
  const { Project, Workspace, NodeProperty, LinkProperty, InitHydOption } = await import('epanet-js')
  const ws = new Workspace()
  await ws.loadModule()
  const model = new Project(ws)
  try {
    ws.writeFile('model.inp', inp)
    model.open('model.inp', 'report.rpt', 'out.bin')

    const indeksNode = new Map<string, number | null>()
    for (const id of nodeIds) {
      try {
        indeksNode.set(id, model.getNodeIndex(id))
      } catch {
        indeksNode.set(id, null)
      }
    }
    const indeksLink = new Map<string, number | null>()
    for (const id of linkIds) {
      try {
        indeksLink.set(id, model.getLinkIndex(id))
      } catch {
        indeksLink.set(id, null)
      }
    }
    const tangki = new Set(tankIds)

    const jamList: number[] = []
    const nodes = new Map<string, TitikNode[]>(nodeIds.map((id) => [id, []]))
    const links = new Map<string, TitikLink[]>(linkIds.map((id) => [id, []]))

    model.openH()
    try {
      model.initH(InitHydOption.NoSave)
      let langkah = 0
      for (;;) {
        const detik = model.runH()
        jamList.push(detik / 3600)
        for (const id of nodeIds) {
          const idx = indeksNode.get(id)
          if (idx === null || idx === undefined) {
            nodes.get(id)?.push({ tekananM: null, demandLps: null, levelTangkiM: null })
          } else {
            const tekananM = model.getNodeValue(idx, NodeProperty.Pressure)
            nodes.get(id)?.push({
              tekananM,
              demandLps: model.getNodeValue(idx, NodeProperty.Demand),
              levelTangkiM: tangki.has(id) ? tekananM : null,
            })
          }
        }
        for (const id of linkIds) {
          const idx = indeksLink.get(id)
          if (idx === null || idx === undefined) {
            links.get(id)?.push({ debitLps: null, kecepatanMps: null, status: null })
          } else {
            links.get(id)?.push({
              debitLps: model.getLinkValue(idx, LinkProperty.Flow),
              kecepatanMps: model.getLinkValue(idx, LinkProperty.Velocity),
              status: model.getLinkValue(idx, LinkProperty.Status),
            })
          }
        }
        langkah++
        if (langkah > MAKS_LANGKAH_24_JAM) {
          throw new Error(
            `Simulasi berhenti setelah ${MAKS_LANGKAH_24_JAM} langkah hidrolik; persingkat durasi atau perbesar langkah hidrolik.`,
          )
        }
        if (model.nextH() <= 0) break
      }
    } finally {
      try {
        model.closeH()
      } catch {
        // Hidrolik mungkin belum terbuka; abaikan.
      }
    }
    model.close()
    let laporan = ''
    try {
      laporan = ws.readFile('report.rpt', 'utf8')
    } catch {
      laporan = ''
    }
    return { jamList, nodes, links, laporan }
  } catch (e) {
    try {
      model.close()
    } catch {
      // Model mungkin belum terbuka; abaikan.
    }
    throw e instanceof Error ? e : new Error(String(e))
  }
}

/** Batas pengaman jumlah langkah solver pada satu simulasi kualitas. */
const MAKS_LANGKAH_KUALITAS = 20000

/**
 * Jalankan simulasi kualitas air (umur air atau sisa klorin) dari teks
 * .inp extended period yang memuat [OPTIONS] QUALITY, misalnya hasil
 * buatInpKualitas. Hidrolik diselesaikan dan disimpan lebih dulu lewat
 * solveH; tanpa itu openQ ditolak solver (error 104, terbukti pada tes
 * kualitasAir.test.ts). Hasil kualitas per node dibaca per langkah
 * lewat openQ/initQ/runQ/nextQ dan NodeProperty.Quality, termasuk
 * langkah peristiwa hidrolik di antara jam utuh.
 *
 * Id yang tidak ada di model menghasilkan nilai null pada semua titik,
 * bukan error.
 */
export async function jalankanEpanetKualitas(
  inp: string,
  nodeIds: string[],
): Promise<HasilKualitas> {
  const { Project, Workspace, NodeProperty, InitHydOption } = await import('epanet-js')
  const ws = new Workspace()
  await ws.loadModule()
  const model = new Project(ws)
  try {
    ws.writeFile('model.inp', inp)
    model.open('model.inp', 'report.rpt', 'out.bin')
    model.solveH()

    const indeksNode = new Map<string, number | null>()
    for (const id of nodeIds) {
      try {
        indeksNode.set(id, model.getNodeIndex(id))
      } catch {
        indeksNode.set(id, null)
      }
    }

    const jamList: number[] = []
    const nodes = new Map<string, (number | null)[]>(nodeIds.map((id) => [id, []]))

    model.openQ()
    try {
      model.initQ(InitHydOption.NoSave)
      let langkah = 0
      for (;;) {
        const detik = model.runQ()
        jamList.push(detik / 3600)
        for (const id of nodeIds) {
          const idx = indeksNode.get(id)
          nodes
            .get(id)
            ?.push(idx === null || idx === undefined ? null : model.getNodeValue(idx, NodeProperty.Quality))
        }
        langkah++
        if (langkah > MAKS_LANGKAH_KUALITAS) {
          throw new Error(
            `Simulasi kualitas berhenti setelah ${MAKS_LANGKAH_KUALITAS} langkah solver; persingkat durasi atau perbesar langkah hidrolik.`,
          )
        }
        if (model.nextQ() <= 0) break
      }
    } finally {
      try {
        model.closeQ()
      } catch {
        // Kualitas mungkin belum terbuka; abaikan.
      }
    }
    model.close()
    let laporan = ''
    try {
      laporan = ws.readFile('report.rpt', 'utf8')
    } catch {
      laporan = ''
    }
    return { jamList, nodes, laporan }
  } catch (e) {
    try {
      model.close()
    } catch {
      // Model mungkin belum terbuka; abaikan.
    }
    throw e instanceof Error ? e : new Error(String(e))
  }
}
