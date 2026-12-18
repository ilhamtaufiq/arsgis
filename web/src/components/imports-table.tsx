import { labelStatusBatch } from '@/importLogic'
import { formatTanggal } from '../format'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { StatusState } from '@/components/shared/StatusState'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { DashboardData } from '@/dashboardApi'

type Item = DashboardData['impor_terakhir'][number]

/** Tabel 10 impor terakhir. Hanya tampil untuk editor dan admin. */
export function ImportsTable({ rows }: { rows: Item[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Impor terakhir</CardTitle>
        <CardDescription>Batch KML yang diunggah ke jaringan ini</CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <StatusState tipe="kosong" judul="Belum ada impor" deskripsi="Belum ada batch KML yang diunggah ke jaringan ini." />
        ) : (
          <div className="max-h-96 overflow-auto rounded-lg border">
            <Table>
              <TableHeader className="sticky top-0 z-10 bg-card [&_th]:bg-card">
                <TableRow>
                  <TableHead>Berkas</TableHead>
                  <TableHead>Oleh</TableHead>
                  <TableHead className="text-right">Fitur</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Waktu</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell className="max-w-56 truncate font-medium">{i.nama_file}</TableCell>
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
          </div>
        )}
      </CardContent>
    </Card>
  )
}
