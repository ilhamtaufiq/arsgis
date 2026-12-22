import { canReadInterop, canReadKeluaran, canReadKeuangan, canReadNeraca, canReadPelanggan, canSeeCustomerData, type User } from '../api'

export type IdMenu = 'peta' | 'dashboard' | 'kpspam' | 'neraca' | 'interop' | 'keluaran' | 'simulasi' | 'pelanggan' | 'om' | 'impor' | 'admin'

export type ItemMenu = {
  id: IdMenu
  judul: string
  href: string
  /** Penjelasan akronim/istilah, tampil sebagai tooltip. */
  keterangan?: string
}

/** Semua item menu, urutan tampil. Hak akses dicek di `menuUntukUser`. */
export const SEMUA_MENU: readonly ItemMenu[] = [
  { id: 'dashboard', judul: 'Dasbor', href: '/dashboard' },
  { id: 'kpspam', judul: 'KPSPAM', href: '/kpspam', keterangan: 'Dasbor unit SPAM untuk pengelola KPSPAM' },
  { id: 'neraca', judul: 'Neraca & Target', href: '/dasbor-target', keterangan: 'Neraca air, potensi SR, dan rekonsiliasi target capaian' },
  { id: 'interop', judul: 'Interoperabilitas', href: '/interoperabilitas', keterangan: 'Ekspor SIMAMAD, GeoPackage terverifikasi, API publik, dan layanan OGC/WFS' },
  { id: 'keluaran', judul: 'Keluaran', href: '/keluaran', keterangan: 'Profil desa/sistem, album peta A3, dasbor publik, dan layer cakupan Perumdam' },
  { id: 'peta', judul: 'Peta', href: '/peta' },
  { id: 'simulasi', judul: 'Simulasi', href: '/simulasi', keterangan: 'Simulasi hidrolik EPANET' },
  { id: 'pelanggan', judul: 'Pelanggan', href: '/pelanggan' },
  { id: 'om', judul: 'Operasi & Pemeliharaan', href: '/om' },
  { id: 'impor', judul: 'Impor data', href: '/impor' },
  { id: 'admin', judul: 'Admin', href: '/admin' },
]

/**
 * Item menu yang boleh dilihat pengguna. Tanpa login tidak ada item, karena semua halaman
 * di balik gerbang login. Peran mengikuti aturan yang sama dengan halaman masing-masing.
 */
export function menuUntukUser(user: User | null): ItemMenu[] {
  if (!user) return []
  return SEMUA_MENU.filter((item) => {
    switch (item.id) {
      case 'kpspam':
        // Dasbor unit untuk pengelola data; bendahara ikut melihat tab
        // Keuangan baca-saja. Sama dengan backend.
        return canReadKeuangan(user)
      case 'neraca':
        // Dasbor internal agregat; bendahara baca-saja, kpspam unit
        // tugas. Sama dengan backend BacaNeraca.
        return canReadNeraca(user)
      case 'interop':
        // Ekspor dan metadata internal; bendahara baca-saja, kpspam
        // unit tugas. Sama dengan backend BacaSimamad.
        return canReadInterop(user)
      case 'keluaran':
        // Profil dan ringkasan Perumdam; bendahara baca-saja, album
        // geospasial tetap editor/admin/kpspam. Sama dengan backend.
        return canReadKeluaran(user)
      case 'pelanggan':
        return canReadPelanggan(user)
      case 'simulasi':
        // Tahap ini menu Simulasi disembunyikan untuk kpspam; backend tetap
        // membatasi endpoint simulasi ke unit tugas bila diakses langsung.
        return user.role !== 'kpspam'
      case 'impor':
        return canSeeCustomerData(user)
      case 'admin':
        return user.role === 'admin'
      default:
        return true
    }
  })
}

/** Menghapus garis miring di akhir path. Path "/" tetap "/". */
export function normalisasiPath(pathname: string): string {
  const bersih = pathname.replace(/\/+$/, '')
  return bersih === '' ? '/' : bersih
}

/** Item menu yang aktif untuk path saat ini. Detail desa termasuk bagian dari peta. */
export function itemAktif(pathname: string): IdMenu | null {
  const path = normalisasiPath(pathname)
  if (/^\/desa\/\d+$/.test(path)) return 'peta'
  const cocok = SEMUA_MENU.find((item) => path === item.href || path.startsWith(`${item.href}/`))
  return cocok?.id ?? null
}
