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

/** Empat kartu ringkasan ringkas, data dari endpoint dashboard. */
export function SectionCards({ memuat = false, totalFitur, totalKm, jenis, bisaSr, totalSr }: Props) {
  const kartu: { label: string; nilai: string; konteks: string }[] = [
    {
      label: 'Total fitur',
      nilai: nf(totalFitur),
      konteks: `Semua jenis fitur, tersebar di ${jenis} jenis`,
    },
    {
      label: 'Panjang pipa',
      nilai: formatKm(totalKm),
      konteks: 'Pipa transmisi dan distribusi',
    },
    {
      label: 'Sambungan rumah',
      nilai: bisaSr ? nf(totalSr) : '–',
      konteks: bisaSr ? 'SR terpetakan dari data pelanggan' : 'Hanya untuk editor dan admin',
    },
    {
      label: 'Jenis fitur',
      nilai: nf(jenis),
      konteks: 'Pipa, katup, reservoir, dan lainnya',
    },
  ]

  if (memuat) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" role="status" aria-label="Memuat ringkasan dashboard">
        {kartu.map(({ label }) => (
          <Card key={label} aria-hidden="true" className="gap-2 py-4">
            <CardHeader className="gap-1 px-4">
              <CardDescription>{label}</CardDescription>
              <div className="h-8 w-24 animate-pulse rounded-md bg-muted" />
            </CardHeader>
            <CardContent className="px-4">
              <div className="h-4 w-32 animate-pulse rounded bg-muted" />
            </CardContent>
          </Card>
        ))}
      </div>
    )
  }
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {kartu.map(({ label, nilai, konteks }) => (
        <Card key={label} className="gap-2 py-4">
          <CardHeader className="gap-1 px-4">
            <CardDescription>{label}</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{nilai}</CardTitle>
          </CardHeader>
          <CardContent className="px-4 text-sm text-muted-foreground">{konteks}</CardContent>
        </Card>
      ))}
    </div>
  )
}
