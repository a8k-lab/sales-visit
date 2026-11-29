import type { Account } from "@/features/auth/session";

type Role = Account["role"];
type Destination =
  | "/visits"
  | "/outlets"
  | "/directory"
  | "/users"
  | "/master/sales-force"
  | "/supervisor-assignments";
interface BreadcrumbPageConfig {
  title: string;
  parent?: {
    title: string;
    to: Destination;
    kind?: "sales-force" | "products" | "stock-reports";
  };
}
const all: Role[] = ["admin", "supervisor", "sales_force"];
const monitoring: Role[] = ["admin", "supervisor"];
const visits = { title: "Kunjungan", to: "/visits" } as const;
const outlets = { title: "Outlet", to: "/outlets" } as const;
const stock = {
  title: "Stok",
  to: "/directory",
  kind: "stock-reports",
} as const;

// One source for the header on every dashboard route. Matching never uses an ID
// as display text; exact create routes precede their dynamic detail routes.
const pages: (BreadcrumbPageConfig & { path: RegExp; roles: Role[] })[] = [
  { path: /^\/workspace$/, roles: ["sales_force"], title: "Dashboard" },
  { path: /^\/overview$/, roles: monitoring, title: "Dashboard" },
  {
    path: /^\/schedules$/,
    roles: all,
    title: "Jadwal Kunjungan",
    parent: visits,
  },
  {
    path: /^\/visits\/new$/,
    roles: ["sales_force"],
    title: "Buat Laporan Kunjungan",
    parent: visits,
  },
  { path: /^\/visits$/, roles: all, title: "Daftar Kunjungan", parent: visits },
  {
    path: /^\/visits\/[^/]+$/,
    roles: all,
    title: "Detail Kunjungan",
    parent: visits,
  },
  { path: /^\/outlets$/, roles: all, title: "Daftar Outlet", parent: outlets },
  {
    path: /^\/outlets\/[^/]+$/,
    roles: all,
    title: "Detail Outlet",
    parent: outlets,
  },
  {
    path: /^\/stock-reports\/new$/,
    roles: ["sales_force"],
    title: "Buat Laporan Stok",
    parent: stock,
  },
  {
    path: /^\/stock-reports\/[^/]+$/,
    roles: all,
    title: "Detail Laporan Stok",
    parent: stock,
  },
  {
    path: /^\/users$/,
    roles: ["admin"],
    title: "Daftar Pengguna",
    parent: { title: "Manajemen Pengguna", to: "/users" },
  },
  {
    path: /^\/master\/sales-force$/,
    roles: ["admin"],
    title: "Daftar Sales Force",
    parent: { title: "Manajemen Sales Force", to: "/master/sales-force" },
  },
  {
    path: /^\/supervisor-assignments$/,
    roles: ["admin"],
    title: "Penugasan Supervisor",
    parent: { title: "Manajemen Supervisor", to: "/supervisor-assignments" },
  },
];

export function dashboardBreadcrumb(
  pathname: string,
  role: Role | undefined,
  kind = "sales-force"
): BreadcrumbPageConfig | null {
  if (!role) return null;
  const path = pathname.replace(/\/+$/, "");
  if (path === "/directory") {
    if (kind === "stock-reports")
      return { title: "Daftar Laporan Stok", parent: stock };
    if (kind === "products")
      return {
        title: "Daftar Produk",
        parent: { title: "Produk", to: "/directory", kind: "products" },
      };
    return role === "sales_force"
      ? null
      : {
          title: "Daftar Sales Force",
          parent: {
            title: "Sales Force",
            to: "/directory",
            kind: "sales-force",
          },
        };
  }
  // Select the path before checking authorization: /visits/new must never fall
  // through to the dynamic-detail rule for a monitoring role.
  const page = pages.find((entry) => entry.path.test(path));
  return page?.roles.includes(role) ? page : null;
}
