import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { StatusState } from '@/components/shared/StatusState'
import { Button } from '@/components/ui/button'
import { navigate, Tautan } from './shell/navigasi'
import { formatKm } from './format'

type Status = 'lengkap' | 'selisih_sr' | 'belum_dipetakan' | 'tanpa_batas'

type Row = {
  id: number
  nama: string
  kecamatan: string
  punya_batas: boolean
  punya_pokmas: boolean
  pokmas_konflik: boolean
  sr_tercatat: number
  sr_peta: number
  pipa_km: number
  unit_count: number
  status: Status
}

type Data = {
  ringkasan: {
    jumlah_desa: number
    per_status: Partial<Record<Status, number>>
    sr_tercatat: number
    sr_peta: number
    pipa_km: number
    tanpa_pokmas: number
    pokmas_konflik: number
  }
  data: Row[]
}

// Warna badge bermakna: hijau lengkap, merah selisih, kuning tua belum dipetakan (masalah terbesar), abu tanpa batas.
const STATUS: Record<Status, { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline'; kelas?: string; hint: string }> = {
  lengkap: { label: 'Lengkap', variant: 'default', kelas: 'bg-green-700 text-white', hint: 'SR di peta sama dengan SR tercatat' },
  selisih_sr: { label: 'Selisih SR', variant: 'destructive', hint: 'SR di peta berbeda dengan SR tercatat' },
  belum_dipetakan: { label: 'Belum dipetakan', variant: 'default', kelas: 'bg-amber-700 text-white', hint: 'Belum ada fitur jaringan' },
  tanpa_batas: { label: 'Tanpa batas', variant: 'secondary', hint: 'Desa belum punya poligon batas' },
}

const nf = (n: number, d = 0) => n.toLocaleString('id-ID', { maximumFractionDigits: d })

/** Kelengkapan data per desa untuk editor dan admin: SR tercatat dibanding SR di peta. */
type KolomSort = 'nama' | 'kecamatan' | 'sr_tercatat' | 'sr_peta' | 'pipa_km' | 'unit_count'
const PER_HALAMAN = 25

export function KelengkapanCard() {
  const [status, setStatus] = useState<'semua' | Status>('semua')
  const [cari, setCari] = useState('')
  const [sort, setSort] = useState<{ kolom: KolomSort; naik: boolean }>({ kolom: 'nama', naik: true })
  const [halaman, setHalaman] = useState(1)
  const data = useQuery({
    queryKey: ['kelengkapan'],
    queryFn: async (): Promise<Data> => {
      const res = await fetch('/api/v1/dashboard/kelengkapan')
      if (!res.ok) throw new Error(`Kelengkapan gagal dimuat (${res.status})`)
      return (await res.json()) as Data
    },
    staleTime: 60_000,
  })

  const rows = useMemo(() => {
    const q = cari.trim().toLowerCase()
    const terfilter = (data.data?.data ?? []).filter(
      (r) =>
        (status === 'semua' || r.status === status) &&
        (q === '' || r.nama.toLowerCase().includes(q) || r.kecamatan.toLowerCase().includes(q)),
    )
    const arah = sort.naik ? 1 : -1
    return [...terfilter].sort((a, b) => {
      const va = a[sort.kolom]
      const vb = b[sort.kolom]
      return (typeof va === 'string' ? va.localeCompare(vb as string, 'id') : (va as number) - (vb as number)) * arah
    })
  }, [data.data, status, cari, sort])
  const totalHalaman = Math.max(1, Math.ceil(rows.length / PER_HALAMAN))
  useEffect(() => setHalaman(1), [status, cari])
  useEffect(() => {
    if (halaman > totalHalaman) setHalaman(totalHalaman)
  }, [halaman, totalHalaman])
  const halamanRows = rows.slice((halaman - 1) * PER_HALAMAN, halaman * PER_HALAMAN)
  const toggleSort = (kolom: KolomSort) =>
    setSort((s) => (s.kolom === kolom ? { kolom, naik: !s.naik } : { kolom, naik: true }))
  const kepalaSort = (kolom: KolomSort, label: string, kanan = false) => (
    <TableHead className={kanan ? 'text-right' : undefined} aria-sort={sort.kolom === kolom ? (sort.naik ? 'ascending' : 'descending') : undefined}>
      <button type="button" className="inline-flex min-h-11 items-center font-medium hover:underline" onClick={() => toggleSort(kolom)}>
        {label}
        {sort.kolom === kolom ? (sort.naik ? ' ↑' : ' ↓') : ''}
      </button>
    </TableHead>
  )
  const ring = data.data?.ringkasan

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="grid gap-1">
          <CardTitle className="text-base">Kelengkapan data per desa</CardTitle>
          <CardDescription>
            Membandingkan SR (sambungan rumah) tercatat di Arumanis dengan SR yang sudah dipetakan di arsgis.
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={cari}
            onChange={(e) => setCari(e.target.value)}
            placeholder="Cari nama desa atau kecamatan…"
            aria-label="Cari nama desa atau kecamatan"
            className="h-11 w-64 max-w-full rounded-lg border bg-transparent px-3 text-sm"
          />
        <Select value={status} onValueChange={(v) => setStatus(v as 'semua' | Status)}>
          <SelectTrigger className="h-11 w-44" aria-label="Filter status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="semua">Semua status</SelectItem>
            {(Object.keys(STATUS) as Status[]).map((s) => (
              <SelectItem key={s} value={s}>
                {STATUS[s].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {data.isError && (
          <StatusState
            tipe="gagal"
            judul="Kelengkapan data gagal dimuat"
            deskripsi={(data.error as Error).message}
            aksi={
              <Button variant="outline" onClick={() => data.refetch()} disabled={data.isFetching}>
                {data.isFetching ? 'Memuat…' : 'Coba lagi'}
              </Button>
            }
          />
        )}

        {ring && (
          <div className="grid gap-3 sm:grid-cols-4">
            {(Object.keys(STATUS) as Status[]).map((s) => (
              <div
                key={s}
                className={
                  s === 'belum_dipetakan'
                    ? 'rounded-lg border border-amber-700/50 bg-amber-50 p-3'
                    : 'rounded-lg border p-3'
                }
                title={STATUS[s].hint}
              >
                <p className={s === 'belum_dipetakan' ? 'text-xs font-semibold text-amber-900' : 'text-xs text-muted-foreground'}>
                  {STATUS[s].label}
                  {s === 'belum_dipetakan' ? ' — perlu dipetakan' : ''}
                </p>
                <p className="text-xl font-semibold tabular-nums">{nf(ring.per_status[s] ?? 0)} desa</p>
              </div>
            ))}
            <div className="rounded-lg border p-3 sm:col-span-4 text-sm text-muted-foreground">
              SR tercatat <strong className="text-foreground">{nf(ring.sr_tercatat)}</strong> · SR di peta{' '}
              <strong className="text-foreground">{nf(ring.sr_peta)}</strong> · pipa{' '}
              <strong className="text-foreground">{formatKm(ring.pipa_km)}</strong> · desa tanpa profil Pokmas{' '}
              <strong className="text-foreground">{nf(ring.tanpa_pokmas)}</strong>
              {ring.pokmas_konflik > 0 && (
                <>
                  {' '}· Pokmas berbeda antar unit <strong className="text-foreground">{nf(ring.pokmas_konflik)}</strong>
                </>
              )}
            </div>
          </div>
        )}

        <div className="max-h-[480px] overflow-auto rounded-lg border">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-card [&_th]:bg-card">
              <TableRow>
                {kepalaSort('nama', 'Desa')}
                {kepalaSort('kecamatan', 'Kecamatan')}
                <TableHead>Status</TableHead>
                {kepalaSort('sr_tercatat', 'SR tercatat', true)}
                {kepalaSort('sr_peta', 'SR di peta', true)}
                {kepalaSort('pipa_km', 'Pipa (km)', true)}
                <TableHead>Pokmas</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {halamanRows.map((r) => (
                <TableRow
                  key={r.id}
                  className="cursor-pointer hover:bg-muted/50"
                  onClick={() => navigate(`/desa/${r.id}`)}
                >
                  <TableCell className="font-medium">
                    <Tautan href={`/desa/${r.id}`} className="hover:underline" onClick={(e) => e.stopPropagation()}>
                      {r.nama}
                    </Tautan>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{r.kecamatan}</TableCell>
                  <TableCell>
                    <Badge variant={STATUS[r.status].variant} className={STATUS[r.status].kelas} title={STATUS[r.status].hint}>
                      {STATUS[r.status].label}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{nf(r.sr_tercatat)}</TableCell>
                  <TableCell className="text-right tabular-nums">{nf(r.sr_peta)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatKm(r.pipa_km).replace(' km','')}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {!r.punya_pokmas ? 'Belum ada' : r.pokmas_konflik ? 'Berbeda antar unit' : 'Terisi'}
                  </TableCell>
                </TableRow>
              ))}
              {data.data && rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="py-6 text-center text-muted-foreground">
                    {(data.data?.data.length ?? 0) === 0
                      ? 'Belum ada data desa.'
                      : 'Tidak ada desa yang cocok dengan filter/pencarian ini.'}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
          <span aria-live="polite">
            {rows.length} desa · halaman {halaman} dari {totalHalaman}
          </span>
          <span className="flex gap-2">
            <button type="button" className="min-h-11 rounded-md border px-3 disabled:opacity-50" disabled={halaman <= 1} onClick={() => setHalaman((h) => h - 1)}>
              Sebelumnya
            </button>
            <button type="button" className="min-h-11 rounded-md border px-3 disabled:opacity-50" disabled={halaman >= totalHalaman} onClick={() => setHalaman((h) => h + 1)}>
              Berikutnya
            </button>
          </span>
        </div>
      </CardContent>
    </Card>
  )
}
