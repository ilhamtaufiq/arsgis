// Logika murni untuk halaman pelanggan: validasi isian di sisi klien (mencerminkan aturan di pipa-core)
// dan selisih riwayat. Dipisah dari komponen supaya bisa diuji tanpa DOM.

import type { BarisPratinjauImpor, PelangganBaruInput, PelangganInput, RiwayatItem, StatusPelanggan } from './pelangganApi'
import { GOLONGAN } from './pelangganApi'

export type FormPelanggan = {
  nama: string
  alamat: string
  nomorMeter: string
  golongan: string
  status: StatusPelanggan
  srId: number | null
  /** Kecamatan terpilih; desa disaring dari kecamatan ini. */
  kecamatan: string
  desaId: number | null
  dusun: string
  noHp: string
  rt: string
  rw: string
}

/**
 * Nomor HP Indonesia yang wajar, mencerminkan aturan pipa-core: diawali 0
 * atau +62/62, digit dengan spasi/tanda hubung, total 9-15 digit.
 */
export function validNoHp(s: string): boolean {
  const t = s.trim()
  if (t.length > 20) return false
  const tanpaPlus = t.startsWith('+') ? t.slice(1) : t
  if (tanpaPlus.includes('+') || !/^[0-9][0-9 -]*[0-9]$/.test(tanpaPlus)) return false
  if (/  |--| -|- /.test(tanpaPlus)) return false
  const digit = tanpaPlus.replace(/[^0-9]/g, '')
  if (digit.length < 9 || digit.length > 15) return false
  return t.startsWith('+') ? digit.startsWith('62') : digit.startsWith('0') || digit.startsWith('62')
}

/**
 * Pesan galat pertama, atau null bila isian boleh dikirim. Validasi final
 * tetap di server. `wajibSr` false untuk form pelanggan dengan titik SR baru
 * di peta, yang SR-nya dibuat bersama pelanggan.
 */
export function validasiFormPelanggan(f: FormPelanggan, wajibSr = true): string | null {
  const nama = f.nama.trim()
  if (nama.length < 2) return 'Nama pelanggan minimal 2 karakter.'
  if (nama.length > 120) return 'Nama pelanggan maksimal 120 karakter.'
  if (f.alamat.trim().length > 255) return 'Alamat maksimal 255 karakter.'
  const meter = f.nomorMeter.trim()
  if (meter.length > 32) return 'Nomor meter maksimal 32 karakter.'
  if (meter && !/^[A-Za-z0-9\-/.]+$/.test(meter)) return "Nomor meter hanya boleh huruf, angka, '-', '/', atau '.'."
  if (!GOLONGAN.some((g) => g.value === f.golongan)) return 'Pilih golongan tarif.'
  if (f.dusun.trim().length > 100) return 'Dusun maksimal 100 karakter.'
  if (f.noHp.trim() && !validNoHp(f.noHp)) {
    return 'Nomor HP harus nomor Indonesia yang wajar, misalnya 081234567890 atau +6281234567890.'
  }
  for (const [nilai, label] of [
    [f.rt, 'RT'],
    [f.rw, 'RW'],
  ] as const) {
    const t = nilai.trim()
    if (t && (t.length > 6 || !/^[A-Za-z0-9]+$/.test(t))) {
      return `${label} harus teks alfanumerik maksimal 6 karakter, misalnya 001.`
    }
  }
  if (wajibSr && f.srId === null) return 'Pilih titik SR yang dilayani.'
  return null
}

export function kePayload(f: FormPelanggan): PelangganInput {
  return {
    nama: f.nama.trim(),
    alamat: f.alamat.trim() || null,
    nomor_meter: f.nomorMeter.trim() || null,
    golongan_tarif: f.golongan,
    status: f.status,
    sr_feature_id: f.srId as number,
    desa_id: f.desaId,
    dusun: f.dusun.trim() || null,
    no_hp: f.noHp.trim() || null,
    rt: f.rt.trim() || null,
    rw: f.rw.trim() || null,
  }
}

/** Payload pelanggan dengan titik SR baru di koordinat hasil klik peta. */
export function kePayloadBaru(f: FormPelanggan, networkId: number, lat: number, lng: number): PelangganBaruInput {
  const { sr_feature_id: _sr, ...sisa } = kePayload(f)
  return { ...sisa, network_id: networkId, lat, lng }
}

/** Daftar nama field yang berbeda antara dua keadaan riwayat. Dipakai untuk menampilkan perubahan. */
export function fieldBerubah(item: RiwayatItem): string[] {
  if (item.aksi === 'tambah' || !item.sebelum || !item.sesudah) return []
  const kunci = new Set([...Object.keys(item.sebelum), ...Object.keys(item.sesudah)])
  return [...kunci].filter((k) => JSON.stringify(item.sebelum?.[k]) !== JSON.stringify(item.sesudah?.[k]))
}

export const LABEL_FIELD: Record<string, string> = {
  nama: 'Nama',
  alamat: 'Alamat',
  nomor_meter: 'Nomor meter',
  golongan_tarif: 'Golongan tarif',
  status: 'Status',
  sr_feature_id: 'Titik SR',
  desa_id: 'Desa',
  dusun: 'Dusun',
  no_hp: 'Nomor HP',
  rt: 'RT',
  rw: 'RW',
}

/** Ringkasan pratinjau impor untuk tampilan; angka sama dengan ringkasan server. */
export function ringkasanPratinjau(baris: BarisPratinjauImpor[]): {
  total: number
  valid: number
  invalid: number
  duplikatMeter: number
} {
  const valid = baris.filter((b) => b.valid).length
  return {
    total: baris.length,
    valid,
    invalid: baris.length - valid,
    duplikatMeter: baris.filter((b) => b.alasan.some((a) => a.includes('duplikat') || a.includes('sudah dipakai')))
      .length,
  }
}

/** Daftar kecamatan unik terurut dari data desa. */
export function daftarKecamatan(desa: { kecamatan: string }[]): string[] {
  return [...new Set(desa.map((d) => d.kecamatan))].sort((a, b) => a.localeCompare(b, 'id'))
}

/** Desa dalam satu kecamatan; kecamatan kosong berarti belum dipilih. */
export function desaDiKecamatan<T extends { kecamatan: string }>(desa: T[], kecamatan: string): T[] {
  return kecamatan ? desa.filter((d) => d.kecamatan === kecamatan) : []
}
