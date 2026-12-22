import { useState } from 'react'
import './unduh-peta.css'
import type { Feature, FeatureCollection } from 'geojson'
import type { User } from '../api'
import { cekIzinUnduhPeta } from './keluaranApi'
import { bolehSertakanSr, bolehUnduhPeta, gabungFitur } from './keluaranLogika'

/**
 * Unduh peta PDF/PNG tampilan saat ini untuk pengguna berwenang
 * (editor, admin, kpspam unit tugas). Gambar adalah peta vektor
 * skematik dari fitur yang sedang tampil, tanpa basemap raster.
 * Titik SR dibuang secara bawaan; menyertakannya butuh pilihan
 * eksplisit dengan peringatan data pribadi dan pemeriksaan izin
 * backend sebelum berkas dibuat.
 */
export function UnduhPetaPanel({
  user,
  fitur,
  desa,
  perumdam,
}: {
  user: User | null
  fitur: Feature[]
  desa?: FeatureCollection
  perumdam?: FeatureCollection
}) {
  const [terbuka, setTerbuka] = useState(false)
  const [sertakanSr, setSertakanSr] = useState(false)
  const [sibuk, setSibuk] = useState<'pdf' | 'png' | null>(null)
  const [galat, setGalat] = useState<string | null>(null)

  if (!bolehUnduhPeta(user?.role)) return null

  async function unduh(format: 'pdf' | 'png') {
    setSibuk(format)
    setGalat(null)
    try {
      const izin = await cekIzinUnduhPeta(sertakanSr)
      if (!izin.diizinkan) throw new Error('Peran ini tidak boleh mengunduh peta')
      const pilihan = {
        judul: 'Peta tampilan saat ini',
        fitur: gabungFitur(
          { type: 'FeatureCollection', features: fitur },
          desa,
          perumdam,
        ),
        sertakanSr: izin.sertakan_sr,
        keterangan: izin.sertakan_sr
          ? 'Unduhan internal memuat titik SR atas pilihan eksplisit'
          : 'Peta vektor skematik tanpa titik SR dan tanpa basemap raster',
      }
      const { buatPdfPeta, buatPngPeta, unduhBlob } = await import('./pdfKeluaran')
      if (format === 'pdf') {
        buatPdfPeta(pilihan).save('peta-tampilan-arsgis.pdf')
      } else {
        unduhBlob(await buatPngPeta(pilihan), 'peta-tampilan-arsgis.png')
      }
    } catch (e) {
      setGalat(e instanceof Error ? e.message : 'Unduhan peta gagal')
    } finally {
      setSibuk(null)
    }
  }

  return (
    <div className="unduh-peta">
      <button
        type="button"
        title="Unduh peta tampilan saat ini sebagai PDF atau PNG"
        aria-expanded={terbuka}
        onClick={() => setTerbuka((sebelum) => !sebelum)}
      >
        Unduh peta
      </button>
      {terbuka && (
        <div className="unduh-peta-panel" role="group" aria-label="Unduh peta">
          <p>
            Peta vektor skematik dari tampilan saat ini, tanpa basemap raster. Titik SR
            dibuang secara bawaan.
          </p>
          {bolehSertakanSr(user?.role) && (
            <label>
              <input
                type="checkbox"
                checked={sertakanSr}
                onChange={(e) => setSertakanSr(e.target.checked)}
              />{' '}
              Sertakan titik SR
            </label>
          )}
          {sertakanSr && (
            <p role="alert">
              Peringatan data pribadi: berkas akan memuat titik sambungan rumah pelanggan.
              Jangan disebar ke publik.
            </p>
          )}
          <div>
            <button type="button" disabled={sibuk !== null} onClick={() => unduh('pdf')}>
              {sibuk === 'pdf' ? 'Menyiapkan…' : 'PDF'}
            </button>
            <button type="button" disabled={sibuk !== null} onClick={() => unduh('png')}>
              {sibuk === 'png' ? 'Menyiapkan…' : 'PNG'}
            </button>
          </div>
          {galat && <p role="alert">{galat}</p>}
        </div>
      )}
    </div>
  )
}
