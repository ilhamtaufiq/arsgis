import { useState } from 'react'
import { ATRIBUSI_ARTESIS, CATATAN_KONSERVASI, KELAS_ZONA_KONSERVASI, WARNA_CAT } from './artesis'
import './lapisan-data.css'

export type LapisanDataAktif = {
  hillshade: boolean
  cat: boolean
  konservasi: boolean
  perumdam: boolean
}

export const LAPISAN_DATA_AWAL: LapisanDataAktif = {
  hillshade: false,
  cat: false,
  konservasi: false,
  perumdam: false,
}

const PILIHAN: { id: keyof LapisanDataAktif; label: string; keterangan: string }[] = [
  {
    id: 'hillshade',
    label: 'Hillshade DEMNAS',
    keterangan: 'Bayangan relief DEMNAS BIG untuk membaca punggungan dan arah aliran',
  },
  {
    id: 'cat',
    label: 'Cekungan air tanah',
    keterangan: 'Batas Cekungan Air Tanah ARTESIS, termasuk CAT Cianjur dan Cibuni',
  },
  {
    id: 'perumdam',
    label: 'Cakupan Perumdam',
    keterangan:
      'Wilayah layanan Perumdam hasil impor admin; kosong sampai data cakupan sebenarnya diimpor',
  },
  {
    id: 'konservasi',
    label: 'Zona konservasi',
    keterangan: 'Kelas zona konservasi air tanah ARTESIS',
  },
]

/**
 * Panel layer data tambahan di peta: hillshade DEMNAS dan air tanah
 * ARTESIS dalam satu panel yang bisa diciutkan. Panel tertutup secara
 * bawaan di semua ukuran layar agar tidak menghalangi peta; pengguna
 * membukanya sendiri lewat kepala panel, dan lencana jumlah layer aktif
 * tetap tampil selama panel tertutup. Semua layer mati secara bawaan;
 * GeoJSON ARTESIS baru dimuat saat layernya dinyalakan. Legenda dan
 * atribusi tampil di panel yang sama selama layer aktif.
 */
export function LapisanData({
  aktif,
  onUbah,
}: {
  aktif: LapisanDataAktif
  /** Balik satu layer; pemanggil memakai pembaruan fungsional agar klik beruntun tidak saling menimpa. */
  onUbah: (id: keyof LapisanDataAktif) => void
}) {
  const [terbuka, setTerbuka] = useState(false)
  const adaArtesis = aktif.cat || aktif.konservasi
  const jumlahAktif = PILIHAN.filter((pilihan) => aktif[pilihan.id]).length
  return (
    <section
      className={terbuka ? 'lapisan-data terbuka' : 'lapisan-data'}
      aria-label="Layer data tambahan"
    >
      <button
        type="button"
        className="lapisan-data-kepala"
        aria-expanded={terbuka}
        aria-controls="lapisan-data-isi"
        onClick={() => setTerbuka((sebelum) => !sebelum)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="m12 3 9 5-9 5-9-5 9-5Z" />
          <path d="m3 13 9 5 9-5" />
        </svg>
        <span>Layer data</span>
        {jumlahAktif > 0 && <span className="lapisan-data-jumlah">{jumlahAktif} aktif</span>}
        <svg
          className="lapisan-data-chevron"
          viewBox="0 0 24 24"
          aria-hidden="true"
          focusable="false"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {terbuka && (
        <div id="lapisan-data-isi" className="lapisan-data-isi">
          <div className="lapisan-data-pilihan" role="group" aria-label="Pilihan layer data">
            {PILIHAN.map((pilihan) => (
              <button
                key={pilihan.id}
                type="button"
                aria-pressed={aktif[pilihan.id]}
                onClick={() => onUbah(pilihan.id)}
              >
                <span className="lapisan-data-saklar" aria-hidden="true">
                  <span />
                </span>
                <span className="lapisan-data-teks">
                  <strong>{pilihan.label}</strong>
                  <small>{pilihan.keterangan}</small>
                </span>
              </button>
            ))}
          </div>
          {(adaArtesis || aktif.hillshade || aktif.perumdam) && (
            <div className="lapisan-data-legenda">
              {aktif.cat && (
                <p>
                  <span
                    className="lapisan-data-swatch"
                    style={{ backgroundColor: WARNA_CAT }}
                    aria-hidden="true"
                  />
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
              {aktif.perumdam && (
                <p>
                  <span
                    className="lapisan-data-swatch"
                    style={{ backgroundColor: '#6d28d9' }}
                    aria-hidden="true"
                  />
                  Cakupan layanan Perumdam — klik poligon untuk nama wilayah, sumber, dan
                  tanggal data. Kosong berarti belum ada impor admin.
                </p>
              )}
              {adaArtesis && <p>{ATRIBUSI_ARTESIS}</p>}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
