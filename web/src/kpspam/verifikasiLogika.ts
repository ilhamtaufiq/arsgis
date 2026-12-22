import type { Role } from '../api'

// Logika murni tab Verifikasi, dipisah supaya bisa dites tanpa React.
// Aturan yang menentukan tetap di backend (pipa-core::verifikasi); di
// sini hanya label, penanda agregat resmi, batas akurasi untuk tampilan,
// dan cerminan aksi yang tersedia per peran/status.

export const LABEL_STATUS_DATA: Record<string, string> = {
  draf: 'Draf',
  diajukan: 'Diajukan',
  perlu_perbaikan: 'Perlu perbaikan',
  terverifikasi: 'Terverifikasi',
}

export const LABEL_TAHAP: Record<string, string> = {
  pengaju: 'Di desa/KPSPAM',
  fasilitator: 'Pemeriksaan fasilitator/operator',
  dinas: 'Penetapan Dinas',
  selesai: 'Selesai',
}

export const LABEL_AKSI: Record<string, string> = {
  ajukan: 'Ajukan verifikasi',
  kembalikan: 'Kembalikan dengan catatan koreksi',
  teruskan: 'Teruskan ke Dinas',
  tetapkan_terverifikasi: 'Tetapkan terverifikasi',
  buka_kembali: 'Buka kembali ke draf',
  impor_lapangan: 'Impor hasil lapangan (perlu verifikasi ulang)',
}

export const LABEL_STATUS_BERITA_ACARA: Record<string, string> = {
  belum_ditandatangani: 'Belum ditandatangani',
  ditandatangani: 'Ditandatangani',
}

export const LABEL_METODE_AKURASI: Record<string, string> = {
  gnss_ponsel: 'GNSS ponsel',
  gps_genggam: 'GPS genggam',
  total_station: 'Total station',
  digitasi_peta: 'Digitasi peta',
  perkiraan: 'Perkiraan',
  lainnya: 'Lainnya',
}

/** Hanya data terverifikasi yang masuk agregat resmi tahap 4-6. */
export function masukAgregatResmi(status: string): boolean {
  return status === 'terverifikasi'
}

/** Penanda internal data belum terverifikasi untuk tampilan. */
export function penandaBelumTerverifikasi(status: string): string | null {
  return masukAgregatResmi(status) ? null : 'Belum terverifikasi — tidak masuk agregat resmi'
}

/**
 * Batas akurasi KAK: 5 m aset utama, 10 m SR/HU. Pipa adalah garis,
 * bukan titik, jadi tidak dinilai.
 */
export function batasAkurasiM(featureType: string): number | null {
  if (featureType === 'sr' || featureType === 'hidran_umum') return 10
  if (featureType === 'pipa') return null
  return 5
}

/** Tepat di batas (5/10 m) masih memenuhi; melebihi batas ditandai. */
export function akurasiMelebihiBatas(
  featureType: string,
  akurasiM: number | null | undefined,
): boolean {
  const batas = batasAkurasiM(featureType)
  return batas !== null && akurasiM !== null && akurasiM !== undefined && akurasiM > batas
}

export type AksiVerifikasi =
  | 'ajukan'
  | 'kembalikan'
  | 'teruskan'
  | 'tetapkan_terverifikasi'
  | 'buka_kembali'

/**
 * Cerminan aturan transisi backend untuk menampilkan tombol:
 * desa/KPSPAM mengajukan (editor boleh atas nama desa), editor
 * memeriksa (kembalikan/teruskan), hanya admin menetapkan
 * terverifikasi dan membuka kembali.
 */
export function aksiTersedia(status: string, tahap: string, role: Role | null): AksiVerifikasi[] {
  if (role === null) return []
  if ((status === 'draf' || status === 'perlu_perbaikan') && tahap === 'pengaju') {
    return role === 'kpspam' || role === 'editor' || role === 'admin' ? ['ajukan'] : []
  }
  if (status === 'diajukan' && tahap === 'fasilitator') {
    return role === 'editor' || role === 'admin' ? ['kembalikan', 'teruskan'] : []
  }
  if (status === 'diajukan' && tahap === 'dinas') {
    return role === 'admin' ? ['kembalikan', 'tetapkan_terverifikasi'] : []
  }
  if (status === 'terverifikasi' && tahap === 'selesai') {
    return role === 'admin' ? ['buka_kembali'] : []
  }
  return []
}

export function catatanWajib(aksi: AksiVerifikasi): boolean {
  return aksi === 'kembalikan' || aksi === 'buka_kembali'
}

/** Desimal isian formulir: koma atau titik diterima, kosong menjadi null. */
export function desimalAtauNull(teks: string): number | null {
  const bersih = teks.trim().replace(/\s/g, '').replace(',', '.')
  if (bersih === '') return null
  const nilai = Number(bersih)
  return Number.isFinite(nilai) ? nilai : null
}
