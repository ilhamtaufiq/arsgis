import { useQuery } from '@tanstack/react-query'
import { GOLONGAN, pelangganDariSr } from './pelangganApi'

/**
 * Pelanggan yang terhubung ke titik SR yang dipilih di peta. Bila belum ada,
 * tawarkan tambah pelanggan dengan SR dan unitnya sudah terisi. Pelanggan
 * dari tautan deep-link (`pelangganSorotId`) ditandai.
 */
export function SrPelangganPanel({
  srId,
  networkId,
  bolehKelola,
  pelangganSorotId,
}: {
  srId: number
  networkId: number
  bolehKelola: boolean
  pelangganSorotId: number | null
}) {
  const data = useQuery({
    queryKey: ['sr-pelanggan', srId],
    queryFn: () => pelangganDariSr(srId),
  })

  return (
    <section className="sr-pelanggan" aria-label="Pelanggan titik SR ini">
      <h3>Pelanggan</h3>
      {data.isPending && <p className="panel-muted">Memuat pelanggan…</p>}
      {data.isError && (
        <p role="alert" className="panel-error">
          {(data.error as Error).message}
        </p>
      )}
      {data.data && data.data.pelanggan.length === 0 && (
        <>
          <p className="panel-muted">Titik SR ini belum punya pelanggan.</p>
          {bolehKelola && (
            <a className="info-link" href={`/pelanggan?sr=${srId}&unit=${networkId}`}>
              Tambah pelanggan untuk SR ini →
            </a>
          )}
        </>
      )}
      {(data.data?.pelanggan ?? []).map((p) => (
        <div key={p.id} className={p.id === pelangganSorotId ? 'sr-pelanggan-item sorot' : 'sr-pelanggan-item'}>
          <strong>{p.nama}</strong>
          <span className="panel-muted">
            {' '}
            · {p.status === 'aktif' ? 'Aktif' : 'Putus'} ·{' '}
            {GOLONGAN.find((g) => g.value === p.golongan_tarif)?.label ?? p.golongan_tarif}
          </span>
          <dl>
            <div>
              <dt>Nomor meter</dt>
              <dd>{p.nomor_meter ?? 'Belum terpasang'}</dd>
            </div>
            <div>
              <dt>Dusun</dt>
              <dd>{p.dusun ?? p.dusun_nama ?? 'Belum diisi'}</dd>
            </div>
            {p.no_hp && (
              <div>
                <dt>No. HP</dt>
                <dd>{p.no_hp}</dd>
              </div>
            )}
            {(p.rt || p.rw) && (
              <div>
                <dt>RT/RW</dt>
                <dd>
                  {p.rt ?? '–'}/{p.rw ?? '–'}
                </dd>
              </div>
            )}
          </dl>
          <a className="info-link" href={`/pelanggan?pelanggan=${p.id}`}>
            Buka data pelanggan →
          </a>
        </div>
      ))}
    </section>
  )
}
