import {
  ChartBarIcon,
  ClipboardTextIcon,
  StorefrontIcon,
  PackageIcon,
  UsersIcon,
  UserGearIcon,
  TreeStructureIcon,
  NotebookIcon,
} from "@phosphor-icons/react";

import type { Account } from "@/features/auth/session";

export const navigation = [
  {
    title: "Dashboard",
    to: "/workspace",
    icon: ChartBarIcon,
    group: "Ruang kerja",
  },
  {
    title: "Jadwal kunjungan",
    to: "/schedules",
    icon: ClipboardTextIcon,
    group: "Pemantauan",
  },
  {
    title: "Buat laporan kunjungan",
    to: "/visits/new",
    icon: ClipboardTextIcon,
    group: "Ruang kerja",
  },
  {
    title: "Buat laporan stok",
    to: "/stock-reports/new",
    icon: NotebookIcon,
    group: "Ruang kerja",
  },
  {
    title: "Dashboard",
    to: "/overview",
    icon: ChartBarIcon,
    group: "Pemantauan",
  },
  {
    title: "Daftar kunjungan",
    to: "/visits",
    icon: ClipboardTextIcon,
    group: "Pemantauan",
  },
  {
    title: "Daftar laporan stok",
    to: "/directory",
    kind: "stock-reports",
    icon: NotebookIcon,
    group: "Pemantauan",
  },
  {
    title: "Daftar Outlet",
    to: "/outlets",
    icon: StorefrontIcon,
    group: "Data referensi",
  },
  {
    title: "Daftar Sales Force",
    to: "/directory",
    kind: "sales-force",
    icon: UsersIcon,
    group: "Data referensi",
  },
  {
    title: "Daftar produk",
    to: "/directory",
    kind: "products",
    icon: PackageIcon,
    group: "Data referensi",
  },
  {
    title: "Kelola Sales Force",
    to: "/master/sales-force",
    icon: UsersIcon,
    group: "Administrasi",
  },
  {
    title: "Pengguna dan akses",
    to: "/users",
    icon: UserGearIcon,
    group: "Administrasi",
  },
  {
    title: "Penugasan Supervisor",
    to: "/supervisor-assignments",
    icon: TreeStructureIcon,
    group: "Administrasi",
  },
] as const;
export function navigationActive(
  item: (typeof navigation)[number],
  pathname: string,
  kind: string
) {
  if ("kind" in item)
    return (
      (pathname === "/directory" && kind === item.kind) ||
      (item.kind === "stock-reports" &&
        /^\/stock-reports\/(?!new(?:\/|$))[^/]+\/?$/.test(pathname))
    );
  return (
    pathname === item.to ||
    (pathname.startsWith(`${item.to}/`) &&
      !(item.to === "/visits" && pathname === "/visits/new"))
  );
}

export function navigationFor(role: Account["role"] | undefined) {
  if (!role) return [];
  return navigation.filter((item) =>
    role === "sales_force"
      ? [
          "/workspace",
          "/schedules",
          "/visits/new",
          "/stock-reports/new",
          "/visits",
          "/outlets",
        ].includes(item.to) ||
        ("kind" in item && item.kind !== "sales-force")
      : !["/workspace", "/visits/new", "/stock-reports/new"].includes(
          item.to
        ) &&
        (item.group !== "Administrasi" || role === "admin")
  );
}
