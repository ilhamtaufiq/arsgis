import { useEffect, useState } from 'react'
import { FlaskConical, Play, X } from 'lucide-react'
import type { ModelEditor } from './editorModel'
import { fmtLaporan, type BagianLaporan } from './laporanPdf'
import {
  MASUKAN_PENGALI_DEFAULT,
  PENGALI_JAM_PUNCAK_DEFAULT,
  pengaliPreset,
  type BarisPerbandinganSkenario,
  type MasukanPengali,
  type NodeTerdampak,
  type PresetDemand,
} from './skenarioSimulasi'
import './skenario.css'

/**
 * Panel Skenario pada halaman simulasi (/simulasi): preset pengali
 * demand (rata-rata, jam puncak, proyeksi pertumbuhan) dan uji
 * gangguan (satu pipa ditutup atau satu reservoir dimatikan).
 *
 * Panel ini hanya tampilan dan masukan; logika salinan model,
 * perbandingan, dan node terdampak ada di skenarioSimulasi.ts, dan
 * menjalankan EPANET-nya di SimulasiPage. Skenario selalu berjalan pada
 * salinan model: model asli, hasil dasar, dan rekomendasi tidak
 * berubah. Selama mode skenario aktif peta diwarnai hasil skenario;
 * keluar mode mengembalikan warna hasil dasar.
 */

export type PermintaanSkenario =
  | { jenis: 'demand'; preset: PresetDemand; pengali: number }
  | { jenis: 'gangguan-pipa'; linkId: string }
  | { jenis: 'gangguan-reservoir'; reservoirId: string }

export type TampilanHasilSkenario = {
  judul: string
  keterangan: string
  perbandingan: BarisPerbandinganSkenario[]
  terdampak: NodeTerdampak[]
  /** Ambang tekanan minimum rekomendasi yang dipakai daftar terdampak. */
  ambangTekananMinM: number
}

type Props = {
  model: ModelEditor
  /** Keadaan hasil dasar: belum dijalankan, basi (model berubah), atau segar. */
  keadaanDasar: 'belum' | 'basi' | 'segar'
  hasil: TampilanHasilSkenario | null
  /** Hasil skenario ada tetapi model sudah berubah sejak dijalankan. */
  hasilBasi: boolean
  /** Peta sedang diwarnai hasil skenario. */
  modeAktif: boolean
  berjalan: boolean
  onJalankan: (permintaan: PermintaanSkenario) => void
  onJalankanDasar: () => void
  onKeluarMode: () => void
  onTampilkanMode: () => void
  onFokusNode: (id: string) => void
  /** Menyerahkan data panel ini untuk laporan PDF. */
  onBagianLaporan?: (bagian: BagianLaporan) => void
}

function fmt(n: number | null | undefined, desimal = 2): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '–'
  return n.toFixed(desimal).replace('.', ',')
}

function fmtBertanda(n: number | null, desimal: number): string {
  if (n === null || Number.isNaN(n)) return '–'
  const teks = fmt(Math.abs(n), desimal)
  if (n > 0) return `+${teks}`
  if (n < 0) return `-${teks}`
  return teks
}

function fmtBertandaLaporan(n: number | null, desimal: number): string {
  if (n === null || Number.isNaN(n)) return '–'
  const teks = fmtLaporan(Math.abs(n), desimal)
  if (n > 0) return `+${teks}`
  if (n < 0) return `-${teks}`
  return teks
}

const LABEL_PRESET: Record<PresetDemand, string> = {
  'rata-rata': 'Rata-rata',
  'jam-puncak': 'Jam puncak',
  pertumbuhan: 'Proyeksi pertumbuhan',
}

export function PanelSkenario({
  model,
  keadaanDasar,
  hasil,
  hasilBasi,
  modeAktif,
  berjalan,
  onJalankan,
  onJalankanDasar,
  onKeluarMode,
  onTampilkanMode,
  onFokusNode,
  onBagianLaporan,
}: Props) {
  const [preset, setPreset] = useState<PresetDemand>('jam-puncak')
  const [masukan, setMasukan] = useState<MasukanPengali>(MASUKAN_PENGALI_DEFAULT)
  const [jenisGangguan, setJenisGangguan] = useState<'pipa' | 'reservoir'>('pipa')
  const [pipaDipilih, setPipaDipilih] = useState('')
  const [reservoirDipilih, setReservoirDipilih] = useState('')

  const pengali = pengaliPreset(preset, masukan)
  const demandTotal = model.nodes.reduce((s, n) => s + (n.jenis === 'junction' ? n.demandLps : 0), 0)
  const pipaTerbuka = model.links.filter((l) => l.jenis === 'pipa' && l.status === 'buka')
  const reservoir = model.nodes.filter((n) => n.jenis === 'reservoir')
  const pipaNilai = pipaTerbuka.some((l) => l.id === pipaDipilih) ? pipaDipilih : ''
  const reservoirNilai = reservoir.some((n) => n.id === reservoirDipilih) ? reservoirDipilih : ''
  const adaModel = model.nodes.length > 0 && model.links.length > 0

  const ubahMasukan = (kunci: keyof MasukanPengali) => (v: string) =>
    setMasukan((sebelum) => ({ ...sebelum, [kunci]: v === '' ? null : Number(v) }))

  // Data panel untuk laporan PDF, diserahkan setiap render; penerima
  // hanya menulisnya ke ref, jadi tidak memicu render ulang.
  const teksMasukan = (nilai: number | null, desimal = 2): string =>
    nilai === null || Number.isNaN(nilai) ? 'belum diisi' : fmtLaporan(nilai, desimal)
  const pipaTerpilih = pipaTerbuka.find((l) => l.id === pipaNilai)
  const reservoirTerpilih = reservoir.find((n) => n.id === reservoirNilai)
  const barisLaporan: string[] = [
    `Preset pengali demand terpilih: ${LABEL_PRESET[preset]}.`,
    `Masukan pengali jam puncak: ${teksMasukan(masukan.pengaliPuncak)}.`,
    `Masukan pertumbuhan: ${teksMasukan(masukan.persenPerTahun)} persen per tahun.`,
    `Masukan jumlah tahun proyeksi: ${
      masukan.tahun === null || Number.isNaN(masukan.tahun)
        ? 'belum diisi'
        : `${masukan.tahun} tahun`
    }.`,
    pengali === null
      ? 'Pengali hasil hitungan: tidak sah, masukan preset terpilih belum memenuhi syarat.'
      : `Pengali hasil hitungan: ×${fmtLaporan(pengali, 3)}.`,
    `Demand total model: ${fmtLaporan(demandTotal, 3)} L/detik.`,
    pengali === null
      ? 'Demand total skenario: belum dapat dihitung karena pengali hasil hitungan tidak sah.'
      : `Demand total skenario: ${fmtLaporan(demandTotal * pengali, 3)} L/detik (×${fmtLaporan(pengali, 3)}).`,
    `Jenis uji gangguan terpilih: ${
      jenisGangguan === 'pipa' ? 'satu pipa ditutup' : 'satu reservoir dimatikan'
    }.`,
    pipaTerpilih
      ? `Pipa terpilih untuk uji gangguan: ${pipaTerpilih.id}${
          pipaTerpilih.nama ? ` (${pipaTerpilih.nama})` : ''
        } (${pipaTerpilih.dari} ke ${pipaTerpilih.ke}).`
      : 'Pipa terpilih untuk uji gangguan: belum dipilih.',
    reservoirTerpilih
      ? `Reservoir terpilih untuk uji gangguan: ${reservoirTerpilih.id}${
          reservoirTerpilih.nama ? ` (${reservoirTerpilih.nama})` : ''
        } (head ${fmtLaporan(reservoirTerpilih.headM, 1)} m).`
      : 'Reservoir terpilih untuk uji gangguan: belum dipilih.',
    keadaanDasar === 'belum'
      ? 'Keadaan hasil dasar: belum dijalankan, jadi perbandingan terhadap dasar terbatas dan kolom dasar serta selisih kosong.'
      : keadaanDasar === 'basi'
        ? 'Keadaan hasil dasar: basi karena model berubah, jadi perbandingan terhadap dasar terbatas sampai simulasi dasar dijalankan ulang.'
        : 'Keadaan hasil dasar: segar.',
    modeAktif
      ? 'Mode skenario di peta: aktif, warna node dan link di peta adalah hasil skenario, bukan hasil dasar.'
      : 'Mode skenario di peta: tidak aktif, warna peta tidak menunjukkan hasil skenario.',
  ]
  if (hasil) {
    barisLaporan.push(
      `Hasil skenario: ${hasil.judul}.`,
      `Keterangan hasil: ${hasil.keterangan}`,
      `Ambang tekanan minimum daftar node terdampak: ${fmtLaporan(hasil.ambangTekananMinM, 0)} m.`,
    )
    if (hasil.terdampak.length === 0) {
      barisLaporan.push(
        'Tidak ada node terdampak: tidak ada junction dengan tekanan skenario negatif atau di bawah ambang tekanan minimum.',
      )
    }
  }
  const bagianLaporan: BagianLaporan = {
    id: 'skenario',
    judul: 'Skenario',
    status: hasil
      ? undefined
      : 'Belum dijalankan: skenario belum dijalankan pada sesi ini.',
    peringatan:
      hasil && hasilBasi
        ? 'HASIL SKENARIO BASI - model berubah setelah skenario dijalankan.'
        : undefined,
    baris: barisLaporan,
    tabel: hasil
      ? [
          {
            judul: 'Perbandingan dasar dan skenario',
            kolom: ['Ukuran', 'Dasar', 'Skenario', 'Selisih'],
            baris: hasil.perbandingan.map((b) => [
              b.label,
              b.dasar === null
                ? fmtLaporan(b.dasar, b.desimal)
                : `${fmtLaporan(b.dasar, b.desimal)}${b.satuan ? ` ${b.satuan}` : ''}`,
              b.skenario === null
                ? fmtLaporan(b.skenario, b.desimal)
                : `${fmtLaporan(b.skenario, b.desimal)}${b.satuan ? ` ${b.satuan}` : ''}`,
              b.selisih === null
                ? fmtBertandaLaporan(b.selisih, b.desimal)
                : `${fmtBertandaLaporan(b.selisih, b.desimal)}${b.satuan ? ` ${b.satuan}` : ''}`,
            ]),
          },
          ...(hasil.terdampak.length > 0
            ? [
                {
                  judul: `Node terdampak di bawah ambang (${hasil.terdampak.length})`,
                  kolom: [
                    'Node',
                    'Keadaan',
                    'Tekanan dasar (m)',
                    'Tekanan skenario (m)',
                    'Selisih (m)',
                  ],
                  baris: hasil.terdampak.map((n) => [
                    n.nama ? `${n.id} (${n.nama})` : n.id,
                    `${
                      n.keadaan === 'negatif' ? 'Negatif' : 'Di bawah ambang'
                    }${
                      n.baruTerdampak === true
                        ? ', baru terdampak'
                        : n.baruTerdampak === false
                          ? ', sudah di bawah ambang pada dasar'
                          : ', tidak dapat dibandingkan dengan hasil dasar'
                    }`,
                    fmtLaporan(n.tekananDasarM, 1),
                    fmtLaporan(n.tekananSkenarioM, 1),
                    fmtBertandaLaporan(n.selisihM, 1),
                  ]),
                },
              ]
            : []),
        ]
      : [],
  }
  useEffect(() => {
    onBagianLaporan?.(bagianLaporan)
  })

  return (
    <section id="panel-bagian-skenario" aria-label="Skenario simulasi">
      <h2>
        <FlaskConical size={17} aria-hidden="true" /> Skenario
      </h2>
      <p className="sim-page-muted">
        Skenario dijalankan di EPANET pada salinan model. Model asli, hasil dasar, dan rekomendasi
        tidak berubah; selama mode skenario aktif, warna peta menunjukkan hasil skenario.
      </p>

      {keadaanDasar !== 'segar' && (
        <div className="skenario-dasar-kosong">
          <p className="sim-page-peringatan">
            {keadaanDasar === 'belum'
              ? 'Belum ada hasil dasar. Skenario tetap bisa dijalankan, tetapi perbandingan terhadap dasar terbatas: kolom dasar dan selisih kosong, dan node terdampak tidak bisa ditandai baru atau lama.'
              : 'Hasil dasar sudah basi karena model berubah. Perbandingan terhadap dasar terbatas sampai simulasi dasar dijalankan ulang.'}
          </p>
          <button type="button" disabled={berjalan || !adaModel} onClick={onJalankanDasar}>
            <Play size={15} aria-hidden="true" /> Jalankan hasil dasar dulu
          </button>
        </div>
      )}

      <h3>Pengali demand</h3>
      <div className="skenario-preset" role="radiogroup" aria-label="Preset pengali demand">
        {(Object.keys(LABEL_PRESET) as PresetDemand[]).map((p) => (
          <label key={p} className="sim-page-centang skenario-preset-pilihan">
            <input
              type="radio"
              name="preset-demand"
              checked={preset === p}
              onChange={() => setPreset(p)}
            />
            {LABEL_PRESET[p]}
            {p === 'rata-rata' ? ' (×1,0)' : ''}
          </label>
        ))}
      </div>

      {preset === 'jam-puncak' && (
        <>
          <label className="sim-page-field">
            Pengali jam puncak terhadap demand rata-rata
            <input
              type="number"
              step={0.1}
              min={0}
              value={masukan.pengaliPuncak === null ? '' : masukan.pengaliPuncak}
              onChange={(e) => ubahMasukan('pengaliPuncak')(e.target.value)}
            />
          </label>
          <p className="sim-page-muted">
            Nilai awal ×{fmt(PENGALI_JAM_PUNCAK_DEFAULT, 1)} adalah asumsi, bukan standar baku.
            Sesuaikan dengan pola pemakaian setempat; demand tiap junction pada salinan dikali angka
            ini.
          </p>
        </>
      )}

      {preset === 'pertumbuhan' && (
        <>
          <div className="skenario-dua-kolom">
            <label className="sim-page-field">
              Pertumbuhan (%/tahun)
              <input
                type="number"
                step={0.5}
                value={masukan.persenPerTahun === null ? '' : masukan.persenPerTahun}
                onChange={(e) => ubahMasukan('persenPerTahun')(e.target.value)}
              />
            </label>
            <label className="sim-page-field">
              Jumlah tahun
              <input
                type="number"
                step={1}
                min={0}
                value={masukan.tahun === null ? '' : masukan.tahun}
                onChange={(e) => ubahMasukan('tahun')(e.target.value)}
              />
            </label>
          </div>
          <p className="sim-page-muted">
            {pengali === null
              ? 'Isi persen per tahun (lebih dari -100) dan jumlah tahun (bilangan bulat, nol atau lebih) untuk melihat pengali turunannya.'
              : `Pengali turunan (1 + ${fmt(masukan.persenPerTahun)}%)^${masukan.tahun} = ×${fmt(pengali, 3)} terhadap demand sekarang.`}
          </p>
        </>
      )}

      {preset === 'rata-rata' && (
        <p className="sim-page-muted">
          Demand salinan sama dengan demand model (×1,0); berguna sebagai pembanding yang dijalankan
          lewat jalur skenario yang sama.
        </p>
      )}

      {pengali === null && preset === 'jam-puncak' && (
        <p className="sim-page-peringatan">Pengali jam puncak harus angka lebih dari nol.</p>
      )}

      <dl className="sim-page-stat">
        <div>
          <dt>Demand total model</dt>
          <dd>{fmt(demandTotal, 3)} L/detik</dd>
        </div>
        <div>
          <dt>Demand total skenario</dt>
          <dd>{pengali === null ? '–' : `${fmt(demandTotal * pengali, 3)} L/detik (×${fmt(pengali, 3)})`}</dd>
        </div>
      </dl>

      <div className="sim-page-aksi">
        <button
          type="button"
          disabled={berjalan || !adaModel || pengali === null}
          onClick={() => pengali !== null && onJalankan({ jenis: 'demand', preset, pengali })}
        >
          <Play size={15} aria-hidden="true" /> {berjalan ? 'Menjalankan…' : 'Jalankan skenario demand'}
        </button>
      </div>

      <h3>Uji gangguan</h3>
      <div className="skenario-preset" role="radiogroup" aria-label="Jenis uji gangguan">
        <label className="sim-page-centang skenario-preset-pilihan">
          <input
            type="radio"
            name="jenis-gangguan"
            checked={jenisGangguan === 'pipa'}
            onChange={() => setJenisGangguan('pipa')}
          />
          Satu pipa ditutup
        </label>
        <label className="sim-page-centang skenario-preset-pilihan">
          <input
            type="radio"
            name="jenis-gangguan"
            checked={jenisGangguan === 'reservoir'}
            onChange={() => setJenisGangguan('reservoir')}
          />
          Satu reservoir dimatikan
        </label>
      </div>

      {jenisGangguan === 'pipa' ? (
        <>
          <label className="sim-page-field">
            Pipa yang ditutup pada salinan
            <select value={pipaNilai} onChange={(e) => setPipaDipilih(e.target.value)}>
              <option value="">Pilih pipa</option>
              {pipaTerbuka.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.id}
                  {l.nama ? ` · ${l.nama}` : ''} ({l.dari} → {l.ke})
                </option>
              ))}
            </select>
          </label>
          {pipaTerbuka.length === 0 && (
            <p className="sim-page-muted">Tidak ada pipa berstatus buka pada model untuk ditutup.</p>
          )}
        </>
      ) : (
        <>
          <label className="sim-page-field">
            Reservoir yang dimatikan pada salinan
            <select value={reservoirNilai} onChange={(e) => setReservoirDipilih(e.target.value)}>
              <option value="">Pilih reservoir</option>
              {reservoir.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.id}
                  {n.nama ? ` · ${n.nama}` : ''} (head {fmt(n.headM, 1)} m)
                </option>
              ))}
            </select>
          </label>
          <p className="sim-page-muted">
            EPANET tidak punya status mati untuk reservoir. Mematikan reservoir di sini berarti
            menutup semua link yang terhubung langsung ke reservoir itu pada salinan: pipa menjadi
            berstatus tutup, sedangkan pompa/katup dikeluarkan dari salinan karena berkas .inp-nya
            tidak punya status tutup. Link yang ditutup dinyatakan pada hasil.
          </p>
          {reservoir.length === 0 && (
            <p className="sim-page-muted">Tidak ada reservoir pada model untuk dimatikan.</p>
          )}
        </>
      )}

      <div className="sim-page-aksi">
        <button
          type="button"
          disabled={
            berjalan ||
            !adaModel ||
            (jenisGangguan === 'pipa' ? pipaNilai === '' : reservoirNilai === '')
          }
          onClick={() =>
            jenisGangguan === 'pipa'
              ? onJalankan({ jenis: 'gangguan-pipa', linkId: pipaNilai })
              : onJalankan({ jenis: 'gangguan-reservoir', reservoirId: reservoirNilai })
          }
        >
          <Play size={15} aria-hidden="true" /> {berjalan ? 'Menjalankan…' : 'Jalankan uji gangguan'}
        </button>
      </div>

      {hasilBasi && (
        <p className="sim-page-peringatan">
          Model berubah setelah skenario terakhir dijalankan; hasil skenario di bawah tidak lagi
          sesuai model sekarang dan warna peta kembali ke hasil dasar. Jalankan skenario lagi untuk
          hasil terbaru.
        </p>
      )}

      {hasil && (
        <div className="skenario-hasil">
          <h3>Hasil skenario: {hasil.judul}</h3>
          <p className="sim-page-muted">{hasil.keterangan}</p>
          {modeAktif ? (
            <div className="skenario-mode">
              <p>
                Mode skenario aktif: warna node dan link di peta adalah hasil skenario ini, bukan
                hasil dasar. Tabel hasil dan rekomendasi tetap memakai hasil dasar.
              </p>
              <button type="button" onClick={onKeluarMode}>
                <X size={15} aria-hidden="true" /> Keluar mode skenario
              </button>
            </div>
          ) : (
            !hasilBasi && (
              <div className="sim-page-aksi">
                <button type="button" onClick={onTampilkanMode}>
                  Tampilkan hasil skenario di peta
                </button>
              </div>
            )
          )}

          <div className="sim-page-tabel-bungkus">
            <table className="sim-page-tabel skenario-tabel">
              <thead>
                <tr>
                  <th>Ukuran</th>
                  <th>Dasar</th>
                  <th>Skenario</th>
                  <th>Selisih</th>
                </tr>
              </thead>
              <tbody>
                {hasil.perbandingan.map((b) => (
                  <tr key={b.label}>
                    <td>{b.label}</td>
                    <td>
                      {fmt(b.dasar, b.desimal)}
                      {b.dasar !== null && b.satuan ? ` ${b.satuan}` : ''}
                    </td>
                    <td>
                      {fmt(b.skenario, b.desimal)}
                      {b.skenario !== null && b.satuan ? ` ${b.satuan}` : ''}
                    </td>
                    <td>
                      {fmtBertanda(b.selisih, b.desimal)}
                      {b.selisih !== null && b.satuan ? ` ${b.satuan}` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="sim-page-muted">
            Jumlah temuan memakai ambang desain panel Rekomendasi yang sama. Selisih adalah skenario
            dikurangi dasar.
          </p>

          <h3>
            Node di bawah ambang ({hasil.terdampak.length})
          </h3>
          <p className="sim-page-muted">
            Junction dengan tekanan skenario negatif atau di bawah ambang tekanan minimum{' '}
            {fmt(hasil.ambangTekananMinM, 0)} m. Klik node untuk memfokuskannya di peta.
          </p>
          {hasil.terdampak.length === 0 ? (
            <p className="sim-page-muted">
              Tidak ada junction di bawah ambang pada skenario ini.
            </p>
          ) : (
            <ul className="skenario-terdampak">
              {hasil.terdampak.map((n) => (
                <li key={n.id}>
                  <button type="button" onClick={() => onFokusNode(n.id)}>
                    <span className="skenario-terdampak-id">
                      {n.id}
                      {n.nama ? ` · ${n.nama}` : ''}
                    </span>
                    <span>
                      {n.keadaan === 'negatif' ? 'Negatif' : 'Di bawah ambang'} · dasar{' '}
                      {fmt(n.tekananDasarM, 1)} m → skenario {fmt(n.tekananSkenarioM, 1)} m
                      {n.selisihM !== null ? ` (${fmtBertanda(n.selisihM, 1)} m)` : ''}
                      {n.baruTerdampak === true
                        ? ' · baru terdampak'
                        : n.baruTerdampak === false
                          ? ' · sudah di bawah ambang pada dasar'
                          : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}
