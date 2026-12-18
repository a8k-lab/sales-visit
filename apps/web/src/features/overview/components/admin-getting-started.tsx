import { Link } from "@tanstack/react-router";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export function AdminGettingStarted() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Siapkan tim Anda</h2>
        </CardTitle>
        <CardDescription>
          Belum ada kunjungan pada periode ini. Jika tim baru mulai, ikuti
          panduan ini.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm [&_a]:underline [&_a]:underline-offset-4">
          <li>
            Tambahkan data tim di{" "}
            <Link to="/master/sales-force" search={{ q: "", after: "" }}>
              Kelola Sales Force
            </Link>
            .
          </li>
          <li>Minta anggota tim mendaftar melalui Telegram Bot.</li>
          <li>
            Setujui akun dan tentukan perannya di{" "}
            <Link
              to="/users"
              search={{ q: "", after: "", pendingAfter: "", status: "" }}
            >
              Pengguna dan akses
            </Link>
            .
          </li>
          <li>
            Atur <Link to="/supervisor-assignments">Penugasan Supervisor</Link>{" "}
            untuk menentukan akses pemantauan.
          </li>
          <li>
            Minta Sales Force membuat laporan kunjungan melalui Dashboard Web
            atau Telegram Bot.
          </li>
        </ol>
      </CardContent>
    </Card>
  );
}
