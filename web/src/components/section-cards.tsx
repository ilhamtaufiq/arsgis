import { Layers, Shapes, Users, Waypoints, type LucideIcon } from 'lucide-react'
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
  const kartu: { label: string; nilai: string; konteks: string; ikon: LucideIcon; aksen: string }[] = [
    {
      label: 'Total fitur',
      ikon: Layers,
      aksen: '#b8431f',
      nilai: nf(totalFitur),
      konteks: `Semua jenis fitur, tersebar di ${jenis} jenis`,
    },
    {
      label: 'Panjang pipa',
      ikon: Waypoints,
      aksen: '#1f2937',
      nilai: formatKm(totalKm),
      konteks: 'Pipa transmisi dan distribusi',
    },
    {
      label: 'Sambungan rumah',
      ikon: Users,
      aksen: '#7a8b6f',
      nilai: bisaSr ? nf(totalSr) : '–',
      konteks: bisaSr ? 'SR terpetakan dari data pelanggan' : 'Hanya untuk editor dan admin',
    },
    {
      label: 'Jenis fitur',
      ikon: Shapes,
      aksen: '#c98a5e',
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
      {kartu.map(({ label, nilai, konteks, ikon: Ikon, aksen }) => (
        <Card key={label} className="gap-2 border-t-4 py-4" style={{ borderTopColor: aksen }}>
          <CardHeader className="gap-1 px-4">
            <CardDescription className="flex items-center gap-2 text-xs font-semibold tracking-wide uppercase">
              <Ikon className="size-4" style={{ color: aksen }} aria-hidden="true" />
              {label}
            </CardDescription>
            <CardTitle className="text-3xl tabular-nums">{nilai}</CardTitle>
          </CardHeader>
          <CardContent className="px-4 text-sm text-muted-foreground">{konteks}</CardContent>
        </Card>
      ))}
    </div>
  )
}
