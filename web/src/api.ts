import type { FeatureCollection } from 'geojson'
import type { Bbox, Network, PipeFeature } from './types'

export type Role = 'viewer' | 'kepala_desa' | 'bendahara' | 'editor' | 'kpspam' | 'admin'

/** network_ids hanya terisi untuk akun kpspam: unit SPAM yang ditugaskan admin. */
export type User = { username: string; role: Role; network_ids?: number[] }

/** Label peran untuk tampilan. Nilai `editor` ditampilkan sebagai operator/teknisi. */
export const ROLE_LABEL: Record<Role, string> = {
  viewer: 'Pengamat',
  kepala_desa: 'Kepala desa',
  bendahara: 'Bendahara',
  editor: 'Editor',
  kpspam: 'KPSPAM',
  admin: 'Admin',
}

/**
 * Editor, admin, dan kpspam: boleh melihat sekaligus mengubah data pelanggan (sr) dan aset.
 * Untuk kpspam backend membatasi semuanya ke unit tugas; panel edit hanya berguna
 * bila akun sudah ditugaskan unit.
 */
export function canSeeCustomerData(user: User | null): boolean {
  return user?.role === 'editor' || user?.role === 'admin' || user?.role === 'kpspam'
}

/** Akun kpspam yang belum ditugaskan unit mana pun oleh admin. */
export function kpspamTanpaUnit(user: User | null): boolean {
  return user?.role === 'kpspam' && (user.network_ids?.length ?? 0) === 0
}

/** Boleh membaca keuangan KPSPAM. Editor dan bendahara baca-saja. */
export function canReadKeuangan(user: User | null): boolean {
  return canSeeCustomerData(user) || user?.role === 'bendahara'
}

/** Boleh mengubah keuangan KPSPAM: hanya kpspam (unit tugas) dan admin. */
export function canManageKeuangan(user: User | null): boolean {
  return user?.role === 'kpspam' || user?.role === 'admin'
}

/** Boleh membaca profil KPSPAM. Editor baca-saja; bendahara tanpa akses profil. */
export function canReadProfil(user: User | null): boolean {
  return canSeeCustomerData(user)
}

/** Boleh mengubah profil KPSPAM: hanya kpspam (unit tugas) dan admin. */
export function canManageProfil(user: User | null): boolean {
  return user?.role === 'kpspam' || user?.role === 'admin'
}

/** Boleh membaca daftar dan detail pelanggan. Bendahara ikut, tetapi tidak mengubah. */
/**
 * Boleh membaca model SIMAMAD dan kinerja periodik. Bendahara baca-saja;
 * viewer dan kepala desa tanpa akses, sama seperti profil dan keuangan.
 */
export function canReadSimamad(user: User | null): boolean {
  return canSeeCustomerData(user) || user?.role === 'bendahara'
}

/**
 * Boleh mengubah model SIMAMAD: editor dan admin semua unit, kpspam unit
 * tugasnya. Berbeda dari profil/keuangan yang editornya baca-saja.
 */
export function canManageSimamad(user: User | null): boolean {
  return canSeeCustomerData(user)
}

/** Boleh membaca verifikasi berjenjang. Bendahara baca-saja. */
export function canReadVerifikasi(user: User | null): boolean {
  return canSeeCustomerData(user) || user?.role === 'bendahara'
}

/**
 * Boleh ikut transisi verifikasi: kpspam mengajukan unit tugasnya,
 * editor memeriksa, admin menetapkan terverifikasi. Peran per aksi
 * ditegakkan backend.
 */
export function canManageVerifikasi(user: User | null): boolean {
  return canSeeCustomerData(user)
}

/**
 * Boleh mengelola paket lapangan QField/QGIS: unduh paket (berisi
 * titik SR), unggah hasil ke staging, dan commit. Editor dan admin
 * semua unit, kpspam unit tugasnya; bendahara tidak ikut walaupun
 * boleh membaca SR di dasbor.
 */
export function canManageLapangan(user: User | null): boolean {
  return canSeeCustomerData(user)
}

/**
 * Boleh membaca neraca air dan dasbor target internal (agregat per
 * sistem/desa/kecamatan). Bendahara baca-saja; kpspam unit tugasnya;
 * viewer dan kepala desa tanpa akses, sama seperti SIMAMAD.
 */
export function canReadNeraca(user: User | null): boolean {
  return canSeeCustomerData(user) || user?.role === 'bendahara'
}

/** Boleh mengatur asumsi neraca dan target capaian: hanya admin. */
export function canManageTargetNeraca(user: User | null): boolean {
  return user?.role === 'admin'
}

/**
 * Boleh membuka halaman Interoperabilitas dan mengunduh ekspor
 * SIMAMAD. Sama dengan backend BacaSimamad: bendahara baca-saja,
 * kpspam unit tugasnya; viewer dan kepala desa tanpa akses.
 */
export function canReadInterop(user: User | null): boolean {
  return canSeeCustomerData(user) || user?.role === 'bendahara'
}

/**
 * Boleh mengunduh ekspor GeoPackage layer terverifikasi. Sama dengan
 * backend EksporGeospasial: editor/admin semua unit, kpspam unit
 * tugasnya; bendahara, viewer, dan kepala desa tanpa akses.
 */
export function canExportGeospasial(user: User | null): boolean {
  return canSeeCustomerData(user)
}

/** Boleh mengubah metadata per layer: hanya admin. */
export function canManageMetadataLayer(user: User | null): boolean {
  return user?.role === 'admin'
}

/** Boleh membaca keluaran internal: profil desa/sistem dan ringkasan Perumdam. Sama dengan backend BacaSimamad. */
export function canReadKeluaran(user: User | null): boolean {
  return canSeeCustomerData(user) || user?.role === 'bendahara'
}

/** Boleh mengimpor dan menghapus lunak cakupan Perumdam: hanya admin. */
export function canManagePerumdam(user: User | null): boolean {
  return user?.role === 'admin'
}

export function canReadPelanggan(user: User | null): boolean {
  return canSeeCustomerData(user) || user?.role === 'bendahara'
}

export async function fetchMe(): Promise<User | null> {
  const res = await fetch('/api/v1/auth/me')
  if (res.status === 401) return null
  if (!res.ok) throw new Error(`Status sesi gagal dimuat (${res.status})`)
  return (await res.json()) as User
}

export async function login(username: string, password: string): Promise<User> {
  const res = await fetch('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  if (res.status === 401) throw new Error('Username atau password salah.')
  if (!res.ok) throw new Error(`Login gagal (${res.status})`)
  return (await res.json()) as User
}

/** Tukar kode handoff SSO arumanis menjadi sesi arsgis. */
export async function loginSso(code: string): Promise<User> {
  const res = await fetch('/api/v1/auth/sso', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code }),
  })
  if (res.status === 401) throw new Error('Kode masuk arumanis tidak sah atau sudah kedaluwarsa. Coba masuk lagi dari portal arumanis.')
  if (!res.ok) throw new Error('Layanan akun arumanis sedang tidak terjangkau, coba lagi nanti.')
  return (await res.json()) as User
}

export async function logout(): Promise<void> {
  await fetch('/api/v1/auth/logout', { method: 'POST' })
}

export async function fetchNetworks(): Promise<Network[]> {
  const res = await fetch('/api/v1/networks')
  if (!res.ok) throw new Error(`Daftar jaringan gagal dimuat (${res.status})`)
  const body = (await res.json()) as { data: Network[] }
  return body.data
}

/** Fitur dalam bbox. Tanpa `networkId`, fitur dari semua unit SPAM ikut diambil. */
export async function fetchFeatures(networkId: number | null, bbox: Bbox, types: string[], signal?: AbortSignal) {
  const params = new URLSearchParams({
    bbox: [bbox.west, bbox.south, bbox.east, bbox.north].map((v) => v.toFixed(6)).join(','),
  })
  if (types.length) params.set('types', types.join(','))
  const base = networkId === null ? '/api/v1/features/geojson' : `/api/v1/networks/${networkId}/geojson`
  const res = await fetch(`${base}?${params}`, { signal })
  if (res.status === 403) throw new Error('Akses ke data ini butuh peran operator atau admin.')
  if (res.status === 422) throw new Error('Area terlalu banyak fitur. Perkecil area peta.')
  if (!res.ok) throw new Error(`Data fitur gagal dimuat (${res.status})`)
  const body = (await res.json()) as FeatureCollection
  return body.features as PipeFeature[]
}
