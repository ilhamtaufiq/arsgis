import { formatRupiah } from '../format'
import type { AlokasiOp, DesaPilihan, Sdm } from './profilApi'

// Logika murni tab Profil KPSPAM, dipisah supaya bisa dites tanpa React.
// Aturan yang menentukan tetap di backend (pipa-core::profil); di sini hanya
// label, format, dan pemeriksaan awal formulir.

export const LABEL_JENIS_PENGELOLA: Record<string, string> = {
  kelompok_masyarakat: 'Kelompok Masyarakat',
  bumdes: 'BUMDes',
  koperasi: 'Koperasi',
  pemerintah_desa: 'Pemerintah Desa',
  lainnya: 'Lainnya',
}

export const LABEL_KONDISI_KINERJA: Record<string, string> = {
  sehat: 'Sehat',
  kurang_sehat: 'Kurang Sehat',
  tidak_sehat: 'Tidak Sehat',
  belum_dinilai: 'Belum Dinilai',
}

export const LABEL_PENDAMPING_RPAM: Record<string, string> = {
  dinas: 'Ada pendamping — Dinas',
  pdam: 'Ada pendamping — PDAM',
  konsultan: 'Ada pendamping — Konsultan',
  swadaya: 'Swadaya (tanpa pendamping)',
  tidak_ada: 'Tidak ada pendamping',
  belum: 'Belum menyusun RPAM',
}

export const LABEL_SUMBER_DANA_OP: Record<string, string> = {
  apbd: 'APBD',
  apbdes: 'APBDes',
  iuran: 'Iuran pelanggan',
  swadaya: 'Swadaya',
  lainnya: 'Lainnya',
}

export const LABEL_DOKUMEN_KHUSUS: Record<string, string> = {
  renbis: 'Rencana Bisnis (Renbis)',
  peraturan_klasifikasi: 'Peraturan Klasifikasi Pelanggan',
  audit_internal: 'Dokumen audit internal',
  audit_eksternal: 'Dokumen audit eksternal',
}

export const LABEL_GOLONGAN_TARIF: Record<string, string> = {
  sosial: 'Sosial',
  rumah_tangga: 'Rumah tangga',
  niaga: 'Niaga',
  industri: 'Industri',
  khusus: 'Khusus',
}

/**
 * Rupiah profil: null atau 0 berarti belum diisi, ditampilkan sebagai
 * "Belum diisi", bukan Rp0.
 */
export function rupiahAtauBelumDiisi(n: number | null | undefined): string {
  return n === null || n === undefined || n === 0 ? 'Belum diisi' : formatRupiah(n)
}

/** Isian angka formulir: kosong menjadi null, selain itu integer. */
export function angkaAtauNull(teks: string): number | null {
  const bersih = teks.replace(/[^\d-]/g, '')
  if (bersih === '' || bersih === '-') return null
  const n = Number(bersih)
  return Number.isInteger(n) ? n : null
}

export type IsianDokumenKhusus = {
  ada: boolean
  legalitas: string
  periodeAwal: string
  periodeAkhir: string
  tanggalDokumen: string
  punyaBerkas: boolean
  berkasDipilih: boolean
}

/**
 * Pemeriksaan awal dokumen khusus sebelum kirim. Mengembalikan pesan galat
 * pertama, atau null bila siap. Backend memeriksa ulang aturan yang sama.
 */
export function galatDokumenKhusus(jenis: string, isian: IsianDokumenKhusus): string | null {
  if (!isian.ada) return null
  const label = LABEL_DOKUMEN_KHUSUS[jenis] ?? jenis
  if (isian.legalitas.trim() === '') return `Legalitas ${label} wajib diisi bila dokumen ada.`
  if (jenis === 'renbis') {
    const awal = angkaAtauNull(isian.periodeAwal)
    const akhir = angkaAtauNull(isian.periodeAkhir)
    if (awal === null || akhir === null) return 'Tahun periode awal dan akhir Renbis wajib diisi.'
    if (awal > akhir) return `Tahun periode Renbis tidak valid: awal ${awal} sesudah akhir ${akhir}.`
  }
  if (isian.tanggalDokumen.trim() === '') return `Tanggal dokumen ${label} wajib diisi bila dokumen ada.`
  if (!isian.punyaBerkas && !isian.berkasDipilih) return `Berkas ${label} wajib diunggah bila dokumen ada.`
  return null
}

/** Ekstensi berkas yang diterima unggahan dokumen profil. */
export function berkasDokumenDiterima(nama: string): boolean {
  const ext = nama.split('.').pop()?.toLowerCase() ?? ''
  return ['pdf', 'jpg', 'jpeg', 'png'].includes(ext)
}

export const MAKS_DOKUMEN_BYTES = 10 * 1024 * 1024

export function galatBerkasDokumen(nama: string, ukuran: number): string | null {
  if (!berkasDokumenDiterima(nama)) return 'Berkas harus berformat PDF, JPG, atau PNG.'
  if (ukuran <= 0) return 'Berkas kosong.'
  if (ukuran > MAKS_DOKUMEN_BYTES) return 'Ukuran berkas maksimal 10 MiB.'
  return null
}

/** Total pagu alokasi OP per tahun anggaran, tahun terbaru dulu. */
export function totalAlokasiPerTahun(alokasi: AlokasiOp[]): { tahun: number; total_rp: number }[] {
  const perTahun = new Map<number, number>()
  for (const a of alokasi) {
    perTahun.set(a.tahun_anggaran, (perTahun.get(a.tahun_anggaran) ?? 0) + a.pagu_rp)
  }
  return [...perTahun.entries()]
    .map(([tahun, total_rp]) => ({ tahun, total_rp }))
    .sort((a, b) => b.tahun - a.tahun)
}

/**
 * Selisih perbandingan OP untuk tampilan: kebutuhan dikurangi pagu, dan
 * pagu dikurangi realisasi kas keluar. Positif berarti masih di bawah.
 */
export function selisihOp(
  kebutuhanRp: number | null,
  totalPaguRp: number,
  realisasiRp: number,
): { kebutuhanPagu: number | null; paguRealisasi: number } {
  return {
    kebutuhanPagu: kebutuhanRp === null ? null : kebutuhanRp - totalPaguRp,
    paguRealisasi: totalPaguRp - realisasiRp,
  }
}

/**
 * Urutan tampil pohon SDM dari daftar backend: atasan sebelum bawahan,
 * saudara menurut urutan lalu jabatan. Tingkat dari backend dipakai untuk
 * indentasi; fungsi ini menjaga urutan yang sama di klien.
 */
export function urutPohonSdm(daftar: Sdm[]): Sdm[] {
  const ada = new Set(daftar.map((j) => j.id))
  const saudara = (atasanId: number | null) =>
    daftar
      .filter((j) =>
        atasanId === null
          ? j.atasan_id === null || !ada.has(j.atasan_id)
          : j.atasan_id === atasanId,
      )
      .sort((a, b) => a.urutan - b.urutan || a.jabatan.localeCompare(b.jabatan) || a.id - b.id)
  const hasil: Sdm[] = []
  const terlihat = new Set<number>()
  const jalan = (atasanId: number | null) => {
    for (const j of saudara(atasanId)) {
      if (terlihat.has(j.id)) continue
      terlihat.add(j.id)
      hasil.push(j)
      jalan(j.id)
    }
  }
  jalan(null)
  for (const j of daftar) {
    if (!terlihat.has(j.id)) hasil.push(j)
  }
  return hasil
}

/** True bila atasan pilihan membentuk siklus (termasuk diri sendiri). */
export function membentukSiklusSdm(
  daftar: Pick<Sdm, 'id' | 'atasan_id'>[],
  id: number | null,
  atasanId: number | null,
): boolean {
  if (id === null || atasanId === null) return false
  let kini: number | null = atasanId
  let langkah = 0
  while (kini !== null) {
    if (kini === id) return true
    langkah += 1
    if (langkah > daftar.length + 1) return true
    kini = daftar.find((j) => j.id === kini)?.atasan_id ?? null
  }
  return false
}

/** Daftar kecamatan unik terurut dari pilihan desa. */
export function daftarKecamatan(desa: DesaPilihan[]): string[] {
  return [...new Set(desa.map((d) => d.kecamatan))].sort((a, b) => a.localeCompare(b))
}

/** Desa dalam satu kecamatan, terurut nama. */
export function desaPerKecamatan(desa: DesaPilihan[], kecamatan: string): DesaPilihan[] {
  return desa
    .filter((d) => d.kecamatan === kecamatan)
    .sort((a, b) => a.nama.localeCompare(b.nama))
}

/** Kecamatan turunan desa terpilih, kosong bila desa belum dipilih. */
export function kecamatanDariDesa(desa: DesaPilihan[], desaId: number | null): string {
  if (desaId === null) return ''
  return desa.find((d) => d.id === desaId)?.kecamatan ?? ''
}
