import {
  indonesianWeekdaySchema,
  type BotIdentityService,
} from "@sales-visit/contracts";
import type { Bot } from "grammy";

import { operationalCommands } from "../operational.ts";
export function jakartaWeekday(now = new Date()) {
  return indonesianWeekdaySchema.parse(
    new Intl.DateTimeFormat("id-ID", {
      weekday: "long",
      timeZone: "Asia/Jakarta",
    }).format(now)
  );
}
export function scheduleCommands(bot: Bot, api: BotIdentityService) {
  operationalCommands(bot, api, ["jadwal", "jadwalsales"]);
}
