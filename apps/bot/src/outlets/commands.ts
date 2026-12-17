import type { BotIdentityService } from "@sales-visit/contracts";
import type { Bot } from "grammy";

import { operationalCommands } from "../operational.ts";
export function outletCommands(bot: Bot, api: BotIdentityService) {
  operationalCommands(bot, api, ["outlet"]);
}
