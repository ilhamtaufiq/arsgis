import { ImagePlus, Lock, LockOpen, MapPin, Trash2, X } from 'lucide-react'
import {
  GAMBAR_LATAR_MAKS_BYTES,
  GAMBAR_LATAR_MAKS_PIKSEL,
  LABEL_JENIS_KOORDINAT,
  type JenisKoordinatImpor,
  type KeadaanGambarLatar,
  type PengaturanGeoreferensi,
} from './georeferensi'
import './georeferensi.css'

/**
 * Panel pratinjau georeferensi impor .inp dan kontrol gambar latar denah.
 * Keduanya panel mengambang non-modal di atas peta editor: peta tetap
 * terlihat dan bisa diklik selama pratinjau, karena posisi jaringan hasil
 * transformasi harus bisa diperiksa terhadap peta dasar sebelum diterapkan.
 */

function Angka({
  label,
  nilai,
  langkah = 'any',
  onUbah,
}: {
  label: string
  nilai: number
  langkah?: number | 'any'
  onUbah: (v: number) => void
}) {
  return (
    <label className="sim-page-field">
      {label}
      <input
        type="number"
        step={langkah}
        value={Number.isFinite(nilai) ? nilai : ''}
        onChange={(e) => onUbah(e.target.value === '' ? Number.NaN : Number(e.target.value))}
      />
    </label>
  )
}

export function PanelPratinjauGeoreferensi({
  namaFile,
  deteksi,
  pengaturan,
  peringatan,
  galatValidasi,
  modeKlikAcuan,
  onPengaturan,
  onModeKlikAcuan,
  onLihatPratinjau,
  onTerapkan,
  onBatal,
}: {
  namaFile: string
  deteksi: JenisKoordinatImpor
  pengaturan: PengaturanGeoreferensi
  peringatan: string[]
  galatValidasi: string | null
  modeKlikAcuan: boolean
  onPengaturan: (p: PengaturanGeoreferensi) => void
  onModeKlikAcuan: (aktif: boolean) => void
  onLihatPratinjau: () => void
  onTerapkan: () => void
  onBatal: () => void
}) {
  const ubah = (sebagian: Partial<PengaturanGeoreferensi>) =>
    onPengaturan({ ...pengaturan, ...sebagian })
  return (
    <section className="georef-panel" aria-label={`Pratinjau posisi impor ${namaFile}`}>
      <div className="sim-page-panel-kepala">
        <h2>Posisi jaringan impor</h2>
        <button type="button" aria-label="Batalkan impor" onClick={onBatal}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <p className="sim-page-muted">
        Berkas {namaFile}. Jenis koordinat terdeteksi: {LABEL_JENIS_KOORDINAT[deteksi]}. Koreksi
        bila deteksi keliru; jaringan pratinjau digambar garis putus-putus di peta dan model belum
        berubah sampai Terapkan ditekan.
      </p>
      <fieldset className="georef-jenis">
        <legend>Jenis koordinat berkas</legend>
        {(Object.keys(LABEL_JENIS_KOORDINAT) as JenisKoordinatImpor[]).map((jenis) => (
          <label key={jenis} className="georef-radio">
            <input
              type="radio"
              name="jenis-koordinat-impor"
              checked={pengaturan.jenis === jenis}
              onChange={() => ubah({ jenis })}
            />
            {LABEL_JENIS_KOORDINAT[jenis]}
            {jenis === deteksi ? ' (terdeteksi)' : ''}
          </label>
        ))}
      </fieldset>

      {pengaturan.jenis === 'geografis' && (
        <p className="sim-page-muted">
          Koordinat bujur/lintang dipakai persis apa adanya, termasuk titik belok pipa.
        </p>
      )}

      {pengaturan.jenis === 'utm' && (
        <>
          <div className="georef-dua-kolom">
            <Angka
              label="Zona UTM"
              nilai={pengaturan.zonaUtm}
              langkah={1}
              onUbah={(v) => ubah({ zonaUtm: v })}
            />
            <label className="sim-page-field">
              Belahan
              <select
                value={pengaturan.belahanUtm}
                onChange={(e) => ubah({ belahanUtm: e.target.value as 'utara' | 'selatan' })}
              >
                <option value="selatan">Selatan (S)</option>
                <option value="utara">Utara (N)</option>
              </select>
            </label>
          </div>
          <p className="sim-page-muted">
            Bawaan zona 48S untuk wilayah Cianjur. Easting/northing dikonversi ke bujur/lintang,
            titik belok pipa ikut dikonversi.
          </p>
        </>
      )}

      {pengaturan.jenis === 'lokal' && (
        <>
          <p className="sim-page-muted">
            Bentuk layout dipertahankan; pusat layout ditempel ke titik acuan dan sumbu Y berkas
            dianggap menghadap utara. Geser titik acuan dengan klik peta, menyeret penanda acuan,
            atau isian koordinat; putaran mengoreksi arah layout.
          </p>
          <button
            type="button"
            className="georef-tombol"
            aria-pressed={modeKlikAcuan}
            onClick={() => onModeKlikAcuan(!modeKlikAcuan)}
          >
            <MapPin size={16} aria-hidden="true" />
            {modeKlikAcuan ? 'Klik peta untuk titik acuan…' : 'Klik peta untuk titik acuan'}
          </button>
          <div className="georef-dua-kolom">
            <Angka
              label="Lintang acuan"
              nilai={pengaturan.acuanLat}
              onUbah={(v) => ubah({ acuanLat: v })}
            />
            <Angka
              label="Bujur acuan"
              nilai={pengaturan.acuanLng}
              onUbah={(v) => ubah({ acuanLng: v })}
            />
          </div>
          <div className="georef-dua-kolom">
            <Angka
              label="Skala (meter per satuan)"
              nilai={pengaturan.skalaMeterPerSatuan}
              onUbah={(v) => ubah({ skalaMeterPerSatuan: v })}
            />
            <Angka
              label="Putaran (derajat, searah jarum jam)"
              nilai={pengaturan.putaranDerajat}
              langkah={1}
              onUbah={(v) => ubah({ putaranDerajat: v })}
            />
          </div>
          <label className="georef-geser">
            Putaran layout
            <input
              type="range"
              min={-180}
              max={180}
              step={1}
              value={Number.isFinite(pengaturan.putaranDerajat) ? pengaturan.putaranDerajat : 0}
              onChange={(e) => ubah({ putaranDerajat: Number(e.target.value) })}
            />
          </label>
        </>
      )}

      {peringatan.map((p) => (
        <p key={p} className="sim-page-peringatan">
          {p}
        </p>
      ))}
      {galatValidasi && (
        <p className="sim-page-galat" role="alert">
          {galatValidasi}
        </p>
      )}
      <div className="impor-aksi">
        <button type="button" className="impor-btn" onClick={onBatal}>
          Batal
        </button>
        <button
          type="button"
          className="impor-btn"
          disabled={galatValidasi !== null}
          onClick={onLihatPratinjau}
        >
          Lihat pratinjau
        </button>
        <button
          type="button"
          className="impor-btn utama"
          disabled={galatValidasi !== null}
          onClick={onTerapkan}
        >
          Terapkan
        </button>
      </div>
    </section>
  )
}

export function PanelGambarLatar({
  gambar,
  onUbah,
  onGanti,
  onHapus,
}: {
  gambar: KeadaanGambarLatar
  onUbah: (sebagian: Partial<KeadaanGambarLatar>) => void
  onGanti: () => void
  onHapus: () => void
}) {
  return (
    <section className="georef-panel georef-panel-gambar" aria-label="Gambar latar denah">
      <div className="sim-page-panel-kepala">
        <h2>Gambar latar</h2>
        <button type="button" aria-label="Hapus gambar latar" onClick={onHapus}>
          <Trash2 size={16} aria-hidden="true" />
        </button>
      </div>
      <p className="sim-page-muted">
        {gambar.namaFile} ({gambar.lebarPiksel} x {gambar.tinggiPiksel} piksel). Hanya sesi
        browser ini: gambar tidak dikirim ke server dan tidak ikut tersimpan saat model disimpan.
        Batas berkas PNG/JPG {GAMBAR_LATAR_MAKS_BYTES / (1024 * 1024)} MB, dimensi maks{' '}
        {GAMBAR_LATAR_MAKS_PIKSEL} x {GAMBAR_LATAR_MAKS_PIKSEL} piksel.
      </p>
      <p className="sim-page-muted">
        {gambar.terkunci
          ? 'Gambar terkunci dan tidak menghalangi klik editor. Buka kunci untuk menggesernya.'
          : 'Seret gambar di peta untuk menggeser posisinya, lalu kunci agar klik editor bebas.'}
      </p>
      <div className="georef-dua-kolom">
        <Angka
          label="Lebar gambar di peta (meter)"
          nilai={Math.round(gambar.lebarM)}
          langkah={10}
          onUbah={(v) => Number.isFinite(v) && v > 0 && onUbah({ lebarM: v })}
        />
        <Angka
          label="Putaran (derajat, searah jarum jam)"
          nilai={gambar.putaranDerajat}
          langkah={1}
          onUbah={(v) => Number.isFinite(v) && onUbah({ putaranDerajat: v })}
        />
      </div>
      <label className="georef-geser">
        Skala gambar
        <input
          type="range"
          min={10}
          max={5000}
          step={10}
          value={Math.min(5000, Math.max(10, gambar.lebarM))}
          onChange={(e) => onUbah({ lebarM: Number(e.target.value) })}
        />
      </label>
      <label className="georef-geser">
        Putaran gambar
        <input
          type="range"
          min={-180}
          max={180}
          step={1}
          value={gambar.putaranDerajat}
          onChange={(e) => onUbah({ putaranDerajat: Number(e.target.value) })}
        />
      </label>
      <label className="georef-geser">
        Kepekatan {Math.round(gambar.transparansi * 100)}%
        <input
          type="range"
          min={5}
          max={100}
          step={5}
          value={Math.round(gambar.transparansi * 100)}
          onChange={(e) => onUbah({ transparansi: Number(e.target.value) / 100 })}
        />
      </label>
      <div className="impor-aksi">
        <button type="button" className="impor-btn" onClick={onGanti}>
          <ImagePlus size={16} aria-hidden="true" /> Ganti gambar
        </button>
        <button
          type="button"
          className="impor-btn"
          aria-pressed={gambar.terkunci}
          onClick={() => onUbah({ terkunci: !gambar.terkunci })}
        >
          {gambar.terkunci ? (
            <>
              <LockOpen size={16} aria-hidden="true" /> Buka kunci
            </>
          ) : (
            <>
              <Lock size={16} aria-hidden="true" /> Kunci gambar
            </>
          )}
        </button>
        <button type="button" className="impor-btn" onClick={onHapus}>
          <Trash2 size={16} aria-hidden="true" /> Hapus
        </button>
      </div>
    </section>
  )
}
