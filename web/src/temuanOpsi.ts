/**
 * Keadaan pengembangan (expand) card temuan di panel Rekomendasi /simulasi.
 *
 * Opsi perbaikan (uji skenario / tombol Terapkan) hanya muncul sesudah card
 * temuannya diklik. Hanya satu card yang mengembang pada satu waktu dan
 * identitasnya adalah kunci temuan (t.kunci), bukan posisi di daftar, supaya
 * pengembangan tidak berpindah ke temuan lain saat daftar berubah urutan.
 */

/** Klik card temuan: card yang sama menutup, card lain memindahkan pengembangan. */
export function alihTemuanTerbuka(terbuka: string | null, kunci: string): string | null {
  return terbuka === kunci ? null : kunci
}

/**
 * Klik card yang membuka pengembangan memulai uji skenario perbaikan secara
 * otomatis bila uji belum pernah jalan untuk hasil simulasi saat ini, supaya
 * opsi Terapkan muncul di card yang sama tanpa langkah klik uji terpisah.
 * Menutup card, uji yang sudah ada hasilnya, dan uji yang sedang berjalan
 * tidak memulai uji baru (klik card lain saat uji berjalan hanya berpindah
 * pengembangan dan menampilkan progres yang sama).
 */
export function perluUjiOtomatis(
  berikut: string | null,
  adaRekomendasi: boolean,
  sedangUji: boolean,
): boolean {
  return berikut !== null && !adaRekomendasi && !sedangUji
}

/**
 * Pengembangan hanya sah bila temuannya masih ada di daftar saat ini.
 * Temuan yang hilang (simulasi ulang, ambang berubah, temuan terselesaikan)
 * menutup pengembangannya bersih, tanpa menyisakan keadaan basi.
 */
export function temuanTerbukaValid(
  terbuka: string | null,
  kunciDaftar: readonly string[],
): string | null {
  return terbuka !== null && kunciDaftar.includes(terbuka) ? terbuka : null
}
