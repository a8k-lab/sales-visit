import {
  isAdministrator,
  type Account,
  type BotDemoResult,
} from "./identity.ts";
type Role = NonNullable<Account["role"]>;
type Category =
  | "Umum"
  | "Pelaporan Kunjungan"
  | "Jadwal dan Monitoring"
  | "Pencarian"
  | "Riwayat Laporan"
  | "Administrasi"
  | "Demo Mode";
export interface CommandDefinition {
  command: string;
  aliases?: readonly string[];
  description: string;
  simulationDescription?: string;
  usage?: string;
  examples?: readonly string[];
  restrictions?: string;
  category: Category;
  roles?: readonly Role[];
  write?: boolean;
  contextual?: boolean;
  deprecated?: boolean;
  demo?: "only" | "never";
  web?: string;
}
const monitors = ["owner", "admin", "supervisor"] as const;
const admins = ["owner", "admin"] as const;
const operators = [...monitors, "sales_force"] as const;
const reporting = (
  command: string,
  description: string,
  usage = ""
): CommandDefinition => ({
  command,
  description,
  usage,
  category: "Pelaporan Kunjungan",
  roles: ["sales_force"],
});
const stock = (
  command: string,
  description: string,
  usage = "",
  aliases?: string[]
): CommandDefinition => ({
  ...reporting(command, description, usage),
  contextual: true,
  aliases,
  restrictions:
    "Hanya pada bagian stok dalam draf kunjungan yang aktif dan dapat diedit. Maksimal 100 produk unik. Jumlah berupa bilangan bulat mulai dari 0.",
});
export const commandRegistry: readonly CommandDefinition[] = [
  { command: "start", description: "Dashboard sesuai akun", category: "Umum" },
  {
    command: "help",
    description: "Panduan sesuai akses",
    usage: "[command|stok]",
    category: "Umum",
  },
  { command: "me", description: "Profil dan status akun", category: "Umum" },
  {
    command: "register",
    description: "Daftar akun Telegram",
    category: "Umum",
    demo: "never",
  },
  { command: "website", description: "Alamat aplikasi Web", category: "Umum" },
  {
    command: "ringkasan",
    aliases: ["summary"],
    description: "Ringkasan aktivitas",
    category: "Jadwal dan Monitoring",
    roles: operators,
  },
  {
    command: "jadwal",
    description: "Jadwal kunjungan saya",
    usage: "[hariini|besok|kemarin|hari|semua|YYYY-MM-DD]",
    examples: ["/jadwal besok", "/jadwal senin"],
    category: "Jadwal dan Monitoring",
    roles: ["sales_force"],
  },
  {
    command: "jadwalsales",
    description: "Jadwal Sales Force sesuai akses",
    usage: "KODE_SF [hari|YYYY-MM-DD]",
    examples: ["/jadwalsales SF001 senin"],
    category: "Jadwal dan Monitoring",
    roles: monitors,
  },
  {
    command: "tim",
    description: "Tim Sales Force saya",
    category: "Jadwal dan Monitoring",
    roles: ["supervisor"],
  },
  {
    command: "target",
    description: "Target Outlet terjadwal",
    usage: "[date=YYYY-MM-DD]",
    category: "Jadwal dan Monitoring",
    roles: operators,
  },
  {
    command: "belumvisit",
    description: "Target yang belum dikunjungi",
    usage: "[date=YYYY-MM-DD]",
    category: "Jadwal dan Monitoring",
    roles: operators,
  },
  {
    command: "outlet",
    description: "Cari atau lihat Outlet sesuai akses",
    usage: "ID_BISNIS|NAMA|q=NAMA [page=2]",
    examples: ["/outlet ASDA", "/outlet 4300014332"],
    category: "Pencarian",
    roles: operators,
  },
  {
    command: "produk",
    description: "Cari produk aktif",
    usage: "NAMA|q=NAMA [page=2]",
    examples: ["/produk Internet"],
    category: "Pencarian",
    roles: operators,
  },
  {
    command: "salesforce",
    aliases: ["detailsalesforce"],
    description: "Cari Sales Force sesuai akses",
    usage: "KODE|NAMA",
    examples: ["/salesforce SF001"],
    category: "Pencarian",
    roles: monitors,
  },
  {
    command: "supervisor",
    description: "Cari Supervisor",
    usage: "[ID]",
    category: "Pencarian",
    roles: admins,
  },
  {
    command: "riwayat",
    aliases: ["riwayatvisit"],
    description: "Riwayat kunjungan",
    usage: "[hariini|mingguini|bulanini|filter=NILAI]",
    examples: [
      "/riwayat bulanini",
      "/riwayat dateFrom=2026-12-01 dateTo=2026-12-31",
    ],
    category: "Riwayat Laporan",
    roles: operators,
  },
  {
    command: "detailkunjungan",
    aliases: ["detailvisit"],
    description: "Detail kunjungan",
    usage: "ID_KUNJUNGAN",
    category: "Riwayat Laporan",
    roles: operators,
  },
  {
    command: "riwayatstok",
    aliases: ["stockreport"],
    description: "Riwayat stok, termasuk laporan lama",
    usage: "[hariini|bulanini|filter=NILAI]",
    category: "Riwayat Laporan",
    roles: operators,
  },
  {
    command: "detailstok",
    description: "Detail laporan stok",
    usage: "ID_LAPORAN",
    category: "Riwayat Laporan",
    roles: operators,
  },
  {
    ...reporting("kunjungan", "Buat atau lanjutkan kunjungan", "[ID_OUTLET]"),
    aliases: ["buatlaporankunjungan", "salesvisit"],
    simulationDescription: "Simulasi kunjungan tanpa menyimpan laporan",
    examples: ["/kunjungan", "/kunjungan 4300014332"],
    restrictions:
      "Outlet harus ditugaskan kepada Sales Force. Stok opsional disimpan bersama kunjungan, bukan sebagai laporan terpisah.",
  },
  reporting("draft", "Lihat dan lanjutkan draf"),
  reporting("kembali", "Kembali ke pertanyaan sebelumnya"),
  {
    ...reporting("edit", "Edit isian draf", "[BAGIAN] [NILAI]"),
    examples: [
      "/edit perdana",
      "/edit periode 3",
      "/edit belanja 750000",
      "/edit stok",
    ],
    restrictions:
      "Draf harus dapat diedit. Mengganti Outlet memerlukan konfirmasi sebelum menghapus isian terkait.",
  },
  reporting("review", "Periksa isian sebelum dikirim"),
  {
    ...reporting("konfirmasi", "Simpan atau periksa hasil pengiriman"),
    simulationDescription: "Konfirmasi hasil simulasi",
  },
  {
    ...reporting(
      "batal",
      "Batalkan draf setelah konfirmasi",
      "[KONFIRMASI TOKEN]"
    ),
    restrictions:
      "Gunakan token dari permintaan pembatalan terbaru. Laporan yang sudah tersimpan tidak dihapus.",
  },
  stock(
    "cariproduk",
    "Cari produk untuk stok kunjungan",
    "NAMA [after=KURSOR draf=TOKEN]"
  ),
  stock("tambahstok", "Tambahkan produk dan jumlah", "ID_PRODUK JUMLAH"),
  stock("editstok", "Ubah jumlah produk terpilih", "ID_PRODUK JUMLAH"),
  stock("hapusstok", "Hapus produk dari draf", "ID_PRODUK"),
  stock("lihatstok", "Lihat stok dalam draf"),
  stock("selesai", "Selesaikan bagian stok", "", ["produklanjut"]),
  stock("lewati", "Lewati stok setelah konfirmasi", "[KONFIRMASI TOKEN]"),
  {
    command: "lanjut",
    description: "Lanjutkan halaman hasil pencarian",
    usage: "TOKEN",
    category: "Pencarian",
    roles: operators,
    contextual: true,
  },
  {
    command: "laporanstok",
    description: "Alur stok terpisah telah dihentikan",
    category: "Pelaporan Kunjungan",
    deprecated: true,
  },
  {
    command: "pending",
    description: "Pendaftaran menunggu persetujuan",
    category: "Administrasi",
    roles: admins,
  },
  {
    command: "approve",
    description: "Setujui akun setelah verifikasi",
    usage: "ID ROLE [KODE_SF]",
    category: "Administrasi",
    roles: admins,
    write: true,
    restrictions:
      "Pilih peran secara eksplisit. Sales Force memerlukan kode yang terverifikasi. Kewenangan Owner dan Admin tetap berbeda.",
  },
  {
    command: "reject",
    description: "Tolak pendaftaran",
    usage: "ID",
    category: "Administrasi",
    roles: admins,
    write: true,
  },
  {
    command: "user",
    description: "Detail pengguna",
    usage: "ID",
    category: "Administrasi",
    roles: admins,
  },
  ...["demo", "demo_login", "demo_status", "demo_logout"].map((command) => ({
    command,
    description: (
      {
        demo: "Daftar akun demo",
        demo_login: "Masuk atau ganti akun demo",
        demo_status: "Status sesi demo",
        demo_logout: "Keluar dari demo",
      } as Record<string, string>
    )[command]!,
    usage: command === "demo_login" ? "ID_AKUN" : "",
    category: "Demo Mode" as const,
    demo: "only" as const,
  })),
  ...Object.entries({
    tambahoutlet: "/outlets",
    editoutlet: "/outlets",
    hapusoutlet: "/outlets",
    tambahjadwal: "/schedules",
    tambahsalesforce: "/master/sales-force",
    editsalesforce: "/master/sales-force",
    hapussalesforce: "/master/sales-force",
    assignsupervisor: "/supervisor-assignments",
    unassignsupervisor: "/supervisor-assignments",
    penugasan: "/supervisor-assignments",
    setrole: "/users",
    disable: "/users",
    enable: "/users",
    templatepengguna: "/users",
    importpengguna: "/users",
    tambahakundemo: "/users",
  }).map(([command, web]) => ({
    command,
    description: "Kelola melalui aplikasi Web",
    category: "Administrasi" as const,
    roles: admins,
    web,
    deprecated: true,
  })),
];
export function validateRegistry(definitions = commandRegistry) {
  const seen = new Set<string>();
  for (const d of definitions) {
    if (
      !/^[a-z0-9_]{1,32}$/.test(d.command) ||
      !d.description.length ||
      d.description.length > 256
    )
      throw Error("Invalid command metadata");
    for (const name of [d.command, ...(d.aliases ?? [])]) {
      if (!/^[a-z0-9_]{1,32}$/.test(name) || seen.has(name))
        throw Error("Duplicate/invalid command: " + name);
      seen.add(name);
    }
  }
}
validateRegistry();
export const definition = (name: string) =>
  commandRegistry.find((d) => d.command === name || d.aliases?.includes(name));
export function effective(account: Account | null, demo: BotDemoResult) {
  const available = demo.ok || demo.code !== "disabled";
  const selected = available && (!demo.ok || demo.data !== null);
  const role = selected
    ? demo.ok
      ? demo.data?.account.role
      : null
    : account?.status === "active" && account.realm !== "demo"
      ? account.role
      : null;
  return {
    role:
      role === "sales_force" &&
      !(selected && demo.ok
        ? demo.data?.account.salesForceId
        : account?.salesForceId)
        ? null
        : role,
    selected,
    available,
    readOnly: selected && !(demo.ok && demo.data?.writable),
  };
}
export function visibleCommands(
  account: Account | null,
  demo: BotDemoResult,
  contextual = false
) {
  const e = effective(account, demo);
  return commandRegistry.filter(
    (d) =>
      !d.web &&
      !d.deprecated &&
      (contextual || !d.contextual) &&
      (!d.roles || (!!e.role && d.roles.includes(e.role))) &&
      (!d.write || !e.readOnly) &&
      (d.demo !== "only" || e.available) &&
      (d.demo !== "never" || !e.selected) &&
      !(d.command === "register" && account)
  );
}
export function administrative(role: Account["role"]) {
  return isAdministrator(role);
}
