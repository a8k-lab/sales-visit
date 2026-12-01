import type { BotActor, BotIdentityService } from "@sales-visit/contracts";

import { botBusiness } from "./bot-business.ts";
import { demoEnabled, demoWriteEnabled } from "./demo-auth.ts";
import { IdentityOperations, type BootstrapEnvironment } from "./identity.ts";
import { OutletOperations } from "./outlets.ts";
import { ScheduleOperations } from "./schedules.ts";
import { TelegramDemo } from "./telegram-demo.ts";
import { DemoVisitStore } from "./visits/demo-store.ts";
import { VisitWizard } from "./visits/wizard.ts";

type Env = ApiBindings & BootstrapEnvironment;
// Sole RPC actor routing point. No caller-supplied demo account, role or mode.
// Administrative mutations stay denied until target-level sandbox scoping exists.
// The shared Visit operation supports explicitly authorized development writes.
export function botService(env: Env): BotIdentityService {
  const demo = new TelegramDemo(env);
  const identity = new IdentityOperations(env.DB, env);
  const outlets = new OutletOperations(env.DB);
  const schedules = new ScheduleOperations(env.DB);
  async function read<T>(
    actor: BotActor,
    real: () => Promise<T>,
    selected: () => Promise<T>
  ) {
    if (!(await demo.active(actor))) return real();
    if (!demoEnabled(env)) return { ok: false, code: "forbidden" } as const;
    return selected();
  }
  async function write<T>(actor: BotActor, real: () => Promise<T>) {
    return (await demo.active(actor))
      ? ({ ok: false, code: "forbidden" } as const)
      : real();
  }
  return {
    business: (actor, input) => botBusiness(env, actor, input),
    demoAccounts: (actor) => demo.accounts(actor),
    demoLogin: (actor, accountId) => demo.login(actor, accountId),
    demoStatus: (actor) => demo.status(actor),
    demoLogout: (actor) => demo.logout(actor),
    me: (actor) =>
      read(
        actor,
        () => identity.me(actor),
        () => demo.me(actor)
      ),
    // Demo Admin may not enumerate or administer real users, even by known ID.
    users: (actor, after) => write(actor, () => identity.users(actor, after)),
    pending: (actor, after) =>
      write(actor, () => identity.pending(actor, after)),
    register: (actor) => write(actor, () => identity.register(actor)),
    approve: (actor, input) =>
      write(actor, () => identity.approve(actor, input)),
    reject: (actor, input) => write(actor, () => identity.reject(actor, input)),
    setRole: (actor, input) =>
      write(actor, () => identity.setRole(actor, input)),
    disable: (actor, input) =>
      write(actor, () => identity.disable(actor, input)),
    enable: (actor, input) => write(actor, () => identity.enable(actor, input)),
    listOutlets: (actor, input) =>
      read(
        actor,
        () => outlets.list(actor, input),
        () => new OutletOperations(env.DB, true).list(actor, input)
      ),
    getOutlet: (actor, input) =>
      read(
        actor,
        () => outlets.get(actor, input),
        () => new OutletOperations(env.DB, true).get(actor, input)
      ),
    createOutlet: (actor, input) =>
      write(actor, () => outlets.create(actor, input)),
    updateOutlet: (actor, input) =>
      write(actor, () => outlets.update(actor, input)),
    deleteOutlet: (actor, input) =>
      write(actor, () => outlets.delete(actor, input)),
    ownSchedule: (actor, input) =>
      read(
        actor,
        () => schedules.own(actor, input),
        () => new ScheduleOperations(env.DB, true).own(actor, input)
      ),
    listSchedules: (actor, input) =>
      read(
        actor,
        () => schedules.list(actor, input),
        () => new ScheduleOperations(env.DB, true).list(actor, input)
      ),
    createSchedule: (actor, input) =>
      write(actor, () => schedules.create(actor, input)),
    visitWizard: async (actor, input) => {
      try {
        const selected = await demo.visitSession(actor);
        if (selected === "forbidden") return { ok: false, code: "forbidden" };
        if (selected === "expired") return { ok: false, code: "demo_expired" };
        if (selected === "real") {
          // Demo callbacks retain their scope after logout/expiry/feature disable;
          // they can never execute against a real user's paused draft.
          if (
            typeof input === "object" &&
            input &&
            "demo" in input &&
            input.demo === true
          )
            return { ok: false, code: "demo_expired" };
          return new VisitWizard(env.DB).handle(actor, input);
        }
        return new VisitWizard(
          env.DB,
          new DemoVisitStore(env.DB, selected, {
            writable: demoWriteEnabled(env),
            environment: env.APP_ENV!,
          })
        ).handle(actor, input);
      } catch {
        return { ok: false, code: "unavailable" };
      }
    },
  };
}
