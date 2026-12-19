import { z } from "zod";

import type { BotActor } from "./identity.ts";
import { planningIdSchema } from "./planning.ts";
import { productSchema } from "./product.ts";
import { stockReportItemSchema } from "./stock-report.ts";
import { createVisitSchema } from "./write.ts";

export const visitWizardInputSchema = z
  .strictObject({
    messageId: z.number().int().positive().safe(),
    action: z.enum([
      "start",
      "cancel",
      "confirm",
      "answer",
      "selectOutlet",
      "peek",
      "back",
      "edit",
      "pickProduct",
      "pickSelected",
      "selectedPage",
      "removeProduct",
      "cancelPrompt",
      "resetOutlet",
      "review",
      "setField",
      "stockSearch",
      "stockAdd",
      "stockEdit",
      "stockRemove",
      "stockList",
      "stockFinish",
      "stockSkip",
    ]),
    // Legacy wire marker: true is rejected before any state transition.
    callback: z.boolean().optional(),
    workflow: z.enum(["visit", "stock"]).optional(),
    field: z
      .enum([
        "outlet",
        "time",
        "notes",
        "followUp",
        "stockChoice",
        "stockItems",
      ])
      .optional(),
    value: z.string().max(16000).optional(),
    items: z.array(stockReportItemSchema.strict()).min(1).max(100).optional(),
    after: planningIdSchema.optional(),
    confirmed: z.boolean().optional(),
    outletId: planningIdSchema.optional(),
    // Confirmation commands pin both values; ordinary answers use the watermark.
    draftKey: z.uuid().optional(),
    revision: z.number().int().nonnegative().safe().optional(),
    // A Demo command can never fall through to a Real draft after logout.
    demo: z.boolean().optional(),
    expectedContext: z.string().max(256).optional(),
  })
  .refine(
    (input) =>
      (input.draftKey === undefined) === (input.revision === undefined) &&
      (!input.callback || input.draftKey !== undefined),
    "Draft key and revision must be supplied together"
  );
export type VisitWizardInput = z.infer<typeof visitWizardInputSchema>;
export const visitDraftPayloadSchema = createVisitSchema
  .extend({
    stockMode: z.enum(["include", "skip"]).optional(),
    stockItems: z.array(stockReportItemSchema.strict()).max(100).optional(),
    stockCatalog: z
      .array(productSchema.pick({ id: true, name: true }))
      .max(100)
      .optional(),
    workflow: z.enum(["visit", "stock"]).optional(),
    simulationOnly: z.boolean().optional(),
    stockReportId: z.string().optional(),
    // Read compatibility for pre-command drafts; no picker action remains active.
    selectedProductId: planningIdSchema.optional(),
    stockSelectedOffset: z.number().int().min(0).max(90).optional(),
    stockNames: z
      .record(z.string(), z.string().max(512))
      .refine((v) => Object.keys(v).length <= 100)
      .optional(),
    editQueue: z
      .array(
        z.enum([
          "reportingWeek",
          "digiposBalance",
          "perdanaSaStock",
          "perdanaSaSelling",
          "perdanaSaSellout",
          "vfDataStock",
          "vfDataSelling",
          "vfDataSellout",
          "vfVoiceStock",
          "vfVoiceSelling",
          "vfVoiceSellout",
          "isCvmActive",
          "isVoiceActive",
          "isDigitalActive",
          "totalPurchase",
        ])
      )
      .max(15)
      .optional(),
    editReturn: z.boolean().optional(),
    editMenu: z.boolean().optional(),
    resetPrompt: z.boolean().optional(),
    cancelPrompt: z.boolean().optional(),
    skipPrompt: z.boolean().optional(),
    pendingOutlet: planningIdSchema.optional(),
    stockCatalogQuery: z.string().max(200).optional(),
    stockCatalogNext: planningIdSchema.nullable().optional(),
    outletId: planningIdSchema,
    outletName: z.string(),
    outletBusinessId: z.string().optional(),
    notes: z.string().max(1000).optional(),
    followUp: z.string().max(1000).optional(),
  })
  .partial();
export type VisitDraftPayload = z.infer<typeof visitDraftPayloadSchema>;
export type VisitDraftStep =
  | "outlet"
  | "time"
  | "notes"
  | "followUp"
  | "stockChoice"
  | "stockItems"
  | "review"
  | "submitting"
  | "submitted"
  | "cancelled"
  | "expired";
export interface VisitDraftView {
  simulation?: true;
  demo?: true;
  draftKey: string;
  revision: number;
  step: VisitDraftStep;
  payload: VisitDraftPayload;
  expiresAt: number;
  visitId: string | null;
}
export type VisitWizardResult =
  | {
      ok: true;
      data: {
        draft: VisitDraftView | null;
        context?: string;
        notice?:
          | "stale"
          | "existing_draft"
          | "invalid_input"
          | "product_inactive"
          | "outlet_missing"
          | "link_changed"
          | "busy"
          | "retired_stock"
          | "duplicate_product";
      };
    }
  | {
      ok: false;
      code: "invalid" | "forbidden" | "unavailable" | "demo_expired";
    };
export interface BotVisitService {
  visitWizard(actor: BotActor, input: unknown): Promise<VisitWizardResult>;
}
