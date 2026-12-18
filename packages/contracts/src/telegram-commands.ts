import {
  isAdministrator,
  type Account,
  type BotDemoResult,
} from "./identity.ts";
type Role = NonNullable<Account["role"]>;
type Category =
  | "Umum"
  | "Operasional"
  | "Pelaporan"
  | "Persetujuan"
  | "Demo Mode"
  | "Administrasi Web";
export interface CommandDefinition {
  command: string;
  aliases?: readonly string[];
  description: string;
  simulationDescription?: string;
  usage?: string;
  category: Category;
  roles?: readonly Role[];
  write?: boolean;
  contextual?: boolean;
  demo?: "only" | "never";
  web?: string;
}
const monitors = ["owner", "admin", "supervisor"] as const,
  admins = ["owner", "admin"] as const;
export const commandRegistry: readonly CommandDefinition[] = [
  { command: "start", description: "Menu utama", category: "Umum" },
  { command: "help", description: "Panduan sesuai akses", category: "Umum" },
  { command: "me", description: "Profil dan status akun", category: "Umum" },
  {
    command: "register",
    description: "Daftar akun Telegram",
    category: "Umum",
    demo: "never",
  },
  {
    command: "ringkasan",
    aliases: ["summary"],
    description: "Ringkasan aktivitas",
    category: "Operasional",
    roles: [...monitors, "sales_force"],
  },
  {
    command: "salesforce",
    aliases: ["detailsalesforce"],
    description: "Cari Sales Force sesuai akses",
    usage: "[kode atau nama]",
    category: "Operasional",
    roles: monitors,
  },
  {
    command: "jadwal",
    description: "Jadwal kunjungan saya",
    usage: "[hari|semua]",
    category: "Operasional",
    roles: ["sales_force"],
  },
  {
    command: "jadwalsales",
    description: "Jadwal Sales Force sesuai akses",
    usage: "[kode] [hari]",
    category: "Operasional",
    roles: monitors,
  },
  {
    command: "tim",
    description: "Tim Sales Force saya",
    category: "Operasional",
    roles: ["supervisor"],
  },
  {
    command: "target",
    description: "Target outlet terjadwal",
    category: "Operasional",
    roles: [...monitors, "sales_force"],
  },
  {
    command: "belumvisit",
    description: "Outlet terjadwal belum dikunjungi",
    category: "Operasional",
    roles: [...monitors, "sales_force"],
  },
  {
    command: "outlet",
    description: "Cari outlet sesuai akses",
    usage: "[ID bisnis atau nama]",
    category: "Operasional",
    roles: [...monitors, "sales_force"],
  },
  {
    command: "produk",
    description: "Cari produk aktif",
    usage: "[nama atau q=NAMA]",
    category: "Operasional",
    roles: [...monitors, "sales_force"],
  },
  {
    command: "riwayat",
    aliases: ["riwayatvisit"],
    description: "Riwayat kunjungan",
    usage: "[hariini|mingguini|bulanini|filter=NILAI]",
    category: "Operasional",
    roles: [...monitors, "sales_force"],
  },
  {
    command: "riwayatstok",
    aliases: ["stockreport"],
    description: "Riwayat laporan stok",
    usage: "[hariini|filter=NILAI]",
    category: "Operasional",
    roles: [...monitors, "sales_force"],
  },
  {
    command: "detailkunjungan",
    aliases: ["detailvisit"],
    description: "Detail kunjungan sesuai akses",
    usage: "ID_KUNJUNGAN",
    category: "Operasional",
    roles: [...monitors, "sales_force"],
  },
  {
    command: "detailstok",
    description: "Detail laporan stok",
    usage: "ID_LAPORAN",
    category: "Operasional",
    roles: [...monitors, "sales_force"],
  },
  {
    command: "kunjungan",
    aliases: ["buatlaporankunjungan", "salesvisit"],
    description: "Buat atau lanjutkan kunjungan",
    simulationDescription: "Simulasi laporan kunjungan outlet",
    usage: "[ID_OUTLET]",
    category: "Pelaporan",
    roles: ["sales_force"],
  },
  {
    command: "laporanstok",
    description: "Laporan stok mandiri tanpa Visit",
    simulationDescription: "Simulasi laporan stok mandiri",
    usage: "[ID_OUTLET]",
    category: "Pelaporan",
    roles: ["sales_force"],
  },
  {
    command: "draft",
    description: "Lihat dan lanjutkan draf",
    category: "Pelaporan",
    roles: ["sales_force"],
  },
  {
    command: "konfirmasi",
    description: "Simpan atau periksa pengiriman",
    simulationDescription: "Konfirmasi hasil simulasi",
    category: "Pelaporan",
    roles: ["sales_force"],
  },
  {
    command: "batal",
    description: "Batalkan draf",
    category: "Pelaporan",
    roles: ["sales_force"],
  },
  {
    command: "kembali",
    description: "Kembali ke pertanyaan sebelumnya",
    category: "Pelaporan",
    roles: ["sales_force"],
  },
  {
    command: "cariproduk",
    description: "Cari produk pada draf stok",
    category: "Pelaporan",
    roles: ["sales_force"],
    contextual: true,
  },
  {
    command: "produklanjut",
    description: "Halaman produk berikutnya",
    category: "Pelaporan",
    roles: ["sales_force"],
    contextual: true,
  },
  {
    command: "pending",
    description: "Registrasi menunggu persetujuan",
    category: "Persetujuan",
    roles: admins,
  },
  {
    command: "approve",
    description: "Setujui akun setelah verifikasi",
    usage: "ID role [KODE_SF]",
    category: "Persetujuan",
    roles: admins,
    write: true,
  },
  {
    command: "reject",
    description: "Tolak registrasi",
    usage: "ID",
    category: "Persetujuan",
    roles: admins,
    write: true,
  },
  {
    command: "user",
    description: "Detail pengguna",
    usage: "ID",
    category: "Persetujuan",
    roles: admins,
  },
  {
    command: "supervisor",
    description: "Cari Supervisor",
    usage: "[ID]",
    category: "Operasional",
    roles: admins,
  },
  {
    command: "website",
    description: "Buka aplikasi Web",
    category: "Umum",
    roles: [...monitors, "sales_force"],
  },
  ...["demo", "demo_login", "demo_status", "demo_logout"].map((command) => ({
    command,
    description: (
      {
        demo: "Pilih akun Demo",
        demo_login: "Masuk atau ganti akun Demo",
        demo_status: "Status sesi Demo",
        demo_logout: "Keluar dari Demo",
      } as Record<string, string>
    )[command]!,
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
    category: "Administrasi Web" as const,
    roles: admins,
    web,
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
  const available = demo.ok || demo.code !== "disabled",
    selected = available && (!demo.ok || demo.data !== null),
    role = selected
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
export function visibleCommands(account: Account | null, demo: BotDemoResult) {
  const e = effective(account, demo);
  return commandRegistry.filter(
    (d) =>
      !d.web &&
      !d.contextual &&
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
