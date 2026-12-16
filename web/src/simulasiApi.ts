import type { AsumsiSimulasi, AsetImpor } from './simulasi'

/** Klien API simulasi EPANET tersimpan dan impor aset .inp. Semua butuh peran editor/admin. */

export type SimulasiTersimpan = {
  id: number
  network_id: number
  unit_spam_id: number | null
  nama_unit: string | null
  nama: string
  sumber: 'jaringan_arsgis' | 'impor_inp' | 'gambar_sendiri' | 'impor_peta'
  inp?: string
  asumsi: Partial<AsumsiSimulasi>
  ringkasan: Record<string, unknown>
  dibuat_oleh: string
  created_at: string
  updated_at: string
}

async function bacaError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string }
    return body.error ?? `Permintaan gagal (${res.status})`
  } catch {
    return `Permintaan gagal (${res.status})`
  }
}

export async function simpanSimulasi(input: {
  networkId: number
  nama: string
  sumber: 'jaringan_arsgis' | 'impor_inp' | 'gambar_sendiri' | 'impor_peta'
  inp: string
  asumsi: AsumsiSimulasi
  ringkasan: Record<string, unknown>
}): Promise<SimulasiTersimpan> {
  const res = await fetch('/api/v1/simulasi', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      network_id: input.networkId,
      nama: input.nama,
      sumber: input.sumber,
      inp: input.inp,
      asumsi: input.asumsi,
      ringkasan: input.ringkasan,
    }),
  })
  if (!res.ok) throw new Error(await bacaError(res))
  const body = (await res.json()) as { data: SimulasiTersimpan }
  return body.data
}

export async function daftarSimulasi(networkId: number): Promise<SimulasiTersimpan[]> {
  const res = await fetch(`/api/v1/simulasi?network_id=${networkId}`)
  if (!res.ok) throw new Error(await bacaError(res))
  const body = (await res.json()) as { data: SimulasiTersimpan[] }
  return body.data
}

export async function detailSimulasi(id: number): Promise<SimulasiTersimpan> {
  const res = await fetch(`/api/v1/simulasi/${id}`)
  if (!res.ok) throw new Error(await bacaError(res))
  const body = (await res.json()) as { data: SimulasiTersimpan }
  return body.data
}

export async function hapusSimulasi(id: number): Promise<void> {
  const res = await fetch(`/api/v1/simulasi/${id}`, { method: 'DELETE' })
  if (!res.ok) throw new Error(await bacaError(res))
}

export type HasilImporAset = {
  batch_id: number
  ditulis: number
  dilewati_luar_batas: number
  per_jenis: Record<string, number>
}

/** Galat duplikat impor: berkas .inp yang sama sudah pernah di-commit. */
export class ImporDuplikat extends Error {
  batchId: number
  namaFile: string
  constructor(pesan: string, batchId: number, namaFile: string) {
    super(pesan)
    this.batchId = batchId
    this.namaFile = namaFile
  }
}

export async function imporAsetEpanet(input: {
  networkId: number
  namaFile: string
  inp: string
  izinkanGanda: boolean
  aset: AsetImpor[]
}): Promise<HasilImporAset> {
  const res = await fetch('/api/v1/imports/epanet', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      network_id: input.networkId,
      nama_file: input.namaFile,
      inp: input.inp,
      izinkan_ganda: input.izinkanGanda,
      aset: input.aset,
    }),
  })
  if (res.status === 409) {
    const body = (await res.json()) as {
      error?: string
      duplikat?: { batch_id: number; nama_file: string }
    }
    throw new ImporDuplikat(
      body.error ?? 'Berkas ini sudah pernah diimpor.',
      body.duplikat?.batch_id ?? 0,
      body.duplikat?.nama_file ?? input.namaFile,
    )
  }
  if (!res.ok) throw new Error(await bacaError(res))
  const body = (await res.json()) as { data: HasilImporAset }
  return body.data
}
