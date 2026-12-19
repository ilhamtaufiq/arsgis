import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchImports, ImportApiError } from './importApi'

const batch = {
  id: 3,
  nama_file: 'pipa-desa.kml',
  status: 'committed',
  created_at: '2026-12-19T15:00:00Z',
  dibuat_oleh: 'editor',
  pekerjaan_nama: 'Paket A',
}

function respons(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('fetchImports', () => {
  it('mengambil GET /api/v1/imports dan mengembalikan daftar batch', async () => {
    const fetchMock = vi.fn(async () => respons({ data: [batch] }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchImports()).resolves.toEqual([batch])
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/imports', expect.anything())
  })

  it('keadaan kosong dikembalikan sebagai daftar kosong', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => respons({ data: [] })))
    await expect(fetchImports()).resolves.toEqual([])
  })

  it('galat server menjadi ImportApiError tanpa pesan 405 mentah ke UI riwayat', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => respons({ error: 'kesalahan internal' }, 500)))
    const galat = await fetchImports().catch((e: unknown) => e)
    expect(galat).toBeInstanceOf(ImportApiError)
    expect((galat as ImportApiError).status).toBe(500)
    expect((galat as Error).message).toBe('kesalahan internal')
  })
})
