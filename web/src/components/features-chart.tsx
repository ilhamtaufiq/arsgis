import { Bar, BarChart, CartesianGrid, Cell, LabelList, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { StatusState } from '@/components/shared/StatusState'

const config = {
  jumlah: { label: 'Jumlah', color: 'var(--primary)' },
} satisfies ChartConfig

const nf = (n: number) => n.toLocaleString('id-ID')

/** label: label penuh (tooltip). labelSumbu: versi pendek untuk sumbu X. */
type Item = { label: string; labelSumbu: string; jumlah: number; color: string }

/** Grafik batang jumlah fitur per jenis, dengan label data di atas tiap batang. */
export function FeaturesChart({ data }: { data: Item[] }) {
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>Fitur per jenis</CardTitle>
        <CardDescription>Jumlah fitur di unit SPAM yang ditampilkan</CardDescription>
      </CardHeader>
      <CardContent>
        {data.length === 0 ? (
          <StatusState tipe="kosong" judul="Belum ada fitur" deskripsi="Belum ada fitur jaringan yang terpetakan untuk ditampilkan." />
        ) : (
          <ChartContainer config={config} className="h-64 w-full">
            <BarChart data={data} margin={{ left: 0, right: 8, top: 20 }} barCategoryGap="38%">
              <CartesianGrid vertical={false} stroke="#e7dfd2" strokeDasharray="3 5" />
              <XAxis
                dataKey="labelSumbu"
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                interval={0}
                height={28}
                tick={{ fontSize: 11, fill: '#5b6470' }}
              />
              <YAxis tickLine={false} axisLine={false} width={40} tick={{ fontSize: 11, fill: '#5b6470' }} tickFormatter={(v: number) => nf(v)} />
              <ChartTooltip
                cursor={false}
                content={
                  <ChartTooltipContent
                    labelFormatter={(_value, payload) =>
                      (payload?.[0]?.payload as Item | undefined)?.label ?? _value
                    }
                  />
                }
              />
              <Bar dataKey="jumlah" fill="var(--color-jumlah)" radius={[4, 4, 0, 0]} maxBarSize={38} isAnimationActive={false}>
                {data.map((d) => (
                  <Cell key={d.label} fill={d.color} />
                ))}
                <LabelList
                  dataKey="jumlah"
                  position="top"
                  formatter={(v: unknown) => nf(Number(v))}
                  className="fill-foreground text-xs tabular-nums"
                />
              </Bar>
            </BarChart>
          </ChartContainer>
        )}
      </CardContent>
    </Card>
  )
}
