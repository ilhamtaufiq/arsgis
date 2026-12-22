// Klien API pipeline lapangan QField/QGIS (/api/v1/kpspam/lapangan*).
// Paket berisi titik SR, jadi endpoint ini hanya untuk editor, admin,
// dan akun kpspam (unit tugasnya); backend yang menegakkan.

import type { RingkasanImpor } from './lapanganLogika'

export type BatchLapangan = {
  id: number
  network_id: number
  nama_unit: string
  desa_nama: string | null
  kecamatan: string | null
  nama_file: string
  format: string
  status: string
  ringkasan: RingkasanImpor
  status_verifikasi_sebelum: string | null
  status_verifikasi_sesudah: string | null
  dibuat_oleh: string
  dibuat_pada: string
  commit_oleh: string | null
  commit_pada: string | null
}

export type BarisLapangan = {
  id: number
  layer: string
  feature_type: string
  arsgis_id: number | null
  kode_aset: string | null
  nama: string | null
  klasifikasi: string
  alasan: string[]
  perubahan: string[]
  peringatan: string[]
  hasil_commit: string | null
  hasil_alasan: string | null
  feature_id_hasil: number | null
}

export type DetailBatchLapangan = {
  batch: BatchLapangan
  baris: BarisLapangan[]
  baris_dipotong: boolean
}

export type HasilCommitLapangan = {
  batch: BatchLapangan
  diterapkan: number
  dilewati: number
  status_verifikasi_sebelum: string
  status_verifikasi_sesudah: string
}

async function bacaJson<T>(res: Response, gagal: string): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    throw new Error(body?.error ?? `${gagal} (${res.status})`)
  }
  return (await res.json()) as T
}

/** URL unduh paket lapangan satu unit (`gpkg` bawaan atau `geojson`). */
export function urlPaketLapangan(networkId: number, format: 'gpkg' | 'geojson'): string {
  return `/api/v1/kpspam/lapangan/paket?network_id=${networkId}&format=${format}`
}

export async function fetchDaftarImporLapangan(
  networkId: number,
): Promise<BatchLapangan[]> {
  const res = await fetch(`/api/v1/kpspam/lapangan/impor?network_id=${networkId}`)
  const body = await bacaJson<{ data: BatchLapangan[] }>(
    res,
    'Daftar impor lapangan gagal dimuat',
  )
  return body.data
}

export async function fetchDetailImporLapangan(
  id: number,
): Promise<DetailBatchLapangan> {
  const res = await fetch(`/api/v1/kpspam/lapangan/impor/${id}`)
  const body = await bacaJson<{ data: DetailBatchLapangan }>(
    res,
    'Detail impor lapangan gagal dimuat',
  )
  return body.data
}

/** Unggah hasil lapangan masuk staging; responsnya pratinjau klasifikasi. */
export async function unggahImporLapangan(
  networkId: number,
  berkas: File,
): Promise<DetailBatchLapangan> {
  const params = new URLSearchParams({
    network_id: String(networkId),
    nama_file: berkas.name,
  })
  const res = await fetch(`/api/v1/kpspam/lapangan/impor?${params}`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body: berkas,
  })
  const body = await bacaJson<{ data: DetailBatchLapangan }>(
    res,
    'Hasil lapangan gagal diunggah',
  )
  return body.data
}

export async function commitImporLapangan(
  id: number,
): Promise<HasilCommitLapangan> {
  const res = await fetch(`/api/v1/kpspam/lapangan/impor/${id}/commit`, {
    method: 'POST',
  })
  const body = await bacaJson<{ data: HasilCommitLapangan }>(
    res,
    'Commit impor lapangan gagal',
  )
  return body.data
}

export async function batalImporLapangan(id: number): Promise<BatchLapangan> {
  const res = await fetch(`/api/v1/kpspam/lapangan/impor/${id}/batal`, {
    method: 'POST',
  })
  const body = await bacaJson<{ data: BatchLapangan }>(
    res,
    'Pembatalan impor lapangan gagal',
  )
  return body.data
}
