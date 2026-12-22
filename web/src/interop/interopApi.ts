// Klien API interoperabilitas (/api/v1/interop*, /api/v1/publik*,
// /api/v1/ogc*, /api/v1/wfs; penyesuaian KAK tahap 5). Ekspor SIMAMAD
// mengikuti izin BacaSimamad dan scope unit; ekspor GeoPackage hanya
// editor/admin/kpspam; metadata diubah admin saja. Endpoint publik
// agregat dan layer terverifikasi tidak memuat titik SR atau data
// pelanggan perorangan.

export type MetadataLayer = {
  kode: string
  judul: string
  keterangan: string | null
  sumber: string
  penanggung_jawab: string
  lisensi: string
  atribusi: string
  publik: boolean
  diperbarui_oleh: string
  diperbarui_pada: string
}

export type IsianMetadata = {
  judul: string | null
  keterangan: string | null
  sumber: string | null
  penanggung_jawab: string | null
  lisensi: string | null
  atribusi: string | null
}

async function bacaJson<T>(res: Response, gagal: string): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    throw new Error(body?.error ?? `${gagal} (${res.status})`)
  }
  return (await res.json()) as T
}

/** URL unduhan ekspor SIMAMAD; resmi hanya data terverifikasi. */
export function urlEksporSimamad(format: 'csv' | 'xlsx', hanyaResmi: boolean): string {
  const params = new URLSearchParams({ format })
  if (hanyaResmi) params.set('resmi', '1')
  return `/api/v1/interop/ekspor-simamad?${params.toString()}`
}

export const URL_EKSPOR_GEOPACKAGE = '/api/v1/interop/ekspor-geopackage'

export async function fetchMetadataLayer(): Promise<MetadataLayer[]> {
  const res = await fetch('/api/v1/interop/metadata')
  const body = await bacaJson<{ data: MetadataLayer[] }>(res, 'Metadata layer gagal dimuat')
  return body.data
}

export async function ubahMetadataLayer(
  kode: string,
  isian: IsianMetadata,
): Promise<MetadataLayer> {
  const res = await fetch(`/api/v1/interop/metadata/${encodeURIComponent(kode)}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(isian),
  })
  const body = await bacaJson<{ data: MetadataLayer }>(res, 'Metadata layer gagal disimpan')
  return body.data
}
