import { describe, expect, it } from 'vitest'
import { canManageProfil, canReadProfil, type User } from '../api'
import type { AlokasiOp, Sdm } from './profilApi'
import {
  angkaAtauNull,
  berkasDokumenDiterima,
  daftarKecamatan,
  desaPerKecamatan,
  galatBerkasDokumen,
  galatDokumenKhusus,
  kecamatanDariDesa,
  membentukSiklusSdm,
  rupiahAtauBelumDiisi,
  selisihOp,
  totalAlokasiPerTahun,
  urutPohonSdm,
} from './profilLogika'

const pengguna = (role: User['role']): User => ({ username: 'uji', role })

describe('izin tab Profil', () => {
  it('kpspam dan admin mengelola, editor baca-saja', () => {
    for (const role of ['kpspam', 'admin'] as const) {
      expect(canReadProfil(pengguna(role))).toBe(true)
      expect(canManageProfil(pengguna(role))).toBe(true)
    }
    expect(canReadProfil(pengguna('editor'))).toBe(true)
    expect(canManageProfil(pengguna('editor'))).toBe(false)
  })

  it('bendahara, viewer, dan kepala desa tanpa akses profil', () => {
    for (const role of ['bendahara', 'viewer', 'kepala_desa'] as const) {
      expect(canReadProfil(pengguna(role))).toBe(false)
      expect(canManageProfil(pengguna(role))).toBe(false)
    }
    expect(canReadProfil(null)).toBe(false)
  })
})

describe('rupiahAtauBelumDiisi', () => {
  it('null dan 0 tampil Belum diisi, bukan Rp0', () => {
    expect(rupiahAtauBelumDiisi(null)).toBe('Belum diisi')
    expect(rupiahAtauBelumDiisi(0)).toBe('Belum diisi')
    expect(rupiahAtauBelumDiisi(undefined)).toBe('Belum diisi')
    expect(rupiahAtauBelumDiisi(1500)).toContain('1.500')
  })
})

describe('galatDokumenKhusus', () => {
  const lengkap = {
    ada: true,
    legalitas: 'SK Contoh',
    periodeAwal: '2024',
    periodeAkhir: '2028',
    tanggalDokumen: '2024-02-01',
    punyaBerkas: false,
    berkasDipilih: true,
  }

  it('Renbis ada mewajibkan legalitas, periode, tanggal, dan berkas', () => {
    expect(galatDokumenKhusus('renbis', lengkap)).toBeNull()
    expect(galatDokumenKhusus('renbis', { ...lengkap, legalitas: ' ' })).toContain('Legalitas')
    expect(galatDokumenKhusus('renbis', { ...lengkap, periodeAkhir: '' })).toContain('periode')
    expect(galatDokumenKhusus('renbis', { ...lengkap, tanggalDokumen: '' })).toContain('Tanggal')
    expect(
      galatDokumenKhusus('renbis', { ...lengkap, berkasDipilih: false, punyaBerkas: false }),
    ).toContain('Berkas')
    // Berkas yang sudah terunggah memenuhi syarat tanpa memilih berkas baru.
    expect(
      galatDokumenKhusus('renbis', { ...lengkap, berkasDipilih: false, punyaBerkas: true }),
    ).toBeNull()
  })

  it('periode awal sesudah akhir ditolak', () => {
    expect(galatDokumenKhusus('renbis', { ...lengkap, periodeAwal: '2029' })).toContain('tidak valid')
  })

  it('tidak ada tidak mewajibkan isian apa pun', () => {
    expect(
      galatDokumenKhusus('peraturan_klasifikasi', {
        ada: false,
        legalitas: '',
        periodeAwal: '',
        periodeAkhir: '',
        tanggalDokumen: '',
        punyaBerkas: false,
        berkasDipilih: false,
      }),
    ).toBeNull()
  })
})

describe('berkas dokumen', () => {
  it('hanya PDF, JPG, PNG maksimal 10 MiB', () => {
    expect(berkasDokumenDiterima('renbis.PDF')).toBe(true)
    expect(berkasDokumenDiterima('pindai.jpeg')).toBe(true)
    expect(berkasDokumenDiterima('program.exe')).toBe(false)
    expect(galatBerkasDokumen('dokumen.pdf', 1024)).toBeNull()
    expect(galatBerkasDokumen('dokumen.docx', 1024)).toContain('PDF')
    expect(galatBerkasDokumen('dokumen.pdf', 11 * 1024 * 1024)).toContain('10 MiB')
  })
})

const alokasi = (tahun: number, pagu: number): AlokasiOp => ({
  id: tahun * 1000 + pagu,
  network_id: 1,
  tahun_anggaran: tahun,
  sumber_dana: 'apbdes',
  pagu_rp: pagu,
  catatan: null,
  diperbarui_oleh: 'uji',
  diperbarui_pada: '2026-01-01 00:00',
})

describe('alokasi biaya OP', () => {
  it('total per tahun, terbaru dulu', () => {
    expect(totalAlokasiPerTahun([alokasi(2025, 1_000_000), alokasi(2026, 5_000_000), alokasi(2026, 3_000_000)])).toEqual([
      { tahun: 2026, total_rp: 8_000_000 },
      { tahun: 2025, total_rp: 1_000_000 },
    ])
  })

  it('selisih kebutuhan, pagu, dan realisasi kas', () => {
    expect(selisihOp(12_000_000, 8_000_000, 6_500_000)).toEqual({
      kebutuhanPagu: 4_000_000,
      paguRealisasi: 1_500_000,
    })
    expect(selisihOp(null, 8_000_000, 6_500_000).kebutuhanPagu).toBeNull()
  })
})

const jabatan = (id: number, atasan: number | null, urutan: number, nama: string, tingkat: number): Sdm => ({
  id,
  network_id: 1,
  jabatan: nama,
  nama_lengkap: null,
  atasan_id: atasan,
  urutan,
  tingkat,
  diperbarui_oleh: 'uji',
  diperbarui_pada: '2026-01-01 00:00',
})

describe('pohon SDM', () => {
  const daftar = [
    jabatan(3, 2, 1, 'Teknisi', 2),
    jabatan(1, null, 1, 'Ketua', 0),
    jabatan(2, 1, 2, 'Sekretaris', 1),
    jabatan(4, 1, 1, 'Bendahara', 1),
  ]

  it('atasan sebelum bawahan, saudara menurut urutan', () => {
    expect(urutPohonSdm(daftar).map((j) => j.id)).toEqual([1, 4, 2, 3])
  })

  it('siklus atasan terdeteksi termasuk diri sendiri', () => {
    expect(membentukSiklusSdm(daftar, 1, 3)).toBe(true)
    expect(membentukSiklusSdm(daftar, 1, 1)).toBe(true)
    expect(membentukSiklusSdm(daftar, 3, 1)).toBe(false)
    expect(membentukSiklusSdm(daftar, null, 3)).toBe(false)
  })
})

describe('wilayah berjenjang', () => {
  const desa = [
    { id: 2, nama: 'Desa B', kecamatan: 'Kecamatan Dua' },
    { id: 1, nama: 'Desa A', kecamatan: 'Kecamatan Satu' },
    { id: 3, nama: 'Desa C', kecamatan: 'Kecamatan Satu' },
  ]

  it('kecamatan unik, desa per kecamatan, kecamatan turunan desa', () => {
    expect(daftarKecamatan(desa)).toEqual(['Kecamatan Dua', 'Kecamatan Satu'])
    expect(desaPerKecamatan(desa, 'Kecamatan Satu').map((d) => d.id)).toEqual([1, 3])
    expect(kecamatanDariDesa(desa, 2)).toBe('Kecamatan Dua')
    expect(kecamatanDariDesa(desa, null)).toBe('')
  })

  it('angkaAtauNull membaca tahun dan mengosongkan isian kosong', () => {
    expect(angkaAtauNull('2026')).toBe(2026)
    expect(angkaAtauNull('')).toBeNull()
    expect(angkaAtauNull('  ')).toBeNull()
  })
})
