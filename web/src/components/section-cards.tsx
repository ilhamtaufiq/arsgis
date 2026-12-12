import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { formatKm } from '../format'

const nf = (n: number, digits = 0) => n.toLocaleString('id-ID', { maximumFractionDigits: digits })

type Props = {
  /** True selama data dashboard belum tiba: tampilkan skeleton, bukan angka 0. */
  memuat?: boolean
  totalFitur: number
  totalKm: number
  jenis: number
  bisaSr: boolean
  totalSr: number
}

/** Empat kartu ringkasan, data dari endpoint dashboard. */
export function SectionCards({ memuat = false, totalFitur, totalKm, jenis, bisaSr, totalSr }: Props) {
  if (memuat) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" role="status" aria-label="Memuat ringkasan dashboard">
        {['Total fitur', 'Panjang pipa', 'Sambungan rumah', 'Jenis fitur'].map((label) => (
          <Card key={label} aria-hidden="true">
            <CardHeader>
              <CardDescription>{label}</CardDescription>
              <div className="h-9 w-24 animate-pulse rounded-md bg-muted" />
            </CardHeader>
            <CardContent>
              <div className="h-4 w-32 animate-pulse rounded bg-muted" />
            </CardContent>
          </Card>
        ))}
      </div>
    )
  }
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Card>
        <CardHeader>
          <CardDescription>Total fitur</CardDescription>
          <CardTitle className="text-3xl tabular-nums">{nf(totalFitur)}</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">Semua jenis fitur, tersebar di {jenis} jenis</CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardDescription>Panjang pipa</CardDescription>
          <CardTitle className="text-3xl tabular-nums">{formatKm(totalKm)}</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">Transmisi dan distribusi</CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardDescription>Sambungan rumah</CardDescription>
          <CardTitle className="text-3xl tabular-nums">{bisaSr ? nf(totalSr) : '–'}</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          {bisaSr ? 'Data pelanggan' : 'Hanya untuk editor dan admin'}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardDescription>Jenis fitur</CardDescription>
          <CardTitle className="text-3xl tabular-nums">{jenis}</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">Pipa, valve, reservoir, dan lainnya</CardContent>
      </Card>
    </div>
  )
}
