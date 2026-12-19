import type { TelegramScreen } from "@sales-visit/contracts";
import type { Context } from "grammy";

export const escapeHtml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
// Split raw code points before escaping. Every emitted fragment has balanced
// markup/entities, stays under Telegram's limit and never edits chat history.
export function textMessages(text: string): string[] {
  const messages: string[] = [];
  let message = "";
  const append = (line: string, heading: boolean) => {
    const identifier =
      /^(ID(?: (?:Outlet|Produk|Kunjungan|Laporan Stok))?|Kode SF|Kode Sales Force|No\. RS): (.+)$/.exec(
        line
      );
    const formatted = identifier
      ? `${identifier[1]}: <code>${identifier[2]}</code>`
      : heading
        ? `<b>${line}</b>`
        : line.startsWith("/")
          ? `<code>${line}</code>`
          : line;
    if (message.length + formatted.length + 1 > 3900) {
      if (message) messages.push(message);
      message = "";
    }
    message += (message ? "\n" : "") + formatted;
  };
  for (const [index, raw] of text.replaceAll("\r", "").split("\n").entries()) {
    let part = "";
    const heading =
      index === 0 ||
      (raw.length > 2 &&
        raw.length <= 80 &&
        /^[A-Z0-9 ÁÉÍÓÚÀÈÌÒÙ.,/()–—:-]+$/.test(raw));
    for (const c of raw) {
      const escaped = escapeHtml(c);
      if (part.length + escaped.length > 3500) {
        append(part, heading);
        part = "";
      }
      part += escaped;
    }
    append(part, heading);
  }
  if (message) messages.push(message);
  return messages;
}
export async function renderScreen(
  ctx: Pick<Context, "reply">,
  screen: TelegramScreen
) {
  for (const text of textMessages(screen.text))
    await ctx.reply(text, { parse_mode: "HTML" });
}
