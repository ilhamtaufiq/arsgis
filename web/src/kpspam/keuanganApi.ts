// Klien API keuangan KPSPAM (/api/v1/kpspam/keuangan/*). Semua uang integer
// rupiah dan volume integer m3, sama seperti backend.

export type Tarif = {
  id: number
  network_id: number
  golongan_tarif: string
  berlaku_mulai: string
  abonemen_rp: number
  batas_blok1_m3: number
  tarif_blok1_rp_per_m3: number
  tarif_blok2_rp_per_m3: number
  pemakaian_minimum_m3: number
  denda_jenis: string
  denda_nilai: number
  tanggal_jatuh_tempo: number
  dibuat_oleh: string
  dibuat_pada: string
}

export type TarifBaru = Omit<Tarif, 'id' | 'network_id' | 'dibuat_oleh' | 'dibuat_pada'>

export type Bacaan = {
  pelanggan_id: number
  nama: string
  dusun: string | null
  golongan_tarif: string
  nomor_meter: string | null
  bacaan_id: number | null
  stand_awal: number
  ada_bacaan_sebelumnya: boolean
  stand_akhir: number | null
  pemakaian_m3: number | null
  pemakaian_sebelumnya_m3: number | null
  status: string
  anomali_alasan: string | null
  catatan: string | null
  petugas: string | null
  dicatat_pada: string | null
  koreksi_alasan: string | null
  dikoreksi_oleh: string | null
  dikoreksi_pada: string | null
  tagihan_sudah_terbit: boolean
}

export type Tagihan = {
  id: number
  network_id: number
  pelanggan_id: number
  nama: string
  dusun: string | null
  nomor_meter: string | null
  periode: string
  golongan_tarif: string
  pemakaian_m3: number
  pemakaian_ditagih_m3: number
  abonemen_rp: number
  blok1_m3: number
  tarif_blok1_rp_per_m3: number
  blok1_rp: number
  blok2_m3: number
  tarif_blok2_rp_per_m3: number
  blok2_rp: number
  denda_jenis: string
  denda_nilai: number
  denda_rp: number
  denda_dikenai_pada: string | null
  tanggal_jatuh_tempo: string
  total_rp: number
  terbayar_rp: number
  sisa_rp: number
  status: string
  diterbitkan_oleh: string
  diterbitkan_pada: string
  batal_alasan: string | null
  dibatalkan_oleh: string | null
  dibatalkan_pada: string | null
}

export type Alokasi = {
  id: number
  pembayaran_id: number
  tagihan_id: number
  nomor_kwitansi: string
  tanggal_pembayaran: string
  periode_tagihan: string
  jumlah_rp: number
  status: string
}

export type TagihanDetail = Tagihan & { alokasi: Alokasi[] }

export type PratinjauTagihan = {
  pelanggan_id: number
  nama: string
  dusun: string | null
  golongan_tarif: string
  nomor_meter: string | null
  status: string
  alasan: string | null
  pemakaian_m3: number | null
  pemakaian_ditagih_m3: number | null
  abonemen_rp: number | null
  blok1_m3: number | null
  blok1_rp: number | null
  blok2_m3: number | null
  blok2_rp: number | null
  total_rp: number | null
  saldo_kredit_rp: number
}

export type Pembayaran = {
  id: number
  network_id: number
  network_nama: string
  pelanggan_id: number
  nama: string
  dusun: string | null
  nomor_meter: string | null
  tanggal: string
  jumlah_rp: number
  metode: string
  penerima: string | null
  dicatat_oleh: string
  dicatat_pada: string
  nomor_kwitansi: string
  sisa_kredit_rp: number
  void_alasan: string | null
  divoid_oleh: string | null
  divoid_pada: string | null
}

export type PembayaranDetail = Pembayaran & { alokasi: Alokasi[] }

export type Kas = {
  id: number
  network_id: number
  tanggal: string
  jenis: string
  kategori: string
  jumlah_rp: number
  keterangan: string
  pembayaran_id: number | null
  nomor_kwitansi: string | null
  dibuat_oleh: string
  dibuat_pada: string
  void_alasan: string | null
  divoid_oleh: string | null
  divoid_pada: string | null
}

export type PelangganKeuangan = {
  id: number
  nama: string
  dusun: string | null
  golongan_tarif: string
  status: string
  nomor_meter: string | null
  sisa_tagihan_rp: number
  saldo_kredit_rp: number
}

export type LaporanBulan = {
  periode: string
  diterbitkan_rp: number
  terbayar_rp: number
  pembayaran_diterima_rp: number
  kolektibilitas_persen_x10: number | null
  tunggakan_akhir_rp: number
  kas_masuk_rp: number
  kas_keluar_rp: number
  saldo_kas_akhir_rp: number
  total_pemakaian_m3: number
  pelanggan_tertagih: number
}

export type RingkasanKeuangan = {
  periode: string
  laporan: LaporanBulan
  tunggakan_total_rp: number
  total_belum_lunas_rp: number
  saldo_kas_rp: number
  grafik_kas_6_bulan: { periode: string; masuk_rp: number; keluar_rp: number }[]
  tunggakan: {
    pelanggan_id: number
    nama: string
    dusun: string | null
    periode_tertertua: string
    jumlah_rp: number
    bulan_menunggak: number
  }[]
  tunggakan_per_dusun: { dusun: string; pelanggan: number; jumlah_rp: number }[]
}

export type HasilBarisCsv = {
  nomor_baris: number
  nomor_meter: string | null
  nama: string | null
  stand_akhir: number | null
  pelanggan_id: number | null
  valid: boolean
  alasan: string[]
}

async function bacaJson<T>(res: Response, gagal: string): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    throw new Error(body?.error ?? `${gagal} (${res.status})`)
  }
  return (await res.json()) as T
}

async function ambil<T>(url: string, gagal: string): Promise<T> {
  const body = await bacaJson<{ data: T }>(await fetch(url), gagal)
  return body.data
}

async function kirim<T>(url: string, payload: unknown, gagal: string): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const body = await bacaJson<{ data: T }>(res, gagal)
  return body.data
}

const dasar = '/api/v1/kpspam/keuangan'
const q = (networkId: number, periode?: string) =>
  `network_id=${networkId}${periode ? `&periode=${periode}` : ''}`

export const fetchRingkasan = (networkId: number, periode: string) =>
  ambil<RingkasanKeuangan>(`${dasar}/ringkasan?${q(networkId, periode)}`, 'Ringkasan keuangan gagal dimuat')

export const fetchTarif = (networkId: number, periode: string) =>
  ambil<{ berlaku: Tarif[]; riwayat: Tarif[]; golongan: string[] }>(
    `${dasar}/tarif?${q(networkId, periode)}`,
    'Tarif gagal dimuat',
  )

export const tambahTarif = (networkId: number, tarif: TarifBaru) =>
  kirim<Tarif>(`${dasar}/tarif`, { network_id: networkId, ...tarif }, 'Versi tarif gagal disimpan')

export const fetchBacaan = (networkId: number, periode: string) =>
  ambil<Bacaan[]>(`${dasar}/bacaan?${q(networkId, periode)}`, 'Bacaan meter gagal dimuat')

export type IsianBacaan = {
  pelanggan_id: number
  stand_awal?: number
  stand_akhir: number
  catatan?: string
  koreksi_alasan?: string
}

export const simpanBacaanMassal = (networkId: number, periode: string, baris: IsianBacaan[]) =>
  fetch(`${dasar}/bacaan/massal`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ network_id: networkId, periode, baris }),
  }).then((res) =>
    bacaJson<{ data: { pelanggan_id: number; valid: boolean; alasan: string[] }[]; meta: { tersimpan: number } }>(
      res,
      'Bacaan gagal disimpan',
    ),
  )

export const pratinjauImporBacaan = (networkId: number, periode: string, csv: string) =>
  fetch(`${dasar}/bacaan/impor/pratinjau`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ network_id: networkId, periode, csv }),
  }).then((res) => bacaJson<{ data: HasilBarisCsv[]; meta: { valid: number } }>(res, 'Pratinjau impor gagal'))

export const imporBacaan = (networkId: number, periode: string, csv: string) =>
  fetch(`${dasar}/bacaan/impor`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ network_id: networkId, periode, csv }),
  }).then((res) => bacaJson<{ data: HasilBarisCsv[]; meta: { tersimpan: number } }>(res, 'Impor bacaan gagal'))

export const fetchTagihan = (networkId: number, periode: string) =>
  ambil<Tagihan[]>(`${dasar}/tagihan?${q(networkId, periode)}`, 'Tagihan gagal dimuat')

export const fetchTagihanDetail = (id: number) =>
  ambil<TagihanDetail>(`${dasar}/tagihan/${id}`, 'Detail tagihan gagal dimuat')

export const pratinjauTagihan = (networkId: number, periode: string) =>
  fetch(`${dasar}/tagihan/pratinjau`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ network_id: networkId, periode }),
  }).then((res) =>
    bacaJson<{ data: PratinjauTagihan[]; meta: { siap: number; dilewati: number; total_rp: number } }>(
      res,
      'Pratinjau tagihan gagal',
    ),
  )

export const terbitTagihan = (networkId: number, periode: string) =>
  kirim<{ diterbitkan: Tagihan[]; dilewati: PratinjauTagihan[]; total_diterbitkan_rp: number }>(
    `${dasar}/tagihan/terbit`,
    { network_id: networkId, periode },
    'Tagihan gagal diterbitkan',
  )

export const batalTagihan = (id: number, alasan: string) =>
  kirim<Tagihan>(`${dasar}/tagihan/${id}/batal`, { alasan }, 'Tagihan gagal dibatalkan')

export const fetchPelangganKeuangan = (networkId: number) =>
  ambil<PelangganKeuangan[]>(`${dasar}/pelanggan?${q(networkId)}`, 'Daftar pelanggan gagal dimuat')

export const fetchPembayaran = (networkId: number, periode: string) =>
  ambil<Pembayaran[]>(`${dasar}/pembayaran?${q(networkId, periode)}`, 'Pembayaran gagal dimuat')

export const tambahPembayaran = (
  networkId: number,
  isian: { pelanggan_id: number; tanggal: string; jumlah_rp: number; metode: string; penerima?: string },
) => kirim<PembayaranDetail>(`${dasar}/pembayaran`, { network_id: networkId, ...isian }, 'Pembayaran gagal dicatat')

export const fetchPembayaranDetail = (id: number) =>
  ambil<PembayaranDetail>(`${dasar}/pembayaran/${id}`, 'Kwitansi gagal dimuat')

export const voidPembayaran = (id: number, alasan: string) =>
  kirim<PembayaranDetail>(`${dasar}/pembayaran/${id}/void`, { alasan }, 'Pembayaran gagal di-void')

export const fetchKas = (networkId: number, periode: string, kategori?: string) =>
  fetch(`${dasar}/kas?${q(networkId, periode)}${kategori ? `&kategori=${kategori}` : ''}`).then((res) =>
    bacaJson<{ data: Kas[]; meta: { saldo_rp: number } }>(res, 'Buku kas gagal dimuat'),
  )

export const tambahKas = (
  networkId: number,
  isian: { tanggal: string; jenis: string; kategori: string; jumlah_rp: number; keterangan: string },
) => kirim<Kas>(`${dasar}/kas`, { network_id: networkId, ...isian }, 'Baris kas gagal dicatat')

export const voidKas = (id: number, alasan: string) =>
  kirim<Kas>(`${dasar}/kas/${id}/void`, { alasan }, 'Baris kas gagal di-void')

export const fetchLaporan = (networkId: number, periode: string) =>
  ambil<LaporanBulan[]>(`${dasar}/laporan?${q(networkId, periode)}`, 'Laporan gagal dimuat')

export const urlEksporBacaan = (networkId: number, periode: string) =>
  `${dasar}/bacaan/ekspor?${q(networkId, periode)}`
export const urlEksporTunggakan = (networkId: number, periode: string) =>
  `${dasar}/tunggakan/ekspor?${q(networkId, periode)}`
export const urlEksporLaporan = (networkId: number, periode: string) =>
  `${dasar}/laporan/ekspor?${q(networkId, periode)}`
