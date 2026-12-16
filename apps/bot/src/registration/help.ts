import type { Account, BotDemoResult } from "@sales-visit/contracts";

const section = (title: string, lines: string[]) =>
  [title, ...lines].join("\n");

export function helpSections(
  account: Account | null,
  demo: BotDemoResult = { ok: false, code: "disabled" }
): string[] {
  const demoEnabled = demo.ok || demo.code !== "disabled";
  // An ineligible, unexpired demo session must not expose real-account commands.
  const inDemo = demoEnabled && (!demo.ok || demo.data !== null);
  const readOnly = inDemo && !(demo.ok && demo.data?.writable);
  const role = inDemo
    ? demo.ok
      ? demo.data?.account.role
      : null
    : account?.status === "active"
      ? account.role
      : null;
  const sections = [
    section("👤 Umum", [
      "/start — Buka Sales Visit Bot.",
      "/help — Lihat perintah yang tersedia.",
      "/me — Lihat profil dan status akun.",
      ...(!account && !inDemo
        ? ["/register — Daftar dan tunggu persetujuan Admin."]
        : []),
    ]),
  ];
  if (role === "admin" || role === "supervisor")
    sections.push(
      section("📅 Pemantauan", [
        "/jadwalsales kode_sf [hari] — Jadwal Sales Force.",
        "/outlet ID_OUTLET — Detail Outlet.",
      ])
    );
  if (role === "admin") {
    sections.push(
      section("👥 Pengguna", [
        "/pending — Lihat pendaftaran yang menunggu persetujuan.",
        inDemo
          ? "/user ID_SANDBOX — Detail pengguna demo."
          : "/user ID_TELEGRAM — Detail pengguna.",
        "/templatepengguna — Unduh template Excel pengguna.",
        ...(!readOnly
          ? [
              "/approve — Setujui pendaftaran.",
              "/reject — Tolak pendaftaran.",
              "/setrole — Ubah peran pengguna aktif.",
              "/disable — Nonaktifkan pengguna.",
              "/enable — Aktifkan kembali pengguna.",
              "/importpengguna — Impor pengguna aktif.",
            ]
          : []),
      ])
    );
    if (!readOnly)
      sections.push(
        section("🏪 Outlet dan jadwal", [
          "/tambahoutlet — Tambah Outlet.",
          "/editoutlet — Ubah Outlet.",
          "/hapusoutlet — Hapus Outlet yang tidak terhubung dengan data lain.",
          "/tambahjadwal — Tambah rencana kunjungan.",
        ])
      );
  }
  if (role === "admin" || role === "supervisor") {
    sections.push(
      section("👨‍💼 Sales Force", [
        "/detailsalesforce KODE_SF — Detail Sales Force.",
        ...(role === "admin" && !readOnly
          ? [
              "/tambahsalesforce — Tambah Sales Force.",
              "/editsalesforce — Ubah nama Sales Force.",
              "/hapussalesforce — Hapus data Sales Force yang tidak terhubung dengan data lain.",
            ]
          : []),
      ])
    );
  }
  if (role === "admin")
    sections.push(
      section("🤝 Penugasan Supervisor", [
        "/supervisor ID_TELEGRAM — Detail Supervisor.",
        "/penugasan q=NAMA — Cari penugasan (5 per halaman).",
        ...(!readOnly
          ? [
              "/assignsupervisor — Tetapkan atau ganti Supervisor.",
              "/unassignsupervisor — Lepaskan penugasan.",
            ]
          : []),
      ])
    );
  if (role) {
    sections.push(section("📊 Ringkasan", ["/summary — Ringkasan aktivitas."]));
    sections.push(
      section("📦 Produk", ["/produk q=NAMA — Cari produk (10 per halaman)."])
    );
    if (role === "sales_force")
      sections.push(
        section("🏪 Outlet", ["/outlet ID_OUTLET — Detail Outlet."])
      );
    sections.push(
      section("📋 Riwayat kunjungan", [
        "/riwayatvisit outletId=ID — Lihat riwayat kunjungan (10 per halaman).",
        "/detailvisit ID_KUNJUNGAN — Detail kunjungan.",
      ])
    );
    sections.push(
      section("📦 Laporan stok", [
        "/stockreport outletId=ID — Lihat laporan stok Outlet (10 per halaman).",
        "/detailstok ID_LAPORAN — Detail laporan stok.",
      ])
    );
  }
  if (role === "sales_force") {
    const simulation = readOnly && !(demo.ok && demo.data?.writable);
    sections.push(
      section("📅 Pemantauan", [
        "/jadwal — Lihat jadwal kunjungan dan detail Outlet Anda.",
      ])
    );
    sections.push(
      section(simulation ? "🧪 Simulasi kunjungan" : "📋 Kunjungan", [
        simulation
          ? "/buatlaporankunjungan — Coba simulasi laporan kunjungan."
          : "/buatlaporankunjungan — Buat laporan kunjungan.",
        simulation
          ? "/salesvisit — Mulai atau lanjutkan simulasi kunjungan."
          : "/salesvisit — Mulai atau lanjutkan draf laporan kunjungan.",
        simulation
          ? "/konfirmasi — Akhiri simulasi tanpa menyimpan laporan operasional."
          : "/konfirmasi — Simpan laporan kunjungan atau cek hasilnya.",
        simulation
          ? "/batal — Batalkan draf simulasi."
          : "/batal — Batalkan draf laporan kunjungan.",
      ])
    );
  }
  if (demoEnabled)
    sections.push(
      section("🧪 Mode demo", [
        "/demo — Daftar akun demo.",
        "/demo_login account_id — Pilih atau ganti akun demo.",
        "/demo_status — Lihat akun demo dan sisa sesi.",
        "/demo_logout — Keluar dari demo dan kembali ke akun Telegram.",
        ...(role === "admin" && inDemo && !readOnly
          ? [
              "/tambahakundemo — Buat akun demo untuk Dashboard Web dan Telegram Bot.",
            ]
          : []),
      ])
    );
  return sections;
}
