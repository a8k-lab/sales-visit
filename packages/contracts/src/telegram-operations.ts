import { z } from "zod";
export const telegramViewSchema = z.enum([
  "navigation",
  "wizardMenu",
  "home",
  "summary",
  "schedules",
  "target",
  "outstanding",
  "team",
  "members",
  "member",
  "outlets",
  "outlet",
  "products",
  "visits",
  "visit",
  "stocks",
  "stock",
  "pending",
  "approval",
  "supervisors",
  "web",
  "search",
  "filters",
]);
export type TelegramView = z.infer<typeof telegramViewSchema>;
export const telegramOperationSchema = z
  .object({
    action: z.enum(["open", "continue", "callback", "text", "close"]),
    command: z.string().max(32).optional(),
    view: telegramViewSchema.optional(),
    params: z
      .record(z.string().max(40), z.string().max(2000))
      .refine((v) => Object.keys(v).length <= 24)
      .optional(),
    token: z.uuid().optional(),
    index: z.number().int().min(0).max(99).optional(),
    text: z.string().max(2000).optional(),
    messageId: z.number().int().positive().safe(),
  })
  .strict();
export interface TelegramScreen {
  text: string;
  // Plain source text; the Bot owns escaping, formatting and splitting.
  // No attached keyboards or callback actions are part of this contract.
}
export type TelegramScreenResult =
  | {
      ok: true;
      screen?: TelegramScreen;
      unhandled?: true;
    }
  | { ok: false; error: string };
