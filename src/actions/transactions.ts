"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { checkBudgetAlerts } from "@/lib/notifications/budget-alerts";
import { detectSubscriptions } from "@/lib/subscriptions/detect";
import { Types } from "mongoose";
import { z } from "zod";

import { requireUser } from "@/lib/auth/session";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Transaction } from "@/models/Transaction";
import {
  invalidateUserDashboardCaches,
  resolveBaseAmount,
} from "@/lib/transactions/persist";
import { MERGE_FIELDS } from "@/lib/transactions/merge-rules";
import { MergeError, findMergeCandidates, mergeTransactions } from "@/lib/transactions/merge";
import type { TransactionListItem } from "@/lib/transactions/queries";
import { countingFields } from "@/lib/counting/rules";
import { planFor } from "@/lib/counting/store";
import { LIMITS } from "@/lib/validation/forms";
import { PAYMENT_METHODS, applySelfTransfer } from "@/lib/constants/payment-methods";
import type { ConfirmedTransaction } from "@/types/draft-transaction";
import {
  DEFAULT_CURRENCY,
  SUPPORTED_CURRENCY_CODES,
} from "@/lib/constants/currencies";

/**
 * Server Actions for the Transactions module.
 *
 * Every mutation:
 *   • Authenticates via {@link requireUser} (redirects if unauthenticated).
 *   • Validates input with Zod — we never trust raw FormData.
 *   • Scopes the query to the user's `app_users._id`.
 *   • Invalidates the dashboard + category-totals cache so derived views
 *     immediately reflect the change.
 *   • Revalidates the `/dashboard/transactions` path so the list re-renders.
 */

const CurrencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .pipe(
    z.enum(SUPPORTED_CURRENCY_CODES as [string, ...string[]], {
      errorMap: () => ({
        message: `Currency must be one of ${SUPPORTED_CURRENCY_CODES.join(", ")}.`,
      }),
    })
  );

const TransactionTypeSchema = z.enum(["expense", "income", "transfer"]);
// "Not set" arrives from the form as an empty string.
const PaymentMethodSchema = z.preprocess(
  (v) => (v === "" ? undefined : v),
  z.enum(PAYMENT_METHODS, { errorMap: () => ({ message: "Pick a payment method from the list." }) }).optional()
);

const BaseTransactionSchema = z.object({
  type: TransactionTypeSchema.default("expense"),
  amount: z
    .coerce.number({ invalid_type_error: "Amount must be a number." })
    .positive("Amount must be greater than 0.")
    .max(LIMITS.amount, "Amount is too large."),
  currency: CurrencySchema.default(DEFAULT_CURRENCY),
  category: z
    .string()
    .trim()
    .min(1, "Category is required.")
    .max(LIMITS.category, "Category is too long.")
    .default("Uncategorized"),
  merchant: z.string().trim().max(LIMITS.merchant).optional().or(z.literal("").transform(() => undefined)),
  description: z.string().trim().max(LIMITS.description).optional().or(z.literal("").transform(() => undefined)),
  notes: z.string().trim().max(LIMITS.notes).optional().or(z.literal("").transform(() => undefined)),
  tags: z
    .string()
    .optional()
    .transform((v) =>
      (v ?? "")
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 10)
    ),
  date: z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (!v) return new Date();
      const d = new Date(v);
      if (Number.isNaN(d.getTime())) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Invalid date.",
        });
        return z.NEVER;
      }
      return d;
    }),
  paymentMethod: PaymentMethodSchema,
});

export type ActionResult<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

function formDataToObject(formData: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of formData.entries()) {
    if (typeof v === "string") out[k] = v;
  }
  return out;
}

function flattenFieldErrors(
  err: z.ZodError
): Record<string, string[]> {
  const flat = err.flatten();
  const entries = Object.entries(flat.fieldErrors).filter(
    ([, v]) => Array.isArray(v) && v.length > 0
  );
  return Object.fromEntries(entries) as Record<string, string[]>;
}

/** Budget push alerts run after the response so saves stay fast. */
function scheduleBudgetAlerts(appUserId: string, type: string, category: string) {
  if (type !== "expense") return;
  after(() => checkBudgetAlerts(appUserId, [category]));
}

/** Keep the Subscriptions page in step with every change, also after the response. */
function scheduleSubscriptionScan(appUserId: string, baseCurrency: string) {
  after(() =>
    detectSubscriptions(appUserId, baseCurrency || DEFAULT_CURRENCY).catch((err) =>
      console.error("[transactions] subscription scan failed", err)
    )
  );
}

/* -------------------------------------------------------------------------- */
/*                                   Create                                   */
/* -------------------------------------------------------------------------- */

export async function createTransactionAction(
  formData: FormData
): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser();

  const parsed = BaseTransactionSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: flattenFieldErrors(parsed.error),
    };
  }
  const input = applySelfTransfer(parsed.data);

  await connectToDatabase();
  const counting = countingFields(await planFor(user.appUserId, input));

  const { baseAmount, exchangeRate, baseCurrency } = await resolveBaseAmount(
    input.amount,
    input.currency,
    user.baseCurrency || DEFAULT_CURRENCY
  );

  try {
    const doc = await Transaction.create({
      user: new Types.ObjectId(user.appUserId),
      ...counting,
      amount: input.amount,
      currency: input.currency,
      baseAmount,
      baseCurrency,
      exchangeRate,
      category: input.category,
      merchant: input.merchant,
      description: input.description,
      notes: input.notes,
      tags: input.tags,
      date: input.date,
      paymentMethod: input.paymentMethod,
      source: "manual",
    });

    await invalidateUserDashboardCaches(user.appUserId);
    revalidatePath("/dashboard/transactions");
    revalidatePath("/dashboard");
    scheduleBudgetAlerts(user.appUserId, doc.type, doc.category);
    scheduleSubscriptionScan(user.appUserId, user.baseCurrency);

    return { ok: true, data: { id: doc._id.toString() } };
  } catch (err) {
    console.error("[transactions] create failed", err);
    return { ok: false, error: "Could not save the transaction. Please try again." };
  }
}

/* -------------------------------------------------------------------------- */
/*                        Create from AI-generated draft                      */
/* -------------------------------------------------------------------------- */

const ConfirmedDraftSchema = z.object({
  type: z.enum(["expense", "income", "transfer"]).default("expense"),
  amount: z.coerce.number().positive().max(LIMITS.amount),
  currency: CurrencySchema.default(DEFAULT_CURRENCY),
  category: z.string().trim().min(1).max(LIMITS.category).default("Uncategorized"),
  merchant: z.string().trim().max(LIMITS.merchant).optional(),
  description: z.string().trim().max(LIMITS.description).optional(),
  notes: z.string().trim().max(2000).optional(),
  date: z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (!v) return new Date();
      const d = new Date(v);
      if (Number.isNaN(d.getTime())) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Invalid date." });
        return z.NEVER;
      }
      return d;
    }),
  paymentMethod: z
    .enum(PAYMENT_METHODS)
    .optional(),
  tags: z.array(z.string().trim().max(32)).max(10).optional(),
  source: z.enum(["nlp", "ocr", "manual"]).default("manual"),
  receipt: z
    .object({
      url: z.string().min(1),
      mimeType: z.string().optional(),
      ocrText: z.string().optional(),
      confidence: z.number().min(0).max(1).optional(),
    })
    .optional(),
});

export async function createTransactionFromDraftAction(
  input: ConfirmedTransaction
): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser();

  const parsed = ConfirmedDraftSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "The draft is missing required fields.",
      fieldErrors: flattenFieldErrors(parsed.error),
    };
  }
  const data = applySelfTransfer(parsed.data);

  await connectToDatabase();
  const counting = countingFields(await planFor(user.appUserId, data));

  const { baseAmount, exchangeRate, baseCurrency } = await resolveBaseAmount(
    data.amount,
    data.currency,
    user.baseCurrency || DEFAULT_CURRENCY
  );

  try {
    const doc = await Transaction.create({
      user: new Types.ObjectId(user.appUserId),
      ...counting,
      amount: data.amount,
      currency: data.currency,
      baseAmount,
      baseCurrency,
      exchangeRate,
      category: data.category,
      merchant: data.merchant,
      description: data.description,
      notes: data.notes,
      tags: data.tags ?? [],
      date: data.date,
      paymentMethod: data.paymentMethod,
      source: data.source,
      receipt: data.receipt
        ? { ...data.receipt, processedAt: new Date() }
        : undefined,
    });

    await invalidateUserDashboardCaches(user.appUserId);
    revalidatePath("/dashboard/transactions");
    revalidatePath("/dashboard");
    scheduleBudgetAlerts(user.appUserId, doc.type, doc.category);
    scheduleSubscriptionScan(user.appUserId, user.baseCurrency);

    return { ok: true, data: { id: doc._id.toString() } };
  } catch (err) {
    console.error("[transactions] create-from-draft failed", err);
    return {
      ok: false,
      error: "Could not save the transaction. Please try again.",
    };
  }
}

/* -------------------------------------------------------------------------- */
/*                                   Update                                   */
/* -------------------------------------------------------------------------- */

const UpdateSchema = BaseTransactionSchema.extend({
  id: z.string().min(1, "Transaction id is required."),
});

export async function updateTransactionAction(
  formData: FormData
): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser();

  const parsed = UpdateSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: flattenFieldErrors(parsed.error),
    };
  }
  const { id, ...input } = applySelfTransfer(parsed.data);

  if (!Types.ObjectId.isValid(id)) {
    return { ok: false, error: "Invalid transaction id." };
  }

  await connectToDatabase();

  const { baseAmount, exchangeRate, baseCurrency } = await resolveBaseAmount(
    input.amount,
    input.currency,
    user.baseCurrency || DEFAULT_CURRENCY
  );

  const result = await Transaction.findOneAndUpdate(
    {
      _id: new Types.ObjectId(id),
      user: new Types.ObjectId(user.appUserId),
      deleted: { $ne: true },
    },
    {
      $set: {
        type: input.type,
        amount: input.amount,
        currency: input.currency,
        baseAmount,
        baseCurrency,
        exchangeRate,
        category: input.category,
        merchant: input.merchant,
        description: input.description,
        notes: input.notes,
        tags: input.tags,
        date: input.date,
        paymentMethod: input.paymentMethod,
      },
      $unset: {
        // Setting it to undefined would leave the old one in place.
        ...(input.paymentMethod ? {} : { paymentMethod: 1 }),
        // Picking Expense or Income by hand means "count it".
        ...(input.type !== "transfer" || input.paymentMethod === "self_transfer" ? { uncounted: 1 } : {}),
      },
    },
    { new: true }
  );

  if (!result) {
    return { ok: false, error: "Transaction not found." };
  }

  await invalidateUserDashboardCaches(user.appUserId);
  revalidatePath("/dashboard/transactions");
  revalidatePath("/dashboard");
  scheduleBudgetAlerts(user.appUserId, result.type, result.category);
  scheduleSubscriptionScan(user.appUserId, user.baseCurrency);

  return { ok: true, data: { id: result._id.toString() } };
}

/* -------------------------------------------------------------------------- */
/*                                   Delete                                   */
/* -------------------------------------------------------------------------- */

export async function deleteTransactionAction(
  formData: FormData
): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser();
  const id = formData.get("id");

  if (typeof id !== "string" || !Types.ObjectId.isValid(id)) {
    return { ok: false, error: "Invalid transaction id." };
  }

  await connectToDatabase();

  const result = await Transaction.findOneAndUpdate(
    {
      _id: new Types.ObjectId(id),
      user: new Types.ObjectId(user.appUserId),
      deleted: { $ne: true },
    },
    { $set: { deleted: true } },
    { new: true }
  );

  if (!result) {
    return { ok: false, error: "Transaction not found." };
  }

  await invalidateUserDashboardCaches(user.appUserId);
  revalidatePath("/dashboard/transactions");
  revalidatePath("/dashboard");
  scheduleSubscriptionScan(user.appUserId, user.baseCurrency);

  return { ok: true, data: { id: result._id.toString() } };
}

/* -------------------------------------------------------------------------- */
/*                                   Merge                                    */
/* -------------------------------------------------------------------------- */

const IdSchema = z.string().refine((v) => Types.ObjectId.isValid(v), "Invalid transaction id.");
const CandidatesSchema = z.object({ id: IdSchema, search: z.string().trim().max(80).optional() });

/** Entries that may be the same payment as `id`, most likely first. */
export async function listMergeCandidatesAction(
  input: z.input<typeof CandidatesSchema>
): Promise<ActionResult<TransactionListItem[]>> {
  const user = await requireUser();
  const parsed = CandidatesSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  return { ok: true, data: await findMergeCandidates(user.appUserId, parsed.data.id, parsed.data.search || undefined) };
}

const Side = z.enum(["keep", "other"]);
const MergeSchema = z
  .object({
    keepId: IdSchema,
    otherId: IdSchema,
    picks: z.object({ amount: Side, merchant: Side, category: Side, date: Side } satisfies Record<
      (typeof MERGE_FIELDS)[number],
      typeof Side
    >),
  })
  .refine((v) => v.keepId !== v.otherId, "Pick a different entry.");

/** Two entries for one payment become one. */
export async function mergeTransactionsAction(
  input: z.input<typeof MergeSchema>
): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser();
  const parsed = MergeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };

  try {
    const merged = await mergeTransactions(user.appUserId, parsed.data);
    await invalidateUserDashboardCaches(user.appUserId);
    revalidatePath("/dashboard", "layout");
    scheduleBudgetAlerts(user.appUserId, merged.type, merged.category);
    scheduleSubscriptionScan(user.appUserId, user.baseCurrency);
    return { ok: true, data: { id: merged._id.toString() } };
  } catch (err) {
    if (err instanceof MergeError) return { ok: false, error: err.message };
    console.error("[transactions] merge failed", err);
    return { ok: false, error: "Could not merge them. Nothing was changed. Please try again." };
  }
}
