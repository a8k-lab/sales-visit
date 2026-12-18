import type { TelegramScreen } from "@sales-visit/contracts";
import type { Context } from "grammy";
export async function renderScreen(ctx: Context, screen: TelegramScreen) {
  const text = screen.text || "Tidak ada data.",
    reply_markup = {
      inline_keyboard: screen.buttons.map((row) =>
        row.map((b) => ({
          text: b.label,
          ...(b.url ? { url: b.url } : { callback_data: b.data! }),
        }))
      ),
    };
  if (text.length <= 3900) {
    if (ctx.callbackQuery?.message) {
      try {
        await ctx.editMessageText(text, { reply_markup });
        return;
      } catch {
        /* old/not-editable message: send a new screen, never repeat the business operation */
      }
    }
    await ctx.reply(text, { reply_markup });
    return;
  }
  const parts: string[] = [];
  let remaining = text;
  while (remaining.length > 3500) {
    const boundary = remaining.lastIndexOf("\n", 3500);
    const end = boundary > 0 ? boundary : 3500;
    parts.push(remaining.slice(0, end));
    remaining = remaining.slice(end);
  }
  parts.push(remaining);
  for (const [i, part] of parts.entries())
    await ctx.reply(
      part,
      i === parts.length - 1 ? { reply_markup } : undefined
    );
}
