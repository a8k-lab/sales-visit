import * as XLSX from "@e965/xlsx";
import { createDb, visits, sql } from "@sales-visit/db";
import type { Context } from "hono";

import { businessDatabase } from "./database-context.ts";
import { visitQueryScope } from "./visit-reads.ts";
import type { WebEnv } from "./web-auth.ts";

export const maxExportVisits = 2000;
export const visitExportHeaders = [
  "ID Kunjungan",
  "Tanggal Kunjungan",
  "Minggu",
  "Bulan",
  "Tahun",
  "ID Sales Force",
  "Nama Sales Force",
  "ID Outlet",
  "Nama Outlet",
  "Saldo Digipos",
  "Perdana SA - Stok",
  "Perdana SA - Selling",
  "Perdana SA - Sellout",
  "VF Data - Stok",
  "VF Data - Selling",
  "VF Data - Sellout",
  "VF Voice - Stok",
  "VF Voice - Selling",
  "VF Voice - Sellout",
  "Outlet Aktif - CVM",
  "Outlet Aktif - Voice",
  "Outlet Aktif - Digital",
  "Total Belanja",
  "Sumber Laporan",
];
type ExportRow = typeof visits.$inferSelect & {
  outlet: { id: string; name: string; businessId: string | null };
  salesForce: { id: string; name: string };
};
const text = (v: string): XLSX.CellObject => ({ t: "s", v, z: "@" });
const flag = (v: boolean | null) => (v == null ? null : v ? "Ya" : "Tidak");

// SheetJS CE already supplies ZIP/XLSX generation, but does not serialize bold
// styles or freeze panes. Extend its generated OOXML using its bundled CFB ZIP
// utility, rather than adding another spreadsheet/ZIP dependency or faking CSV.
function presentation(bytes: ArrayBuffer): Uint8Array {
  const zip = XLSX.CFB.read(new Uint8Array(bytes), { type: "array" });
  const decoder = new TextDecoder(),
    encoder = new TextEncoder();
  const styles = XLSX.CFB.find(zip, "/xl/styles.xml"),
    sheet = XLSX.CFB.find(zip, "/xl/worksheets/sheet1.xml");
  if (!styles || !sheet) throw new Error("Missing XLSX parts");
  let xml = decoder.decode(styles.content);
  const fonts = Number(/<fonts count="(\d+)"/.exec(xml)?.[1]);
  const xfs = Number(/<cellXfs count="(\d+)"/.exec(xml)?.[1]);
  if (!Number.isInteger(fonts) || !Number.isInteger(xfs))
    throw new Error("Invalid XLSX styles");
  xml = xml
    .replace(/<fonts count="\d+"/, `<fonts count="${fonts + 1}"`)
    .replace(
      "</fonts>",
      '<font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
    )
    .replace(/<cellXfs count="\d+"/, `<cellXfs count="${xfs + 1}"`)
    .replace(
      "</cellXfs>",
      `<xf numFmtId="0" fontId="${fonts}" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>`
    );
  styles.content = encoder.encode(xml);
  styles.size = styles.content.length;
  let worksheet = decoder.decode(sheet.content);
  const views =
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>';
  worksheet = worksheet
    .replace(/<sheetViews>.*?<\/sheetViews>/s, views)
    .replace(/<row r="1"[^>]*>.*?<\/row>/s, (row) =>
      row.replace(
        /<c\b([^>]*)>/g,
        (_, attrs: string) => `<c${attrs.replace(/ s="\d+"/g, "")} s="${xfs}">`
      )
    );
  sheet.content = encoder.encode(worksheet);
  sheet.size = sheet.content.length;
  return new Uint8Array(
    XLSX.CFB.write(zip, { type: "array", fileType: "zip", compression: true })
  );
}
export function visitWorkbook(rows: ExportRow[]) {
  const book = XLSX.utils.book_new();
  const data = rows.map((r) => [
    text(r.id),
    (r.visitedAt.getTime() + 7 * 3600000) / 86400000 + 25569,
    r.reportingWeek,
    r.reportingMonth,
    r.reportingYear,
    text(r.salesForceId),
    text(r.salesForce.name),
    text(r.outlet.businessId ?? r.outletId),
    text(r.outlet.name),
    r.digiposBalance,
    r.perdanaSaStock,
    r.perdanaSaSelling,
    r.perdanaSaSellout,
    r.vfDataStock,
    r.vfDataSelling,
    r.vfDataSellout,
    r.vfVoiceStock,
    r.vfVoiceSelling,
    r.vfVoiceSellout,
    flag(r.isCvmActive),
    flag(r.isVoiceActive),
    flag(r.isDigitalActive),
    r.totalPurchase,
    text(r.submissionChannel === "web" ? "Web Dashboard" : "Telegram Bot"),
  ]);
  const sheet = XLSX.utils.aoa_to_sheet([
    visitExportHeaders.map(text),
    ...data,
  ]);
  sheet["!cols"] = visitExportHeaders.map((_, i) => ({
    wch: [0, 5, 7].includes(i)
      ? 28
      : [6, 8].includes(i)
        ? 32
        : i === 1
          ? 26
          : 20,
  }));
  sheet["!autofilter"] = { ref: `A1:X${rows.length + 1}` };
  for (let row = 2; row <= rows.length + 1; row++) {
    sheet[`B${row}`].z = 'dd/mm/yyyy hh:mm:ss "WIB"';
    for (const col of ["J", "W"])
      if (sheet[`${col}${row}`]) sheet[`${col}${row}`].z = "[$Rp-421] #,##0";
  }
  XLSX.utils.book_append_sheet(book, sheet, "Laporan Kunjungan");
  return presentation(
    XLSX.write(book, {
      type: "array",
      bookType: "xlsx",
      compression: true,
    }) as ArrayBuffer
  );
}
export async function exportVisits(c: Context<WebEnv>) {
  const db = createDb(businessDatabase(c));
  const { where } = visitQueryScope(c.get("account").id, c.req.query());
  // A serialized D1 batch gives count + all bounded pages one authorization/data
  // snapshot. The extra row detects overflow; pagination filters never limit export.
  const results = await db.batch([
    db
      .select({ total: sql<number>`count(*)` })
      .from(visits)
      .where(where),
    ...Array.from(
      { length: Math.ceil((maxExportVisits + 1) / 250) },
      (_, page) =>
        db.query.visits.findMany({
          where,
          limit: Math.min(250, maxExportVisits + 1 - page * 250),
          offset: page * 250,
          orderBy: (t, { desc, asc }) => [desc(t.visitedAt), asc(t.id)],
          with: {
            outlet: { columns: { id: true, name: true, businessId: true } },
            salesForce: { columns: { id: true, name: true } },
          },
        })
    ),
  ]);
  const total = (results[0] as { total: number }[])[0]!.total;
  if (total > maxExportVisits)
    return c.json(
      {
        error:
          "Hasil melebihi 2.000 kunjungan. Persempit rentang tanggal atau filter sebelum mengekspor.",
      },
      413
    );
  if (!total)
    return c.json(
      { error: "Tidak ada laporan kunjungan yang sesuai dengan filter." },
      404
    );
  const rows = results.slice(1).flat() as ExportRow[];
  if (rows.length !== total)
    return c.json({ error: "Data ekspor berubah. Coba lagi." }, 409);
  const date = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 7);
  c.header(
    "Content-Type",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  );
  c.header(
    "Content-Disposition",
    `attachment; filename="laporan-kunjungan-${date}.xlsx"`
  );
  c.header("Access-Control-Expose-Headers", "Content-Disposition");
  return c.body(visitWorkbook(rows).buffer as ArrayBuffer);
}
