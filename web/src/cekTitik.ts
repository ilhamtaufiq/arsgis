/** Cek titik layanan: konteks wilayah dan aset terpetakan terdekat dari satu titik klik. */

export type StatusCekTitik =
  | 'dekat_jaringan'
  | 'jauh_dari_jaringan'
  | 'belum_ada_jaringan_desa'
  | 'di_luar_wilayah'

export type AsetTerdekat = {
  id: number
  kode_aset: string
  nama: string | null
  jenis: string
  diameter_mm: number | null
  network_id: number
  jaringan_nama: string
  unit_spam_id: number | null
  unit_nama: string | null
  jarak_m: number
}

export type HasilCekTitik = {
  lat: number
  lng: number
  desa: { id: number; nama: string; kecamatan: string } | null
  units: { id: number; nama: string | null; sistem_layanan: string | null }[]
  pipa_terdekat: AsetTerdekat | null
  sumber_terdekat: AsetTerdekat | null
  sr_terdekat: AsetTerdekat | null
  jaringan_desa_ada: boolean | null
  status: StatusCekTitik
  radius_m: number
}

export async function fetchCekTitik(lat: number, lng: number, signal?: AbortSignal): Promise<HasilCekTitik> {
  const params = new URLSearchParams({ lat: lat.toFixed(6), lng: lng.toFixed(6) })
  const res = await fetch(`/api/v1/cek-titik?${params}`, { signal })
  if (!res.ok) throw new Error(`Cek titik gagal dimuat (${res.status})`)
  const body = (await res.json()) as { data: HasilCekTitik }
  return body.data
}

/**
 * Label status indikasi. Sengaja tidak memakai kata "terlayani": status ini
 * hanya membaca jarak ke jaringan yang sudah terpetakan, jaringan yang belum
 * terpetakan tidak terlihat.
 */
export function labelStatusCek(status: StatusCekTitik): { judul: string; keterangan: string } {
  switch (status) {
    case 'dekat_jaringan':
      return {
        judul: 'Dekat jaringan terpetakan',
        keterangan: 'Ada pipa terpetakan di dekat titik ini. Sambungan tetap perlu dicek ke unit SPAM setempat.',
      }
    case 'jauh_dari_jaringan':
      return {
        judul: 'Jauh dari jaringan terpetakan',
        keterangan: 'Pipa terpetakan terdekat berada cukup jauh dari titik ini.',
      }
    case 'belum_ada_jaringan_desa':
      return {
        judul: 'Belum ada jaringan terpetakan di desa ini',
        keterangan: 'Desa ini belum punya pipa yang terpetakan di arsgis. Jaringannya mungkin ada, tetapi belum masuk peta.',
      }
    case 'di_luar_wilayah':
      return {
        judul: 'Di luar wilayah Cianjur',
        keterangan: 'Titik ini berada di luar batas desa Kabupaten Cianjur yang termuat.',
      }
  }
}

/** Koordinat untuk disalin: "lat, lng" enam desimal, format yang diterima Google Maps dan sejenisnya. */
export function formatKoordinat(lat: number, lng: number): string {
  return `${lat.toFixed(6)}, ${lng.toFixed(6)}`
}
