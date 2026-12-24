import { labelStatusBatch } from './importLogic'
import { formatTanggal } from './format'
import './preflight.css'
import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchMe, fetchNetworks, type Role } from './api'
import { StatusState } from '@/components/shared/StatusState'
import { Tautan } from './shell/navigasi'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

type AdminUser = { id: number; username: string; role: Role; active: boolean; created_at: string; network_ids: number[] }
type AdminImport = { id: number; nama_file: string; status: string; network_id: number | null; dibuat_oleh: string; jumlah_fitur: number | null; waktu: string }

const ROLES: Role[] = ['admin', 'editor', 'kpspam', 'kepala_desa', 'bendahara', 'viewer']

// Label peran untuk tampilan; nilai yang dikirim ke API tetap sama.
const LABEL_PERAN: Record<Role, string> = {
  admin: 'Admin',
  editor: 'Editor',
  kpspam: 'KPSPAM',
  kepala_desa: 'Kepala desa',
  bendahara: 'Bendahara',
  viewer: 'Pengamat',
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string }
    throw new Error(err.error ?? `Permintaan gagal (${res.status})`)
  }
  return res.json() as Promise<T>
}

/** Halaman admin: kelola pengguna, jaringan, dan memantau impor. Hanya untuk admin. */
export function AdminPage() {
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe })
  const user = me.data ?? null

  return (
    <main className="mx-auto flex w-full max-w-[1400px] flex-1 flex-col gap-4 p-4 md:p-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Admin</h1>
        <p className="text-sm text-muted-foreground">Kelola pengguna, jaringan, impor, dan sinkron data dari arumanis.</p>
      </div>
      {me.isPending ? (
        <StatusState tipe="memuat" judul="Memuat…" />
      ) : user?.role !== 'admin' ? (
        <StatusState
          tipe="kosong"
          judul="Hanya untuk admin"
          deskripsi={user ? 'Halaman ini hanya untuk admin.' : 'Masuk dengan akun admin untuk membuka halaman ini.'}
        />
      ) : (
        <Tabs defaultValue="pengguna">
          <TabsList>
            <TabsTrigger value="pengguna" className="min-h-11 px-3">Pengguna</TabsTrigger>
            <TabsTrigger value="jaringan" className="min-h-11 px-3">Jaringan</TabsTrigger>
            <TabsTrigger value="impor" className="min-h-11 px-3">Impor</TabsTrigger>
            <TabsTrigger value="sinkron" className="min-h-11 px-3">Sinkron arumanis</TabsTrigger>
          </TabsList>
              <TabsContent value="pengguna" className="flex flex-col gap-4">
                <UsersTab currentUser={user.username} />
              </TabsContent>
              <TabsContent value="jaringan" className="flex flex-col gap-4">
                <NetworksTab />
              </TabsContent>
              <TabsContent value="impor" className="flex flex-col gap-4">
                <ImportsTab />
              </TabsContent>
          <TabsContent value="sinkron" className="flex flex-col gap-4">
            <SyncTab />
          </TabsContent>
        </Tabs>
      )}
    </main>
  )
}

function RoleSelect({ value, label, onChange }: { value: Role; label: string; onChange: (r: Role) => void }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as Role)}>
      <SelectTrigger className="h-11 w-36" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {ROLES.map((r) => (
          <SelectItem key={r} value={r}>
            {LABEL_PERAN[r]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

type PilihanUnit = { id: number; nama: string }

/** Pilihan unit tugas akun kpspam: satu atau lebih unit SPAM. */
function UnitMultiSelect({
  units,
  value,
  label,
  onChange,
}: {
  units: PilihanUnit[]
  value: number[]
  label: string
  onChange: (ids: number[]) => void
}) {
  if (units.length === 0) {
    return <p className="text-sm text-muted-foreground">Belum ada unit SPAM yang bisa ditugaskan.</p>
  }
  return (
    <div className="grid max-h-44 gap-1 overflow-y-auto rounded-md border border-border p-2" role="group" aria-label={label}>
      {units.map((u) => (
        <label key={u.id} className="flex min-h-9 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="h-4 w-4"
            checked={value.includes(u.id)}
            onChange={(e) =>
              onChange(e.target.checked ? [...value, u.id] : value.filter((id) => id !== u.id))
            }
          />
          {u.nama}
        </label>
      ))}
    </div>
  )
}

function UsersTab({ currentUser }: { currentUser: string }) {
  const queryClient = useQueryClient()
  const users = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => call<{ data: AdminUser[] }>('GET', '/api/v1/admin/users').then((r) => r.data),
  })
  const networks = useQuery({ queryKey: ['networks'], queryFn: fetchNetworks })
  const units = (networks.data ?? []).filter((n) => n.unit_spam_id !== null)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState({ username: '', password: '', role: 'viewer' as Role, network_ids: [] as number[] })

  const update = useMutation({
    mutationFn: (args: { id: number; patch: { role?: Role; active?: boolean; network_ids?: number[] } }) =>
      call('PATCH', `/api/v1/admin/users/${args.id}`, args.patch),
    onSuccess: () => {
      setError(null)
      queryClient.invalidateQueries({ queryKey: ['admin-users'] })
    },
    onError: (e) => setError((e as Error).message),
  })

  const create = useMutation({
    mutationFn: () =>
      call('POST', '/api/v1/admin/users', {
        username: form.username,
        password: form.password,
        role: form.role,
        network_ids: form.role === 'kpspam' ? form.network_ids : [],
      }),
    onSuccess: () => {
      setError(null)
      setForm({ username: '', password: '', role: 'viewer', network_ids: [] })
      queryClient.invalidateQueries({ queryKey: ['admin-users'] })
    },
    onError: (e) => setError((e as Error).message),
  })

  function handleCreate(e: FormEvent) {
    e.preventDefault()
    create.mutate()
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Buat pengguna</CardTitle>
          <CardDescription>Kata sandi minimal 10 karakter. Akun baru langsung bisa dipakai untuk masuk.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="grid max-w-2xl gap-3 sm:grid-cols-2" onSubmit={handleCreate}>
            <div className="grid gap-1.5">
              <Label htmlFor="new-username">Nama pengguna</Label>
              <Input id="new-username" className="h-11" autoComplete="username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="new-password">Kata sandi</Label>
              <Input id="new-password" className="h-11" type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
            </div>
            <div className="grid gap-1.5">
              <Label>Peran</Label>
              <RoleSelect value={form.role} label="Peran baru" onChange={(role) => setForm({ ...form, role })} />
            </div>
            {form.role === 'kpspam' && (
              <div className="grid gap-1.5 sm:col-span-2">
                <Label>Unit tugas KPSPAM</Label>
                <UnitMultiSelect
                  units={units}
                  value={form.network_ids}
                  label="Unit tugas pengguna baru"
                  onChange={(network_ids) => setForm({ ...form, network_ids })}
                />
                <p className="text-xs text-muted-foreground">
                  Akun KPSPAM hanya bisa mengakses unit yang dipilih. Boleh dikosongkan dulu dan ditugaskan kemudian.
                </p>
              </div>
            )}
            <div className="flex items-end">
              <Button type="submit" className="h-11" disabled={create.isPending}>
                {create.isPending ? 'Membuat…' : 'Buat pengguna'}
              </Button>
            </div>
          </form>
          {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
        </CardContent>
      </Card>

      <Card className="w-fit max-w-full">
        <CardHeader>
          <CardTitle className="text-base">Daftar pengguna</CardTitle>
        </CardHeader>
        <CardContent>
          {users.data && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nama pengguna</TableHead>
                  <TableHead>Peran</TableHead>
                  <TableHead>Unit tugas</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Dibuat</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.data.map((u) => (
                  <TableRow key={u.id}>
                    <TableCell className="font-medium">
                      {u.username}
                      {u.username === currentUser && <span className="ml-1.5 text-xs text-muted-foreground">(Anda)</span>}
                    </TableCell>
                    <TableCell>
                      <RoleSelect value={u.role} label={`Peran ${u.username}`} onChange={(role) => update.mutate({ id: u.id, patch: { role } })} />
                    </TableCell>
                    <TableCell>
                      {u.role === 'kpspam' ? (
                        <UnitMultiSelect
                          units={units}
                          value={u.network_ids ?? []}
                          label={`Unit tugas ${u.username}`}
                          onChange={(network_ids) => update.mutate({ id: u.id, patch: { network_ids } })}
                        />
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Button
                        size="sm"
                        variant={u.active ? 'default' : 'outline'}
                        className={
                          u.active
                            ? 'min-h-11 rounded-full bg-green-700 px-3 text-white hover:bg-green-800'
                            : 'min-h-11 rounded-full px-3 text-muted-foreground'
                        }
                        aria-label={u.active ? `Nonaktifkan ${u.username}` : `Aktifkan ${u.username}`}
                        title={u.active ? 'Klik untuk menonaktifkan' : 'Klik untuk mengaktifkan'}
                        onClick={() => update.mutate({ id: u.id, patch: { active: !u.active } })}
                      >
                        {u.active ? 'Aktif' : 'Nonaktif'}
                      </Button>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{formatTanggal(u.created_at)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </>
  )
}

function NetworksTab() {
  const queryClient = useQueryClient()
  const networks = useQuery({ queryKey: ['networks'], queryFn: fetchNetworks })
  const [nama, setNama] = useState('')
  const [deskripsi, setDeskripsi] = useState('')
  const [error, setError] = useState<string | null>(null)

  const create = useMutation({
    mutationFn: () => call('POST', '/api/v1/admin/networks', { nama, deskripsi: deskripsi || null }),
    onSuccess: () => {
      setError(null)
      setNama('')
      setDeskripsi('')
      queryClient.invalidateQueries({ queryKey: ['networks'] })
    },
    onError: (e) => setError((e as Error).message),
  })

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Buat jaringan</CardTitle>
        </CardHeader>
        <CardContent>
          <form className="grid max-w-2xl gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); create.mutate() }}>
            <div className="grid gap-1.5">
              <Label htmlFor="net-nama">Nama jaringan</Label>
              <Input id="net-nama" className="h-11" value={nama} onChange={(e) => setNama(e.target.value)} required />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="net-deskripsi">Deskripsi (opsional)</Label>
              <Input id="net-deskripsi" className="h-11" value={deskripsi} onChange={(e) => setDeskripsi(e.target.value)} />
            </div>
            <div className="flex items-end">
              <Button type="submit" className="h-11" disabled={create.isPending}>
                {create.isPending ? 'Membuat…' : 'Buat jaringan'}
              </Button>
            </div>
          </form>
          {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
        </CardContent>
      </Card>

      <Card className="w-fit max-w-full">
        <CardHeader>
          <CardTitle className="text-base">Daftar jaringan</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nama</TableHead>
                <TableHead>Deskripsi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {networks.data?.map((n) => (
                <TableRow key={n.id}>
                  <TableCell className="font-medium">{n.nama}</TableCell>
                  <TableCell className="text-muted-foreground">{n.deskripsi ?? '–'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </>
  )
}

function ImportsTab() {
  const imports = useQuery({
    queryKey: ['admin-imports'],
    queryFn: () => call<{ data: AdminImport[] }>('GET', '/api/v1/admin/imports').then((r) => r.data),
  })

  return (
    <Card className="w-fit max-w-full">
      <CardHeader>
        <CardTitle className="text-base">Semua impor</CardTitle>
        <CardDescription>
          Termasuk batch yang belum disimpan ke jaringan. Unggah dan batalkan batch di{' '}
          <Tautan href="/impor" className="underline underline-offset-2">halaman Impor</Tautan>.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {imports.data?.length === 0 && <p className="text-sm text-muted-foreground">Belum ada impor.</p>}
        {imports.data && imports.data.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Berkas</TableHead>
                <TableHead>Oleh</TableHead>
                <TableHead className="text-right">Fitur</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Waktu</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {imports.data.map((i) => (
                <TableRow key={i.id}>
                  <TableCell className="max-w-56 truncate">{i.nama_file}</TableCell>
                  <TableCell>{i.dibuat_oleh}</TableCell>
                  <TableCell className="text-right tabular-nums">{i.jumlah_fitur ?? '–'}</TableCell>
                  <TableCell>
                    <Badge variant={i.status === 'committed' ? 'default' : 'secondary'}>
                      {labelStatusBatch(i.status)}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{formatTanggal(i.waktu)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}

type SyncRun = {
  id: number
  dipicu_oleh: string
  mulai_at: string
  selesai_at: string | null
  status: 'berjalan' | 'berhasil' | 'sebagian' | 'gagal'
  jumlah_desa: number | null
  jumlah_unit: number | null
  jumlah_pokmas: number | null
  desa_tanpa_batas: number | null
  pesan: string | null
}

const STATUS_VARIANT: Record<SyncRun['status'], 'default' | 'secondary' | 'destructive' | 'outline'> = {
  berhasil: 'default',
  sebagian: 'secondary',
  gagal: 'destructive',
  berjalan: 'outline',
}

/** Riwayat sinkron data desa, unit SPAM, dan Pokmas dari arumanis, dengan tombol sinkron manual. */
function SyncTab() {
  const queryClient = useQueryClient()
  const runs = useQuery({
    queryKey: ['admin-sync-runs'],
    queryFn: () => call<{ data: SyncRun[]; interval_menit: number }>('GET', '/api/v1/admin/sync-runs'),
  })
  const [error, setError] = useState<string | null>(null)

  const sync = useMutation({
    mutationFn: () => call('POST', '/api/v1/admin/sync'),
    onSuccess: () => {
      setError(null)
      queryClient.invalidateQueries({ queryKey: ['admin-sync-runs'] })
    },
    onError: (e) => setError((e as Error).message),
  })

  const interval = runs.data?.interval_menit ?? 0

  return (
    <Card className="w-fit max-w-full">
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="grid gap-1.5">
          <CardTitle className="text-base">Sinkron data SPM dari arumanis</CardTitle>
          <CardDescription>
            Desa, capaian, unit SPAM, dan Pokmas dibaca dari arumanis. arsgis tidak menulis balik.{' '}
            {interval > 0 ? `Sinkron otomatis tiap ${interval} menit.` : 'Sinkron otomatis dimatikan.'}
          </CardDescription>
        </div>
        <Button className="h-11 shrink-0" onClick={() => sync.mutate()} disabled={sync.isPending}>
          {sync.isPending ? 'Menyinkron…' : 'Sinkron sekarang'}
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {error && <p className="text-sm text-destructive">{error}</p>}
        {runs.data?.data.length === 0 && <p className="text-sm text-muted-foreground">Belum pernah sinkron.</p>}
        {runs.data && runs.data.data.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Mulai</TableHead>
                <TableHead>Dipicu</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Desa</TableHead>
                <TableHead className="text-right">Unit</TableHead>
                <TableHead className="text-right">Pokmas</TableHead>
                <TableHead className="text-right">Tanpa batas</TableHead>
                <TableHead>Catatan</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {runs.data.data.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{formatTanggal(r.mulai_at)}</TableCell>
                  <TableCell>{r.dipicu_oleh}</TableCell>
                  <TableCell>
                    <Badge variant={STATUS_VARIANT[r.status]}>{r.status}</Badge>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{r.jumlah_desa ?? '–'}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.jumlah_unit ?? '–'}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.jumlah_pokmas ?? '–'}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.desa_tanpa_batas ?? '–'}</TableCell>
                  <TableCell className="max-w-72 whitespace-normal text-xs text-muted-foreground">{r.pesan ?? ''}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}
