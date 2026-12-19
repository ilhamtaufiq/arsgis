import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { MapPin } from 'lucide-react'
import { fetchCekTitik, formatKoordinat, labelStatusCek, type AsetTerdekat } from './cekTitik'
import { ambilElevasiSumber, labelSumberElevasi } from './elevasi'
import { FEATURE_META } from './featureIcons'
import { formatJarak } from './format'
import { useMapStore } from './store'
import type { FeatureType } from './types'
import './cek-titik.css'

function barisAset(label: string, aset: AsetTerdekat | null, radiusM: number): [string, string] {
  if (!aset) return [label, `Tidak ada dalam radius ${formatJarak(radiusM)}`]
  const jenis = FEATURE_META[aset.jenis as FeatureType]?.label ?? aset.jenis
  const nama = aset.nama ?? aset.kode_aset
  const diameter = aset.diameter_mm ? `, diameter ${aset.diameter_mm} mm` : ''
  const unit = aset.unit_nama ? ` · ${aset.unit_nama}` : ''
  return [label, `${nama} (${jenis}${diameter}) — ${formatJarak(aset.jarak_m)}${unit}`]
}

/** Panel hasil cek titik layanan. Tampil selama mode cek titik aktif. */
export function CekTitikPanel() {
  const aktif = useMapStore((s) => s.cekTitikAktif)
  const titik = useMapStore((s) => s.titikCek)
  const setAktif = useMapStore((s) => s.setCekTitikAktif)
  const [tersalin, setTersalin] = useState(false)

  const hasil = useQuery({
    queryKey: ['cek-titik', titik?.lat, titik?.lng],
    queryFn: ({ signal }) => fetchCekTitik(titik!.lat, titik!.lng, signal),
    enabled: aktif && titik !== null,
  })

  // Elevasi tanah titik dari DEM; gagal tidak menghalangi hasil cek titik.
  const elevasi = useQuery({
    queryKey: ['elevasi-dem', titik?.lat, titik?.lng],
    queryFn: ({ signal }) => ambilElevasiSumber([{ lat: titik!.lat, lng: titik!.lng }], { signal }),
    enabled: aktif && titik !== null,
    staleTime: Infinity,
  })

  if (!aktif) return null

  const data = hasil.data
  const status = data ? labelStatusCek(data.status) : null
  const rows: [string, string][] = data
    ? [
        ['Desa', data.desa ? `${data.desa.nama}, Kec. ${data.desa.kecamatan}` : 'Di luar batas desa Cianjur'],
        [
          'Unit SPAM desa ini',
          data.units.length
            ? data.units.map((u) => u.nama ?? `Unit #${u.id}`).join('; ')
            : 'Belum ada unit tercatat',
        ],
        barisAset('Pipa terdekat', data.pipa_terdekat, data.radius_m),
        barisAset('Sumber terdekat', data.sumber_terdekat, data.radius_m),
        ...(data.sr_terdekat ? [barisAset('Sambungan rumah terdekat', data.sr_terdekat, data.radius_m)] : []),
      ]
    : []

  async function salinKoordinat() {
    if (!titik) return
    try {
      await navigator.clipboard.writeText(formatKoordinat(titik.lat, titik.lng))
      setTersalin(true)
    } catch {
      setTersalin(false)
    }
  }

  return (
    <aside className="info cek-titik" aria-label="Hasil cek titik layanan">
      <div className="info-head">
        <span className="info-icon" aria-hidden="true">
          <MapPin size={22} />
        </span>
        <strong>Cek titik layanan</strong>
        <button type="button" onClick={() => setAktif(false)} aria-label="Tutup cek titik">
          ×
        </button>
      </div>

      {!titik && <p className="cek-titik-petunjuk">Klik satu titik di peta untuk melihat desa, unit SPAM, dan jaringan terpetakan terdekatnya.</p>}
      {titik && hasil.isPending && <p className="cek-titik-petunjuk" role="status">Memeriksa titik…</p>}
      {titik && hasil.isError && (
        <div>
          <p className="cek-titik-petunjuk" role="alert">Hasil cek titik gagal dimuat.</p>
          <button type="button" className="cek-titik-aksi" onClick={() => hasil.refetch()}>
            Coba lagi
          </button>
        </div>
      )}

      {data && status && (
        <>
          <p className={`cek-titik-status status-${data.status}`}>
            <strong>{status.judul}</strong>
            <span>{status.keterangan}</span>
          </p>
          <dl>
            {rows.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
            <div>
              <dt>Koordinat</dt>
              <dd>{formatKoordinat(data.lat, data.lng)}</dd>
            </div>
            <div>
              <dt>Elevasi tanah</dt>
              <dd>
                {elevasi.data?.[0]?.nilai !== null && elevasi.data?.[0]?.nilai !== undefined
                  ? `${elevasi.data[0].nilai.toFixed(1).replace('.', ',')} m (${labelSumberElevasi(elevasi.data[0].sumber)})`
                  : elevasi.isPending
                    ? 'Mendeteksi…'
                    : 'Tidak terdeteksi'}
              </dd>
            </div>
          </dl>
          <p className="cek-titik-catatan">
            Indikasi ini hanya membaca jaringan yang sudah terpetakan di arsgis, bukan kepastian sambungan.
          </p>
          <div className="cek-titik-aksi-baris">
            <button type="button" className="cek-titik-aksi" onClick={salinKoordinat}>
              {tersalin ? 'Koordinat tersalin' : 'Salin koordinat'}
            </button>
            {data.pipa_terdekat && (
              <a className="cek-titik-aksi" href={`/om?unit=${data.pipa_terdekat.network_id}`}>
                Buka O&amp;M unit ini
              </a>
            )}
            {data.desa && (
              <a className="cek-titik-aksi" href={`/desa/${data.desa.id}`}>
                Detail desa
              </a>
            )}
          </div>
        </>
      )}
    </aside>
  )
}
