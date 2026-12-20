import '../preflight.css'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { canReadPelanggan, canSeeCustomerData, fetchMe, fetchNetworks, kpspamTanpaUnit, ROLE_LABEL, type User } from '../api'
import { toastGalat, toastSukses } from '../components/shared/toast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  cakupanDesa,
  daftarDesa,
  detailPelanggan,
  daftarDusun,
  daftarPelanggan,
  daftarSr,
  GOLONGAN,
  pasangSrKeDusun,
  riwayatPelanggan,
  simpanDusun,
  simpanPelanggan,
  type BarisCakupan,
  type Dusun,
  type Pelanggan,
  type StatusPelanggan,
} from './pelangganApi'
import { formatPersen } from '../format'
import { Combobox } from '../components/Combobox'
import { daftarKecamatan, desaDiKecamatan, fieldBerubah, kePayload, LABEL_FIELD, validasiFormPelanggan, type FormPelanggan } from './pelangganLogika'
import { ATRIBUSI_TOPONIMI, kampungDiDesa, muatToponimi } from '../toponimi'
import { tautanPeta } from '../kpspam/kpspamLogika'
import { ImporEksporPelanggan } from './ImporPelanggan'

const nf = new Intl.NumberFormat('id-ID')

const KELAS_SELECT =
  'h-11 rounded-lg border border-[#ddd6cb] bg-white px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-[#b8431f]/40 disabled:cursor-not-allowed disabled:bg-[#fbfaf8] disabled:text-[#5b6470]'
const KELAS_TOMBOL_UTAMA = 'h-11 bg-[#b8431f] px-4 text-white hover:bg-[#9c3818]'

function persen(x: number | null): string {
  return formatPersen(x)
}

function labelGolongan(v: string): string {
  return GOLONGAN.find((g) => g.value === v)?.label ?? v
}

/**
 * Halaman pelanggan dan cakupan. Daftar pelanggan hanya untuk peran yang punya BacaDataPelanggan (operator, admin,
 * bendahara). Cakupan dusun bisa dibaca semua peran yang login. Mengubah data hanya untuk operator dan admin.
 */
export function PelangganPage() {
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe })
  const user: User | null = me.data ?? null
  const bolehBaca = canReadPelanggan(user)
  const bolehKelola = canSeeCustomerData(user)
  const desa = useQuery({ queryKey: ['pelanggan-desa'], queryFn: daftarDesa })
  // Akun kpspam hanya memilih desa unit tugasnya; daftar jaringan untuk akun
  // itu sudah tersaring backend, jadi desa tugasnya diambil dari sana.
  const networks = useQuery({
    queryKey: ['networks'],
    queryFn: fetchNetworks,
    enabled: user?.role === 'kpspam',
  })
  const desaTugas =
    user?.role === 'kpspam'
      ? new Set((networks.data ?? []).map((n) => n.desa_id).filter((id) => id !== null))
      : null
  const daftarDesaPilihan = (desa.data ?? []).filter((d) => desaTugas === null || desaTugas.has(d.id))
  // 'semua' = tanpa filter desa (API daftar pelanggan mendukung desa_id kosong).
  // Default: Semua desa untuk yang boleh membaca pelanggan; desa pertama untuk yang hanya melihat cakupan.
  // Tautan dari peta/dasbor: ?unit= memilih unit impor/ekspor, ?sr= membuka
  // form pelanggan baru untuk SR itu, ?pelanggan= membuka form ubah pelanggan.
  const [paramAwal] = useState(() => {
    const q = new URLSearchParams(window.location.search)
    const baca = (nama: string) => {
      const id = Number(q.get(nama))
      return Number.isInteger(id) && id > 0 ? id : null
    }
    return { unit: baca('unit'), sr: baca('sr'), pelanggan: baca('pelanggan') }
  })
  const [pilihDesa, setPilihDesa] = useState<number | 'semua' | null>(null)
  const pilihan = pilihDesa ?? (bolehBaca ? 'semua' : (desa.data?.[0]?.id ?? null))
  const desaId = typeof pilihan === 'number' ? pilihan : null

  if (me.isPending) return null

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-4 p-4 text-foreground md:p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <a href="/peta" className="text-sm underline">Kembali ke peta</a>
          <h1 className="text-xl font-semibold">Pelanggan dan cakupan layanan</h1>
          {user && <p className="text-sm text-muted-foreground">Masuk sebagai {user.username} ({ROLE_LABEL[user.role]})</p>}
        </div>
        <div className="w-full sm:w-72 [&_.combo-box_input]:h-11 [&_.combo-box_input]:rounded-lg [&_.combo-box_input]:border-[#ddd6cb]">
          <Combobox
            id="pilih-desa"
            label="Desa"
            placeholder="Cari nama desa…"
            emptyText="Tidak ada desa yang cocok."
            options={[
              { value: 'semua', label: user?.role === 'kpspam' ? 'Semua desa unit tugas' : 'Semua desa' },
              ...daftarDesaPilihan.map((d) => ({ value: String(d.id), label: d.nama, hint: d.kecamatan })),
            ]}
            value={pilihan === null ? '' : String(pilihan)}
            onChange={(v) => setPilihDesa(v === '' || v === 'semua' ? 'semua' : Number(v))}
          />
        </div>
      </header>

      {kpspamTanpaUnit(user) ? (
        <p className="rounded-lg border border-[#ddd6cb] bg-white p-4 text-sm text-muted-foreground" role="status">
          Akun KPSPAM ini belum ditugaskan unit SPAM oleh admin, jadi belum ada data pelanggan yang bisa
          ditampilkan. Hubungi admin untuk penugasan unit.
        </p>
      ) : desa.isPending ? (
        <p className="text-sm text-muted-foreground">Memuat desa…</p>
      ) : (desa.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">Belum ada desa.</p>
      ) : (
        <Tabs defaultValue={bolehBaca ? 'pelanggan' : 'cakupan'}>
          <TabsList>
            {bolehBaca && <TabsTrigger value="pelanggan">Pelanggan</TabsTrigger>}
            <TabsTrigger value="cakupan">Cakupan per dusun</TabsTrigger>
          </TabsList>
          {bolehBaca && (
            <TabsContent value="pelanggan">
              <DaftarPelanggan
                key={String(pilihan)}
                desaId={desaId}
                bolehKelola={bolehKelola}
                user={user}
                unitAwal={paramAwal.unit}
                srAwal={paramAwal.sr}
                pelangganAwal={paramAwal.pelanggan}
              />
            </TabsContent>
          )}
          <TabsContent value="cakupan">
            {desaId === null ? (
              <p className="rounded-lg border border-[#ddd6cb] bg-white p-4 text-sm text-muted-foreground">
                Pilih satu desa untuk melihat cakupan per dusun.
              </p>
            ) : (
              <CakupanPanel desaId={desaId} bolehKelola={bolehKelola} />
            )}
          </TabsContent>
        </Tabs>
      )}
    </div>
  )
}

/* ---------- Daftar pelanggan ---------- */

function DaftarPelanggan({
  desaId,
  bolehKelola,
  user,
  unitAwal,
  srAwal,
  pelangganAwal,
}: {
  desaId: number | null
  bolehKelola: boolean
  user: User | null
  unitAwal: number | null
  srAwal: number | null
  pelangganAwal: number | null
}) {
  const [cari, setCari] = useState('')
  const [dusunId, setDusunId] = useState<number | null>(null)
  const [status, setStatus] = useState<StatusPelanggan | ''>('')
  const [editing, setEditing] = useState<Pelanggan | 'baru' | null>(null)
  // Buka form dari tautan peta sekali saja: pelanggan existing untuk diubah,
  // atau pelanggan baru yang SR-nya sudah dipilih.
  const tautanDiterapkan = useRef(false)
  useEffect(() => {
    if (tautanDiterapkan.current || !bolehKelola) return
    tautanDiterapkan.current = true
    if (pelangganAwal !== null) {
      detailPelanggan(pelangganAwal)
        .then((p) => setEditing(p))
        .catch((err) => toastGalat(err))
    } else if (srAwal !== null) {
      setEditing('baru')
    }
  }, [bolehKelola, pelangganAwal, srAwal])
  const dusun = useQuery({
    queryKey: ['dusun', desaId],
    queryFn: () => daftarDusun(desaId as number),
    enabled: desaId !== null,
  })
  const daftar = useQuery({
    queryKey: ['pelanggan', desaId, cari, dusunId, status],
    queryFn: () => daftarPelanggan({ q: cari.trim(), desaId, dusunId, status }),
  })

  return (
    <section className="flex flex-col gap-3">
      <ImporEksporPelanggan user={user} bolehKelola={bolehKelola} unitAwal={unitAwal} />
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1">
          <Label htmlFor="cari-pelanggan">Cari pelanggan</Label>
          <Input
            id="cari-pelanggan"
            value={cari}
            onChange={(e) => setCari(e.target.value)}
            placeholder="Cari nama, nomor meter, atau nomor HP"
            className="h-11 w-72 max-w-full rounded-lg border-[#ddd6cb] bg-white"
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="filter-dusun">Dusun</Label>
          <select
            id="filter-dusun"
            className={KELAS_SELECT}
            value={dusunId ?? ''}
            disabled={desaId === null}
            title={desaId === null ? 'Pilih satu desa untuk memfilter dusun' : undefined}
            onChange={(e) => setDusunId(e.target.value ? Number(e.target.value) : null)}
          >
            <option value="">Semua dusun</option>
            {(dusun.data ?? []).map((d) => (
              <option key={d.id} value={d.id}>
                {d.nama}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="filter-status">Status</Label>
          <select
            id="filter-status"
            className={KELAS_SELECT}
            value={status}
            onChange={(e) => setStatus(e.target.value as StatusPelanggan | '')}
          >
            <option value="">Semua</option>
            <option value="aktif">Aktif</option>
            <option value="putus">Putus</option>
          </select>
        </div>
        {bolehKelola && (
          <Button type="button" className={KELAS_TOMBOL_UTAMA} onClick={() => setEditing('baru')}>
            Tambah pelanggan
          </Button>
        )}
      </div>
      {daftar.data && (
        <p aria-live="polite" className="text-sm text-muted-foreground">
          Menampilkan {nf.format(daftar.data.length)} pelanggan
          {daftar.data.length >= 200 ? ' pertama. Persempit pencarian untuk melihat sisanya.' : '.'}
        </p>
      )}

      {editing !== null && (
        <FormPelanggan
          key={editing === 'baru' ? 'baru' : editing.id}
          desaId={desaId}
          awal={editing === 'baru' ? null : editing}
          srAwal={editing === 'baru' ? srAwal : null}
          onSelesai={() => setEditing(null)}
        />
      )}

      {daftar.isError && (
        <p role="alert" className="text-sm text-red-700">
          {(daftar.error as Error).message}
        </p>
      )}
      <div className="rounded-lg border border-[#ddd6cb] bg-white [&_[data-slot=table-container]]:max-h-[70vh] [&_[data-slot=table-container]]:overflow-auto [&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-[#fbfaf8]">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Nama</TableHead>
            <TableHead>Nomor meter</TableHead>
            <TableHead>Golongan</TableHead>
            <TableHead>Titik SR</TableHead>
            <TableHead>Desa / Kecamatan</TableHead>
            <TableHead>Dusun</TableHead>
            <TableHead>No. HP</TableHead>
            <TableHead>RT/RW</TableHead>
            <TableHead>Status</TableHead>
            {bolehKelola && <TableHead />}
          </TableRow>
        </TableHeader>
        <TableBody>
          {(daftar.data ?? []).map((p) => (
            <TableRow key={p.id}>
              <TableCell>{p.nama}</TableCell>
              <TableCell>{p.nomor_meter ?? '–'}</TableCell>
              <TableCell>{labelGolongan(p.golongan_tarif)}</TableCell>
              <TableCell className="font-mono text-xs">{p.kode_aset_sr}</TableCell>
              <TableCell>{p.desa_nama ? `${p.desa_nama} / ${p.kecamatan}` : 'Belum diisi'}</TableCell>
              <TableCell>{p.dusun ?? p.dusun_nama ?? 'Belum diisi'}</TableCell>
              <TableCell>{p.no_hp ?? '–'}</TableCell>
              <TableCell>{p.rt || p.rw ? `${p.rt ?? '–'}/${p.rw ?? '–'}` : '–'}</TableCell>
              <TableCell>
                <span
                  className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                    p.status === 'aktif' ? 'bg-[#dcfce7] text-[#166534]' : 'bg-[#fee2e2] text-[#991b1b]'
                  }`}
                >
                  {p.status === 'aktif' ? 'Aktif' : 'Putus'}
                </span>
              </TableCell>
              {bolehKelola && (
                <TableCell>
                  <div className="flex gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => setEditing(p)}>
                      Ubah
                    </Button>
                    <a
                      className="inline-flex h-8 items-center rounded-lg border border-[#ddd6cb] bg-white px-3 text-sm font-medium hover:bg-[#fbfaf8]"
                      href={tautanPeta(p.network_id, p.sr_feature_id, p.id)}
                    >
                      Lihat di peta
                    </a>
                  </div>
                </TableCell>
              )}
            </TableRow>
          ))}
          {daftar.data?.length === 0 && (
            <TableRow>
              <TableCell colSpan={bolehKelola ? 10 : 9}>
                <div className="flex flex-col items-center gap-3 py-8 text-center">
                  {cari.trim() !== '' || dusunId !== null || status !== '' ? (
                    <>
                      <p className="text-sm text-muted-foreground">Tidak ada hasil pencarian.</p>
                      <Button
                        type="button"
                        variant="outline"
                        className="h-11 rounded-lg border-[#ddd6cb] bg-white"
                        onClick={() => {
                          setCari('')
                          setDusunId(null)
                          setStatus('')
                        }}
                      >
                        Hapus pencarian
                      </Button>
                    </>
                  ) : (
                    <>
                      <p className="text-sm text-muted-foreground">
                        {desaId === null ? 'Belum ada pelanggan.' : 'Belum ada pelanggan di desa ini.'}
                      </p>
                      {bolehKelola && (
                        <Button type="button" className={KELAS_TOMBOL_UTAMA} onClick={() => setEditing('baru')}>
                          Tambah pelanggan
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      </div>
    </section>
  )
}

function FormPelanggan({
  desaId,
  awal,
  srAwal,
  onSelesai,
}: {
  desaId: number | null
  awal: Pelanggan | null
  /** Titik SR dari tautan peta, untuk pelanggan baru. */
  srAwal: number | null
  onSelesai: () => void
}) {
  const qc = useQueryClient()
  const [form, setForm] = useState<FormPelanggan>({
    nama: awal?.nama ?? '',
    alamat: awal?.alamat ?? '',
    nomorMeter: awal?.nomor_meter ?? '',
    golongan: awal?.golongan_tarif ?? 'rumah_tangga',
    status: awal?.status ?? 'aktif',
    srId: awal?.sr_feature_id ?? srAwal,
    kecamatan: awal?.kecamatan ?? '',
    desaId: awal?.desa_id ?? desaId,
    dusun: awal?.dusun ?? '',
    noHp: awal?.no_hp ?? '',
    rt: awal?.rt ?? '',
    rw: awal?.rw ?? '',
  })
  // Pilihan desa yang sudah diubah manual tidak ditimpa isian awal dari titik SR.
  const desaManual = useRef(awal?.desa_id != null)
  const desaSemua = useQuery({ queryKey: ['pelanggan-desa'], queryFn: daftarDesa })
  const kecamatanAwal = form.kecamatan || (desaSemua.data ?? []).find((d) => d.id === form.desaId)?.kecamatan || ''
  const desaTerpilih = (desaSemua.data ?? []).find((d) => d.id === form.desaId)
  // Pilihan dusun dari toponimi kampung RBI desa terpilih; tetap teks bebas.
  const toponimi = useQuery({
    queryKey: ['toponimi-kampung'],
    queryFn: muatToponimi,
    enabled: desaTerpilih !== undefined,
    staleTime: Infinity,
  })
  const pilihanKampung = desaTerpilih
    ? kampungDiDesa(toponimi.data ?? [], desaTerpilih.nama, desaTerpilih.kecamatan)
    : []
  const [srCari, setSrCari] = useState('')
  const [galat, setGalat] = useState<string | null>(null)
  const sr = useQuery({ queryKey: ['sr-pilihan', desaId, srCari], queryFn: () => daftarSr({ desaId, q: srCari.trim() }) })
  const riwayat = useQuery({
    queryKey: ['riwayat-pelanggan', awal?.id],
    queryFn: () => riwayatPelanggan(awal!.id),
    enabled: awal !== null,
  })
  const simpan = useMutation({
    mutationFn: () => simpanPelanggan(awal?.id ?? null, kePayload(form)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['pelanggan'] })
      qc.invalidateQueries({ queryKey: ['cakupan'] })
      toastSukses('pelanggan.simpan')
      onSelesai()
    },
    onError: (err) => toastGalat(err),
  })

  function kirim(e: FormEvent) {
    e.preventDefault()
    const salah = validasiFormPelanggan(form)
    if (salah) {
      setGalat(salah)
      return
    }
    setGalat(null)
    simpan.mutate()
  }

  return (
    <div className="grid gap-4 rounded-lg border border-[#ddd6cb] bg-white p-4 md:grid-cols-2">
      <form onSubmit={kirim} className="flex flex-col gap-3" aria-label={awal ? 'Ubah pelanggan' : 'Tambah pelanggan'}>
        <h2 className="font-semibold">{awal ? `Ubah ${awal.nama}` : 'Pelanggan baru'}</h2>
        <div className="flex flex-col gap-1">
          <Label htmlFor="pl-nama">Nama</Label>
          <Input id="pl-nama" value={form.nama} onChange={(e) => setForm({ ...form, nama: e.target.value })} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="pl-alamat">Alamat</Label>
          <Input id="pl-alamat" value={form.alamat} onChange={(e) => setForm({ ...form, alamat: e.target.value })} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="pl-kecamatan">Kecamatan</Label>
          <select
            id="pl-kecamatan"
            className={KELAS_SELECT}
            value={kecamatanAwal}
            onChange={(e) => {
              desaManual.current = true
              setForm({ ...form, kecamatan: e.target.value, desaId: null })
            }}
          >
            <option value="">Pilih kecamatan…</option>
            {daftarKecamatan(desaSemua.data ?? []).map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="pl-desa">Desa</Label>
          <select
            id="pl-desa"
            className={KELAS_SELECT}
            value={form.desaId ?? ''}
            disabled={!kecamatanAwal}
            title={!kecamatanAwal ? 'Pilih kecamatan dahulu' : undefined}
            onChange={(e) => {
              desaManual.current = true
              setForm({ ...form, kecamatan: kecamatanAwal, desaId: e.target.value ? Number(e.target.value) : null })
            }}
          >
            <option value="">Pilih desa…</option>
            {desaDiKecamatan(desaSemua.data ?? [], kecamatanAwal).map((d) => (
              <option key={d.id} value={d.id}>
                {d.nama}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="pl-dusun">Dusun</Label>
          <Input
            id="pl-dusun"
            value={form.dusun}
            list="pl-dusun-pilihan"
            placeholder={
              desaTerpilih
                ? 'Pilih kampung RBI atau ketik manual'
                : 'Pilih desa dahulu, atau ketik manual'
            }
            onChange={(e) => setForm({ ...form, dusun: e.target.value })}
          />
          <datalist id="pl-dusun-pilihan">
            {pilihanKampung.map((k) => (
              <option key={`${k.nama}-${k.lon}-${k.lat}`} value={k.nama} />
            ))}
          </datalist>
          {desaTerpilih &&
            (toponimi.isPending ? (
              <p className="text-xs text-muted-foreground">Memuat nama kampung…</p>
            ) : pilihanKampung.length > 0 ? (
              <p className="text-xs text-muted-foreground">
                {pilihanKampung.length} nama kampung RBI di desa ini; boleh ketik manual bila
                tidak ada di daftar. {ATRIBUSI_TOPONIMI}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                Belum ada nama kampung RBI untuk desa ini; isi dusun manual.
              </p>
            ))}
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="pl-no-hp">Nomor HP (opsional)</Label>
          <Input
            id="pl-no-hp"
            value={form.noHp}
            placeholder="081234567890"
            inputMode="tel"
            onChange={(e) => setForm({ ...form, noHp: e.target.value })}
          />
        </div>
        <div className="flex gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="pl-rt">RT (opsional)</Label>
            <Input id="pl-rt" value={form.rt} placeholder="001" className="w-24" onChange={(e) => setForm({ ...form, rt: e.target.value })} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="pl-rw">RW (opsional)</Label>
            <Input id="pl-rw" value={form.rw} placeholder="002" className="w-24" onChange={(e) => setForm({ ...form, rw: e.target.value })} />
          </div>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="pl-meter">Nomor meter (opsional)</Label>
          <Input id="pl-meter" value={form.nomorMeter} onChange={(e) => setForm({ ...form, nomorMeter: e.target.value })} />
        </div>
        <div className="flex gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="pl-golongan">Golongan tarif</Label>
            <select
              id="pl-golongan"
              className={KELAS_SELECT}
              value={form.golongan}
              onChange={(e) => setForm({ ...form, golongan: e.target.value })}
            >
              {GOLONGAN.map((g) => (
                <option key={g.value} value={g.value}>
                  {g.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="pl-status">Status</Label>
            <select
              id="pl-status"
              className={KELAS_SELECT}
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value as StatusPelanggan })}
            >
              <option value="aktif">Aktif</option>
              <option value="putus">Putus</option>
            </select>
          </div>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="pl-sr-cari">Cari titik SR (kode atau nama)</Label>
          <Input id="pl-sr-cari" value={srCari} onChange={(e) => setSrCari(e.target.value)} />
          <select
            id="pl-sr"
            aria-label="Titik SR"
            className={KELAS_SELECT}
            value={form.srId ?? ''}
            onChange={(e) => {
              const srId = e.target.value ? Number(e.target.value) : null
              const terpilih = (sr.data ?? []).find((x) => x.id === srId)
              // Isian awal desa dari jaringan titik SR, hanya bila belum diubah manual.
              if (!desaManual.current && terpilih?.desa_id != null) {
                const d = (desaSemua.data ?? []).find((x) => x.id === terpilih.desa_id)
                setForm({ ...form, srId, desaId: terpilih.desa_id, kecamatan: d?.kecamatan ?? form.kecamatan })
              } else {
                setForm({ ...form, srId })
              }
            }}
          >
            <option value="">Pilih titik SR…</option>
            {(sr.data ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.kode_aset} {s.dusun_nama ? `· ${s.dusun_nama}` : '· belum di dusun'}
              </option>
            ))}
          </select>
          {sr.data?.length === 200 && <p className="text-xs text-muted-foreground">Menampilkan 200 pertama. Persempit pencarian.</p>}
        </div>
        {galat && (
          <p role="alert" className="text-sm text-red-700">
            {galat}
          </p>
        )}
        <div className="flex gap-2">
          <Button type="submit" className={KELAS_TOMBOL_UTAMA} disabled={simpan.isPending}>
            {simpan.isPending ? 'Menyimpan…' : 'Simpan'}
          </Button>
          <Button type="button" variant="outline" onClick={onSelesai}>
            Batal
          </Button>
        </div>
      </form>

      <div className="flex flex-col gap-2">
        <h3 className="font-semibold">Riwayat perubahan</h3>
        {awal === null && <p className="text-sm text-muted-foreground">Riwayat muncul setelah pelanggan disimpan.</p>}
        {riwayat.isPending && awal !== null && <p className="text-sm text-muted-foreground">Memuat riwayat…</p>}
        <ol className="flex flex-col gap-2 text-sm">
          {(riwayat.data ?? []).map((r, i) => (
            <li key={i} className="rounded-lg border border-[#ddd6cb] bg-[#fbfaf8] p-2">
              <div className="font-medium">
                {r.aksi === 'tambah' ? 'Ditambahkan' : 'Diubah'} oleh {r.diubah_oleh}
              </div>
              <div className="text-xs text-muted-foreground">{r.diubah_pada.replace('T', ' ').slice(0, 16)}</div>
              {fieldBerubah(r).map((k) => (
                <div key={k} className="text-xs">
                  {LABEL_FIELD[k] ?? k}: {String(r.sebelum?.[k] ?? '–')} → {String(r.sesudah?.[k] ?? '–')}
                </div>
              ))}
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}

/* ---------- Cakupan ---------- */

function CakupanPanel({ desaId, bolehKelola }: { desaId: number; bolehKelola: boolean }) {
  const cakupan = useQuery({ queryKey: ['cakupan', desaId], queryFn: () => cakupanDesa(desaId) })
  const dusun = useQuery({ queryKey: ['dusun', desaId], queryFn: () => daftarDusun(desaId) })

  return (
    <section className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Persen cakupan = SR terlayani dibagi jumlah rumah dusun. SR terlayani adalah titik SR yang punya pelanggan aktif.
        Jiwa terlayani adalah perkiraan proporsional, bukan hitungan langsung. Di peta, titik SR hijau berarti terlayani
        dan kuning berarti belum.
      </p>
      {cakupan.isError && (
        <p role="alert" className="text-sm text-red-700">
          {(cakupan.error as Error).message}
        </p>
      )}
      <div className="rounded-lg border border-[#ddd6cb] bg-white [&_[data-slot=table-container]]:max-h-[70vh] [&_[data-slot=table-container]]:overflow-auto [&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-[#fbfaf8]">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Dusun</TableHead>
            <TableHead className="text-right">Rumah</TableHead>
            <TableHead className="text-right">Jiwa</TableHead>
            <TableHead className="text-right">SR</TableHead>
            <TableHead className="text-right">Terlayani</TableHead>
            <TableHead className="text-right">Belum</TableHead>
            <TableHead className="text-right">Cakupan</TableHead>
            <TableHead className="text-right">SR terlayani</TableHead>
            <TableHead className="text-right">Jiwa terlayani (perkiraan)</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {[...(cakupan.data?.per_dusun ?? []), ...(cakupan.data ? [cakupan.data.tanpa_dusun, cakupan.data.total] : [])].map(
            (b: BarisCakupan, i) => (
              <TableRow key={`${b.nama}-${i}`} className={b.nama === 'Total desa' ? 'font-semibold' : undefined}>
                <TableCell>{b.nama}</TableCell>
                <TableCell className="text-right tabular-nums">{nf.format(b.jumlah_rumah)}</TableCell>
                <TableCell className="text-right tabular-nums">{nf.format(b.jumlah_jiwa)}</TableCell>
                <TableCell className="text-right tabular-nums">{nf.format(b.cakupan.jumlah_sr)}</TableCell>
                <TableCell className="text-right tabular-nums">{nf.format(b.cakupan.sr_terlayani)}</TableCell>
                <TableCell className="text-right tabular-nums">{nf.format(b.cakupan.sr_belum)}</TableCell>
                <TableCell className="text-right tabular-nums">{persen(b.cakupan.persen_cakupan)}</TableCell>
                <TableCell className="text-right tabular-nums">{persen(b.cakupan.persen_sr_terlayani)}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {b.cakupan.jiwa_terlayani_perkiraan === null ? '–' : nf.format(b.cakupan.jiwa_terlayani_perkiraan)}
                </TableCell>
              </TableRow>
            ),
          )}
          {cakupan.data && cakupan.data.per_dusun.length === 0 && (
            <TableRow>
              <TableCell colSpan={9} className="text-center text-muted-foreground">
                Belum ada dusun di desa ini.
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      </div>

      {bolehKelola && <DusunEditor desaId={desaId} daftar={dusun.data ?? []} />}
      {bolehKelola && <PasangSr desaId={desaId} daftarDusun={dusun.data ?? []} />}
    </section>
  )
}

function DusunEditor({ desaId, daftar }: { desaId: number; daftar: Dusun[] }) {
  const qc = useQueryClient()
  const [pilih, setPilih] = useState<number | 'baru'>('baru')
  const terpilih = daftar.find((d) => d.id === pilih) ?? null
  const [nama, setNama] = useState('')
  const [rumah, setRumah] = useState('0')
  const [jiwa, setJiwa] = useState('0')
  const [galat, setGalat] = useState<string | null>(null)
  const simpan = useMutation({
    mutationFn: () =>
      simpanDusun(desaId, terpilih ? terpilih.id : null, {
        nama,
        jumlah_rumah: Number(rumah),
        jumlah_jiwa: Number(jiwa),
      }),
    onSuccess: () => {
      setGalat(null)
      qc.invalidateQueries({ queryKey: ['dusun', desaId] })
      qc.invalidateQueries({ queryKey: ['cakupan', desaId] })
      toastSukses('dusun.simpan')
      setPilih('baru')
      setNama('')
      setRumah('0')
      setJiwa('0')
    },
    onError: (err) => toastGalat(err),
  })

  function pilihDusun(v: string) {
    const id = v === 'baru' ? 'baru' : Number(v)
    setPilih(id)
    const d = daftar.find((x) => x.id === id)
    setNama(d?.nama ?? '')
    setRumah(String(d?.jumlah_rumah ?? 0))
    setJiwa(String(d?.jumlah_jiwa ?? 0))
  }

  function kirim(e: FormEvent) {
    e.preventDefault()
    if (nama.trim() === '') {
      setGalat('Nama dusun wajib diisi.')
      return
    }
    if (!Number.isInteger(Number(rumah)) || Number(rumah) < 0 || !Number.isInteger(Number(jiwa)) || Number(jiwa) < 0) {
      setGalat('Jumlah rumah dan jiwa harus bilangan bulat nol atau lebih.')
      return
    }
    setGalat(null)
    simpan.mutate()
  }

  return (
    <form onSubmit={kirim} className="flex flex-wrap items-end gap-3 rounded-lg border border-[#ddd6cb] bg-white p-4" aria-label="Data dusun">
      <div className="flex flex-col gap-1">
        <Label htmlFor="dusun-pilih">Dusun</Label>
        <select
          id="dusun-pilih"
          className={KELAS_SELECT}
          value={pilih === 'baru' ? 'baru' : String(pilih)}
          onChange={(e) => pilihDusun(e.target.value)}
        >
          <option value="baru">Dusun baru</option>
          {daftar.map((d) => (
            <option key={d.id} value={d.id}>
              {d.nama}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="dusun-nama">Nama dusun</Label>
        <Input id="dusun-nama" value={nama} onChange={(e) => setNama(e.target.value)} className="h-11 w-48 rounded-lg border-[#ddd6cb] bg-white" />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="dusun-rumah">Jumlah rumah</Label>
        <Input id="dusun-rumah" type="number" min={0} value={rumah} onChange={(e) => setRumah(e.target.value)} className="h-11 w-32 rounded-lg border-[#ddd6cb] bg-white" />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="dusun-jiwa">Jumlah jiwa</Label>
        <Input id="dusun-jiwa" type="number" min={0} value={jiwa} onChange={(e) => setJiwa(e.target.value)} className="h-11 w-32 rounded-lg border-[#ddd6cb] bg-white" />
      </div>
      <Button type="submit" className={KELAS_TOMBOL_UTAMA} disabled={simpan.isPending}>
        {terpilih ? 'Simpan perubahan' : 'Tambah dusun'}
      </Button>
      {galat && (
        <p role="alert" className="w-full text-sm text-red-700">
          {galat}
        </p>
      )}
    </form>
  )
}

function PasangSr({ desaId, daftarDusun }: { desaId: number; daftarDusun: Dusun[] }) {
  const qc = useQueryClient()
  const [cari, setCari] = useState('')
  const sr = useQuery({ queryKey: ['sr-pilihan', desaId, cari], queryFn: () => daftarSr({ desaId, q: cari.trim() }) })
  const pasang = useMutation({
    mutationFn: (args: { featureId: number; dusunId: number | null }) => pasangSrKeDusun(args.featureId, args.dusunId),
    onSuccess: () => {
      toastSukses('sr.pasang')
      qc.invalidateQueries({ queryKey: ['cakupan', desaId] })
      qc.invalidateQueries({ queryKey: ['sr-pilihan', desaId] })
    },
    onError: (err) => toastGalat(err),
  })

  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-semibold">Pasang titik SR ke dusun</h2>
      <Input placeholder="Cari kode atau nama SR" value={cari} onChange={(e) => setCari(e.target.value)} className="h-11 w-64 max-w-full rounded-lg border-[#ddd6cb] bg-white" />
      <div className="rounded-lg border border-[#ddd6cb] bg-white [&_[data-slot=table-container]]:max-h-[70vh] [&_[data-slot=table-container]]:overflow-auto [&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-[#fbfaf8]">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Kode SR</TableHead>
            <TableHead>Dusun</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {(sr.data ?? []).map((s) => (
            <TableRow key={s.id}>
              <TableCell className="font-mono text-xs">{s.kode_aset}</TableCell>
              <TableCell>
                <select
                  aria-label={`Dusun untuk ${s.kode_aset}`}
                  className={KELAS_SELECT}
                  value={s.dusun_id ?? ''}
                  onChange={(e) =>
                    pasang.mutate({ featureId: s.id, dusunId: e.target.value ? Number(e.target.value) : null })
                  }
                >
                  <option value="">Belum di dusun</option>
                  {daftarDusun.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.nama}
                    </option>
                  ))}
                </select>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      </div>
    </section>
  )
}
