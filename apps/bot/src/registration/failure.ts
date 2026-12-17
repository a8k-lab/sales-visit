export function identityFailureText(code: string) {
  if (code === "demo_expired")
    return "Sesi Demo Mode telah berakhir atau berubah. Gunakan /demo_status, pilih akun Demo kembali, atau /demo_logout untuk kembali ke akun Telegram.";
  if (code === "demo_unavailable")
    return "Database demo belum tersedia. Tidak dialihkan ke akun Real. Coba lagi atau gunakan /demo_logout.";
  if (code === "demo_active")
    return "Keluar dari Demo Mode dengan /demo_logout sebelum registrasi akun Telegram.";
  if (code === "forbidden")
    return "Akses ditolak sesuai role atau status akun. Periksa /me.";
  return "Layanan akun belum tersedia atau parameter tidak valid. Periksa /me atau /help; permintaan tidak diulang otomatis.";
}
