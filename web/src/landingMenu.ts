/** Keadaan sesi untuk menu landing: masih diperiksa, belum masuk, atau sudah masuk. */
export type KeadaanSesi = 'memeriksa' | 'belum-masuk' | 'sudah-masuk'

export type MenuLanding = {
  /** Tautan Dasbor dan Peta hanya untuk pengguna yang sudah masuk. */
  tampilDasborPeta: boolean
  /** Tombol Masuk hanya untuk pengunjung yang belum masuk. */
  tampilMasuk: boolean
  /** Nama pengguna dan tombol Keluar hanya sesudah masuk. */
  tampilAkun: boolean
}

/**
 * Menu landing menurut keadaan sesi. Saat sesi masih diperiksa, tidak ada
 * menu yang tampil supaya Dasbor/Peta tidak muncul sesaat lalu hilang.
 */
export function menuLanding(keadaan: KeadaanSesi): MenuLanding {
  switch (keadaan) {
    case 'sudah-masuk':
      return { tampilDasborPeta: true, tampilMasuk: false, tampilAkun: true }
    case 'belum-masuk':
      return { tampilDasborPeta: false, tampilMasuk: true, tampilAkun: false }
    case 'memeriksa':
      return { tampilDasborPeta: false, tampilMasuk: false, tampilAkun: false }
  }
}

/** Keadaan sesi dari hasil query pengguna saat ini. */
export function keadaanSesi(sedangMemeriksa: boolean, sudahMasuk: boolean): KeadaanSesi {
  if (sedangMemeriksa) return 'memeriksa'
  return sudahMasuk ? 'sudah-masuk' : 'belum-masuk'
}
