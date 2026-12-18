import type { BotIdentityService } from "@sales-visit/contracts";
import type { Bot } from "grammy";

import { operationalCommands } from "../operational.ts";
// Reads are backed by shared API services; administrative mutations are Web-only.
export function businessCommands(bot: Bot, api: BotIdentityService) {
  operationalCommands(bot, api, [
    "ringkasan",
    "salesforce",
    "produk",
    "riwayat",
    "detailkunjungan",
    "riwayatstok",
    "supervisor",
    "detailstok",
    "tim",
    "target",
    "belumvisit",
    "website",
  ]);
}
