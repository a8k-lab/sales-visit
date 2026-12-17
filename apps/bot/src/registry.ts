import { definition } from "@sales-visit/contracts";
import type { Bot, CommandMiddleware, Context } from "grammy";
export {
  definition,
  commandRegistry,
  validateRegistry,
  effective,
  visibleCommands,
  administrative,
  type CommandDefinition,
} from "@sales-visit/contracts";
export function registerCommand(
  bot: Bot,
  name: string,
  handler: CommandMiddleware<Context>
) {
  const d = definition(name);
  if (!d) throw Error("Unknown command: " + name);
  for (const command of [d.command, ...(d.aliases ?? [])])
    bot.command(command, handler);
}
