//! Redaksi disclaimer tunggal untuk ekspor Excel server-side.
//! Redaksi yang sama hidup sebagai DISCLAIMER_LAPORAN di
//! web/src/disclaimerLaporan.ts untuk laporan PDF.

/// Redaksi disclaimer laporan Arumanis. Panjangnya 315 karakter,
/// melebihi batas footer cetak Excel (255 karakter termasuk kode
/// format), sehingga pada berkas xlsx redaksi ini ditulis utuh di
/// sheet Catatan, bukan dipaksakan ke oddFooter yang akan terpotong
/// atau memicu perbaikan berkas di Excel.
pub const DISCLAIMER_LAPORAN: &str = "Dokumen ini dihasilkan oleh Arumanis hanya untuk kepentingan kedinasan dan tidak diperkenankan digunakan untuk tujuan lain. Arumanis bukan kanal resmi Pemerintah Kabupaten Cianjur; data yang ditampilkan mengacu pada instansi terkait dan hanya dapat digunakan sesuai kewenangan, izin, serta tujuan instansi tersebut.";
