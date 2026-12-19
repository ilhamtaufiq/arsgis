import { ATRIBUSI_ARTESIS, CATATAN_KONSERVASI, KELAS_ZONA_KONSERVASI, WARNA_CAT } from './artesis'
import './lapisan-data.css'

export type LapisanDataAktif = {
  hillshade: boolean
  cat: boolean
  konservasi: boolean
}

export const LAPISAN_DATA_AWAL: LapisanDataAktif = { hillshade: false, cat: false, konservasi: false }

const PILIHAN: { id: keyof LapisanDataAktif; label: string; keterangan: string }[] = [
  {
    id: 'hillshade',
    label: 'Hillshade DEMNAS',
    keterangan: 'Bayangan relief dari DEMNAS BIG; membantu membaca arah aliran dan punggungan',
  },
  {
    id: 'cat',
    label: 'Cekungan air tanah',
    keterangan: 'Batas Cekungan Air Tanah ARTESIS, termasuk CAT Cianjur dan Cibuni',
  },
  {
    id: 'konservasi',
    label: 'Zona konservasi',
    keterangan: 'Kelas zona konservasi air tanah ARTESIS',
  },
]

/**
 * Saklar layer data tambahan di peta: hillshade DEMNAS dan air tanah
 * ARTESIS. Semua mati secara bawaan; GeoJSON ARTESIS baru dimuat saat
 * layernya dinyalakan. Legenda dan atribusi tampil selama layer aktif.
 */
export function LapisanData({
  aktif,
  onUbah,
}: {
  aktif: LapisanDataAktif
  /** Balik satu layer; pemanggil memakai pembaruan fungsional agar klik beruntun tidak saling menimpa. */
  onUbah: (id: keyof LapisanDataAktif) => void
}) {
  const adaArtesis = aktif.cat || aktif.konservasi
  return (
    <div className="lapisan-data">
      <div className="lapisan-data-pilihan" role="group" aria-label="Layer data tambahan">
        {PILIHAN.map((pilihan) => (
          <button
            key={pilihan.id}
            type="button"
            aria-pressed={aktif[pilihan.id]}
            title={pilihan.keterangan}
            onClick={() => onUbah(pilihan.id)}
          >
            {pilihan.label}
          </button>
        ))}
      </div>
      {(adaArtesis || aktif.hillshade) && (
        <div className="lapisan-data-legenda">
          {aktif.cat && (
            <p>
              <span className="lapisan-data-swatch" style={{ backgroundColor: WARNA_CAT }} aria-hidden="true" />
              Cekungan Air Tanah — klik poligon untuk nama dan luasnya
            </p>
          )}
          {aktif.konservasi && (
            <>
              <p>
                <strong>Zona konservasi air tanah</strong>
              </p>
              <ul>
                {KELAS_ZONA_KONSERVASI.map((kelas) => (
                  <li key={kelas.zona}>
                    <span
                      className="lapisan-data-swatch"
                      style={{ backgroundColor: kelas.warna }}
                      aria-hidden="true"
                    />
                    {kelas.zona}
                  </li>
                ))}
              </ul>
              <p>{CATATAN_KONSERVASI}</p>
            </>
          )}
          {aktif.hillshade && (
            <p>Hillshade dari DEMNAS, Ina-Geoportal, Badan Informasi Geospasial (BIG).</p>
          )}
          {adaArtesis && <p>{ATRIBUSI_ARTESIS}</p>}
        </div>
      )}
    </div>
  )
}
