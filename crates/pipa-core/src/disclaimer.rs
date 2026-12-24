//! Redaksi disclaimer tunggal untuk ekspor Excel server-side.
//! Redaksi yang sama hidup sebagai DISCLAIMER_LAPORAN di
//! web/src/disclaimerLaporan.ts untuk laporan PDF.

/// Redaksi disclaimer laporan Arumanis. Pada berkas xlsx redaksi ini
/// ditulis utuh sebagai footer cetak (oddFooter) di semua sheet dan
/// sebagai catatan di sheet Catatan. Panjangnya 315 karakter,
/// melebihi batas footer cetak Microsoft Excel (255 karakter
/// termasuk kode format), sehingga Excel mungkin memotong tampilan
/// footer saat mencetak; LibreOffice menampilkan redaksi utuh dan
/// catatan di sheet adalah jaminan terbaca.
pub const DISCLAIMER_LAPORAN: &str = "Dokumen ini dihasilkan oleh Arumanis hanya untuk kepentingan kedinasan dan tidak diperkenankan digunakan untuk tujuan lain. Arumanis bukan kanal resmi Pemerintah Kabupaten Cianjur; data yang ditampilkan mengacu pada instansi terkait dan hanya dapat digunakan sesuai kewenangan, izin, serta tujuan instansi tersebut.";
