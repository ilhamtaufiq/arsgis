import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { fetchMe, fetchNetworks, kpspamTanpaUnit } from '../api'
import { GangguanPanel } from './GangguanPanel'
import { JatuhTempoPanel } from './JatuhTempoPanel'
import { RehabPanel } from './RehabPanel'
import { daftarGangguan, jatuhTempo, rehabPrioritas } from './omApi'
import { bolehCatat } from './omLogic'
import './om.css'

type Tab = 'gangguan' | 'jatuh-tempo' | 'rehab'

const TAB: { id: Tab; label: string }[] = [
  { id: 'gangguan', label: 'Laporan gangguan' },
  { id: 'jatuh-tempo', label: 'Jatuh tempo perawatan' },
  { id: 'rehab', label: 'Prioritas rehabilitasi' },
]

/** Halaman operasi dan pemeliharaan. Hanya untuk pengguna yang sudah masuk (dibungkus LoginGate). */
export function OmPage() {
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe })
  const networks = useQuery({ queryKey: ['networks'], queryFn: fetchNetworks })
  const units = (networks.data ?? []).filter((n) => n.unit_spam_id !== null)
  const dariUrl = Number(new URLSearchParams(window.location.search).get('unit'))
  const [pilihan, setPilihan] = useState<number | null>(null)
  const [tab, setTab] = useState<Tab>('gangguan')

  const networkId = pilihan ?? (units.some((u) => u.id === dariUrl) ? dariUrl : (units[0]?.id ?? null))
  const bisaCatat = bolehCatat(me.data?.role)

  // Hitungan badge tab memakai kunci query yang sama dengan panelnya, jadi tidak ada permintaan tambahan.
  const gangguan = useQuery({
    queryKey: ['om', 'gangguan', networkId, ''],
    queryFn: () => daftarGangguan({ networkId: networkId as number }),
    enabled: networkId !== null,
  })
  const perawatan = useQuery({
    queryKey: ['om', 'jatuh-tempo', networkId, 30],
    queryFn: () => jatuhTempo(networkId as number, 30),
    enabled: networkId !== null,
  })
  const rehab = useQuery({
    queryKey: ['om', 'rehab-prioritas', networkId],
    queryFn: () => rehabPrioritas(networkId as number),
    enabled: networkId !== null,
  })
  const jumlah: Record<Tab, number | undefined> = {
    gangguan: gangguan.data?.length,
    'jatuh-tempo': perawatan.data?.length,
    rehab: rehab.data?.length,
  }

  return (
    <main className="om-halaman">
      <header className="om-header">
        <div>
          <h1>Operasi &amp; pemeliharaan</h1>
          <p className="om-subjudul">
            Pantau gangguan, jadwal perawatan, dan tindak lanjut perbaikan di tiap unit SPAM — dari laporan masuk
            sampai selesai.
          </p>
        </div>
      </header>

      {networks.isError && <p role="alert" className="om-error">{(networks.error as Error).message}</p>}
      {kpspamTanpaUnit(me.data ?? null) ? (
        <p className="om-muted" role="status">
          Akun KPSPAM ini belum ditugaskan unit SPAM oleh admin, jadi belum ada data operasi dan pemeliharaan
          yang bisa ditampilkan. Hubungi admin untuk penugasan unit.
        </p>
      ) : (
        networkId === null && networks.isSuccess && <p className="om-muted">Belum ada unit SPAM.</p>
      )}

      {networkId !== null && (
        <>
          <div className="om-tab-baris">
            <nav className="om-tab" aria-label="Bagian operasi dan pemeliharaan">
              {TAB.map((t) => (
                <button key={t.id} type="button" aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>
                  {t.label}
                  {jumlah[t.id] !== undefined && <span className="om-tab-badge">{jumlah[t.id]}</span>}
                </button>
              ))}
            </nav>
            <label className="om-field om-unit">
              Unit SPAM
              <select value={networkId ?? ''} onChange={(e) => setPilihan(Number(e.target.value))} disabled={units.length === 0}>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nama}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {tab === 'gangguan' && <GangguanPanel networkId={networkId} bisaCatat={bisaCatat} />}
          {tab === 'jatuh-tempo' && (
            <section className="om-kartu">
              <JatuhTempoPanel networkId={networkId} bisaCatat={bisaCatat} />
            </section>
          )}
          {tab === 'rehab' && (
            <section className="om-kartu">
              <RehabPanel networkId={networkId} />
            </section>
          )}
        </>
      )}
    </main>
  )
}
