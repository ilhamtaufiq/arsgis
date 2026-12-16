import type { HasilNode, HasilPipa } from './simulasi'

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
