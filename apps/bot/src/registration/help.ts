import type { Account, BotDemoResult } from "@sales-visit/contracts";

import { visibleCommands, effective } from "../registry.ts";
export function helpSections(
  account: Account | null,
  demo: BotDemoResult = { ok: false, code: "disabled" }
): string[] {
  const visible = visibleCommands(account, demo),
    e = effective(account, demo),
    groups = new Map<string, string[]>();
  for (const d of visible) {
    const entries = groups.get(d.category) ?? [];
    entries.push(
      `/${d.command}${d.usage ? " " + d.usage : ""} — ${e.readOnly ? (d.simulationDescription ?? d.description) : d.description}.`
    );
    groups.set(d.category, entries);
  }
  const captions: Record<string, string> = {
    Umum: "👤 Umum",
    Operasional: "📊 Monitoring / Operasional",
    Pelaporan: "📝 Pelaporan",
    Persetujuan: "✅ Persetujuan",
    "Demo Mode": "🧪 Demo Mode",
  };
  return [...groups]
    .map(([title, entries]) =>
      [captions[title] ?? title, ...entries].join("\n")
    )
    .concat(
      e.readOnly
        ? [
            "Demo Mode hanya-baca; pelaporan Sales Force merupakan simulasi dan tidak disimpan secara operasional.",
          ]
        : [],
      e.role === "owner" || e.role === "admin"
        ? [
            "Perubahan master, pengguna dan penugasan dilakukan melalui /website.",
          ]
        : [],
      e.role
        ? [
            "Kalender minggu berjalan berbeda dari periode laporan Minggu ke-1 sampai ke-4. Alias lama tetap didukung.",
          ]
        : []
    );
}
