import {
  definition,
  effective,
  visibleCommands,
  type Account,
  type BotDemoResult,
} from "@sales-visit/contracts";
export function helpSections(
  account: Account | null,
  demo: BotDemoResult = { ok: false, code: "disabled" },
  target = ""
): string[] {
  const e = effective(account, demo),
    visible = visibleCommands(account, demo);
  if (target.trim()) {
    const name = target.trim().replace(/^\//, "").toLowerCase();
    const contextual = visibleCommands(account, demo, true);
    if (name === "stok") {
      const stock = contextual.filter(
        (d) => d.contextual && d.category === "Pelaporan Kunjungan"
      );
      return stock.length
        ? [
            "Stok dalam kunjungan\nStok opsional, bukan laporan terpisah. Tersimpan bersama kunjungan setelah konfirmasi.\n" +
              stock
                .map(
                  (d) =>
                    `/${d.command}${d.usage ? " " + d.usage : ""} - ${d.description}`
                )
                .join("\n"),
            "Gunakan /edit stok dari review untuk kembali ke bagian stok. Produk aktif, jumlah bulat mulai dari 0, maksimal 100 produk unik. Bulk /tambahstok: satu pasangan ID dan jumlah per baris.",
          ]
        : [
            "Panduan ini tidak tersedia untuk akun Anda. Gunakan /help atau /me.",
          ];
    }
    const d = definition(name);
    if (!d || d.deprecated || !contextual.includes(d))
      return [
        "Command tidak tersedia untuk akun Anda. Gunakan /help atau /me.",
      ];
    return [
      `${d.description}\n\nFormat:\n/${d.command}${d.usage ? " " + d.usage : ""}\n\nContoh:\n${(d.examples ?? [`/${d.command}${d.usage ? " " + d.usage : ""}`]).join("\n")}\n\nPeran: ${d.roles?.map((r) => (r === "sales_force" ? "Sales Force" : r)).join(", ") ?? "Umum"}\n${d.restrictions ?? "Akses mengikuti akun aktif dan cakupan penugasan saat command dijalankan."}\n\n${d.contextual ? "/draft\n/help stok" : "/help\n/start"}`,
    ];
  }
  const groups = new Map<string, string[]>();
  for (const d of visible) {
    const rows = groups.get(d.category) ?? [];
    rows.push(
      `/${d.command}${d.usage ? " " + d.usage : ""} - ${e.readOnly ? (d.simulationDescription ?? d.description) : d.description}`
    );
    groups.set(d.category, rows);
  }
  const sections = [...groups].map(
    ([title, rows]) => title + "\n" + rows.join("\n")
  );
  if (e.role === "sales_force")
    sections.push(
      "Panduan stok: /help stok\nPanduan perubahan isian: /help edit"
    );
  if (e.readOnly)
    sections.push(
      "Mode demo hanya baca. Laporan Sales Force hanya simulasi dan tidak disimpan sebagai data operasional."
    );
  if (e.role === "owner" || e.role === "admin")
    sections.push(
      "Pengelolaan master, pengguna dan penugasan melalui /website. Kewenangan Owner dan Admin tetap berbeda."
    );
  sections.push(
    "Panduan rinci: /help COMMAND. Alias lama tetap diterima, tetapi tidak ditampilkan pada menu utama."
  );
  return sections;
}
