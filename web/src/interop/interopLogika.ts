// Logika tampilan interoperabilitas: tautan layanan publik dan
// validasi isian metadata sisi klien. Aturan data (layer publik,
// agregat terverifikasi, kolom ekspor) ditegakkan backend; berkas ini
// tidak menghitung ulang apa pun.

import type { IsianMetadata, MetadataLayer } from './interopApi'

export type TautanLayanan = {
  judul: string
  href: string
  keterangan: string
}

/** Tautan API publik dan layanan geospasial standar tahap 5. */
export const TAUTAN_LAYANAN_PUBLIK: TautanLayanan[] = [
  {
    judul: 'API publik agregat',
    href: '/api/v1/publik/agregat',
    keterangan:
      'Agregat per kabupaten, kecamatan, desa, dan sistem hanya dari data terverifikasi, tanpa titik SR dan data pelanggan perorangan.',
  },
  {
    judul: 'Metadata layer publik',
    href: '/api/v1/publik/metadata',
    keterangan: 'Sumber, tanggal pemutakhiran, penanggung jawab, lisensi, dan atribusi per layer publik.',
  },
  {
    judul: 'OGC API Features',
    href: '/api/v1/ogc',
    keterangan:
      'Landing page layanan fitur: koleksi aset non-SR, pipa, hidran umum, dan batas desa terverifikasi sebagai GeoJSON (bbox, limit, offset).',
  },
  {
    judul: 'Koleksi layer OGC',
    href: '/api/v1/ogc/collections',
    keterangan: 'Daftar koleksi layer publik beserta metadata dan tautan items GeoJSON-nya.',
  },
  {
    judul: 'WFS GetCapabilities',
    href: '/api/v1/wfs?service=WFS&request=GetCapabilities',
    keterangan:
      'Dokumen kemampuan WFS 2.0.0. GetFeature keluaran GeoJSON untuk layer yang sama; WMS GetMap tidak disediakan.',
  },
  {
    judul: 'WFS GetFeature contoh (pipa)',
    href: '/api/v1/wfs?service=WFS&request=GetFeature&typeName=arsgis:pipa&outputFormat=application/json&count=100',
    keterangan: 'Contoh pengambilan fitur pipa terverifikasi sebagai GeoJSON lewat WFS.',
  },
]

export const LABEL_PUBLIK: Record<string, string> = {
  publik: 'Publik (tanpa login)',
  internal: 'Internal (login)',
}

export function labelPublik(metadata: MetadataLayer): string {
  return metadata.publik ? LABEL_PUBLIK.publik : LABEL_PUBLIK.internal
}

const BIDANG_WAJIB: { kunci: keyof IsianMetadata; label: string }[] = [
  { kunci: 'judul', label: 'Judul' },
  { kunci: 'sumber', label: 'Sumber' },
  { kunci: 'penanggung_jawab', label: 'Penanggung jawab' },
  { kunci: 'lisensi', label: 'Lisensi' },
  { kunci: 'atribusi', label: 'Atribusi' },
]

/** Pesan galat isian metadata, atau null bila lengkap. Sama dengan backend. */
export function validasiMetadata(isian: IsianMetadata): string | null {
  for (const bidang of BIDANG_WAJIB) {
    const nilai = isian[bidang.kunci]?.trim() ?? ''
    if (!nilai) return `${bidang.label} wajib diisi.`
  }
  return null
}

/** Isian form dari metadata tersimpan, untuk diubah admin. */
export function isianDariMetadata(metadata: MetadataLayer): IsianMetadata {
  return {
    judul: metadata.judul,
    keterangan: metadata.keterangan,
    sumber: metadata.sumber,
    penanggung_jawab: metadata.penanggung_jawab,
    lisensi: metadata.lisensi,
    atribusi: metadata.atribusi,
  }
}
