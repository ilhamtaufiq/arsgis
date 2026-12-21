import type { FeatureType } from '../types'

/** Agregat beranda satu unit dari GET /api/v1/kpspam/dashboard. */
export type DashboardKpspam = {
  network_id: number
  nama: string
  unit_spam_id: number | null
  desa_id: number | null
  pipa_per_diameter: { diameter_mm: number | null; jumlah: number; panjang_m: number }[]
  pipa_jumlah: number
  pipa_panjang_m: number
  sr_jumlah: number
  pelanggan_aktif: number
  pelanggan_putus: number
  aset_per_jenis: { feature_type: string; jumlah: number }[]
  perlu_dilengkapi: {
    sr_tanpa_pelanggan: number
    pelanggan_tanpa_meter: number
    aset_rusak: number
    gangguan_terbuka: number
  }
  gangguan_terbaru: {
    id: number
    jenis: string
    status: string
    deskripsi: string
    pelapor: string
    dilaporkan_pada: string
    feature_id: number | null
    aset_nama: string | null
    aset_jenis: string | null
  }[]
}

/** Satu baris daftar aset unit dari GET /api/v1/kpspam/aset. */
export type AsetUnit = {
  id: number
  kode_aset: string
  nama: string | null
  feature_type: FeatureType
  kondisi: string | null
  status: string
  diameter_mm: number | null
  material: string | null
  tahun_pasang: number | null
  tahun_bangun: number | null
  kapasitas_m3: number | null
  debit_lps: number | null
  head_m: number | null
  daya_kw: number | null
  kedalaman_m: number | null
  jenis_pompa: string | null
  elevasi_m: number | null
  sumber_dana: string | null
  lon: number | null
  lat: number | null
}

export type FilterAsetUnit = {
  q?: string
  jenis?: string
  kondisi?: string
  page?: number
  limit?: number
}

async function bacaJson<T>(res: Response, gagal: string): Promise<T> {
  if (!res.ok) {
    // Pesan backend (mis. unit bukan tugas, belum ditugaskan) ditampilkan apa adanya.
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    throw new Error(body?.error ?? `${gagal} (${res.status})`)
  }
  return (await res.json()) as T
}

export async function fetchDashboardKpspam(networkId: number): Promise<DashboardKpspam> {
  const res = await fetch(`/api/v1/kpspam/dashboard?network_id=${networkId}`)
  const body = await bacaJson<{ data: DashboardKpspam }>(res, 'Dasbor unit gagal dimuat')
  return body.data
}

export async function fetchAsetUnit(
  networkId: number,
  filter: FilterAsetUnit,
): Promise<{ data: AsetUnit[]; total: number; page: number; limit: number }> {
  const params = new URLSearchParams({ network_id: String(networkId) })
  if (filter.q) params.set('q', filter.q)
  if (filter.jenis) params.set('jenis', filter.jenis)
  if (filter.kondisi) params.set('kondisi', filter.kondisi)
  if (filter.page) params.set('page', String(filter.page))
  if (filter.limit) params.set('limit', String(filter.limit))
  const res = await fetch(`/api/v1/kpspam/aset?${params}`)
  const body = await bacaJson<{
    data: AsetUnit[]
    meta: { total: number; page: number; limit: number }
  }>(res, 'Daftar aset gagal dimuat')
  return { data: body.data, total: body.meta.total, page: body.meta.page, limit: body.meta.limit }
}
