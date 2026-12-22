// Logika murni tab Lapangan (QField/QGIS offline, KAK tahap 3),
// dipisah supaya bisa dites tanpa React. Aturan yang menentukan tetap
// di backend (pipa-core::qfield); di sini label klasifikasi, ringkasan
// pratinjau, dan pemeriksaan nama berkas unggahan.

export const LABEL_KLASIFIKASI: Record<string, string> = {
  baru: 'Baru',
  berubah: 'Berubah',
  duplikat: 'Duplikat',
  konflik: 'Konflik',
  tidak_berubah: 'Tidak berubah',
}

export const LABEL_LAYER: Record<string, string> = {
  aset: 'Aset',
  pipa: 'Pipa',
  sr: 'SR',
  hidran_umum: 'Hidran umum',
  batas_desa: 'Batas desa',
}

export const LABEL_STATUS_BATCH: Record<string, string> = {
  staged: 'Menunggu commit',
  committed: 'Sudah di-commit',
  dibatalkan: 'Dibatalkan',
}

export type RingkasanImpor = {
  total?: number
  baru?: number
  berubah?: number
  duplikat?: number
  konflik?: number
  tidak_berubah?: number
  batas_desa_diabaikan?: number
  diterapkan?: number
  dilewati?: number
}

/** Baris yang akan diterapkan commit: hanya baru dan berubah. */
export function jumlahDiterapkan(ringkasan: RingkasanImpor): number {
  return (ringkasan.baru ?? 0) + (ringkasan.berubah ?? 0)
}

/** Baris yang dilewati commit: duplikat, konflik, tidak berubah. */
export function jumlahDilewati(ringkasan: RingkasanImpor): number {
  return (
    (ringkasan.duplikat ?? 0) +
    (ringkasan.konflik ?? 0) +
    (ringkasan.tidak_berubah ?? 0)
  )
}

/**
 * Peringatan sebelum commit: konflik/duplikat dilewati, dan perubahan
 * yang diterapkan mengembalikan status verifikasi ke draf bila unit
 * sedang diajukan/terverifikasi. Null bila tidak ada yang perlu
 * diperingatkan.
 */
export function peringatanCommit(ringkasan: RingkasanImpor): string | null {
  const bagian: string[] = []
  if ((ringkasan.konflik ?? 0) > 0) {
    bagian.push(
      `${ringkasan.konflik} baris konflik dilewati dan tidak diterapkan`,
    )
  }
  if ((ringkasan.duplikat ?? 0) > 0) {
    bagian.push(`${ringkasan.duplikat} baris duplikat dilewati`)
  }
  if (jumlahDiterapkan(ringkasan) > 0) {
    bagian.push(
      'perubahan yang diterapkan membuat data perlu verifikasi ulang (status kembali ke draf bila sedang diajukan/terverifikasi)',
    )
  }
  return bagian.length ? bagian.join('; ') + '.' : null
}

/** Ekstensi berkas hasil lapangan yang diterima unggahan. */
export function berkasLapanganDiterima(namaFile: string): boolean {
  const nama = namaFile.trim().toLowerCase()
  return nama.endsWith('.gpkg') || nama.endsWith('.geojson') || nama.endsWith('.json')
}
