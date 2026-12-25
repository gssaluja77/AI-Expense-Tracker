import "server-only";
import { Types } from "mongoose";
import { Transaction } from "@/models/Transaction";
import { resolveBaseAmount } from "@/lib/transactions/persist";
import { countingFields } from "@/lib/counting/rules";
import { planFor } from "@/lib/counting/store";
import { applySelfTransfer } from "@/lib/constants/payment-methods";
import type { PaymentMethod, TransactionType } from "@/types/transaction";

/**
 * Writes a transaction that originated from an email (auto-import or a
 * user-approved review item). The `external.messageId` unique index makes
 * this idempotent: importing the same email twice returns the existing id.
 */

export interface EmailTransactionInput {
  type: TransactionType;
  amount: number;
  currency: string;
  category: string;
  merchant?: string;
  description?: string;
  notes?: string;
  date: Date;
  paymentMethod?: PaymentMethod;
  isSubscription?: boolean;
  frequency?: "weekly" | "monthly" | "quarterly" | "yearly";
  confidence?: number;
  model?: string;
  /** AI hint: the money stays in a balance that can't be withdrawn. */
  insideWallet?: boolean;
}

export interface EmailRef {
  messageId: string;
  from?: string;
  subject?: string;
}

export async function createEmailTransaction(
  appUserId: string,
  baseCurrency: string,
  raw: EmailTransactionInput,
  ref: EmailRef
): Promise<{ id: string; created: boolean }> {
  const input = applySelfTransfer(raw);
  const counting = countingFields(
    await planFor(appUserId, { ...input, from: ref.from, subject: ref.subject })
  );
  const user = new Types.ObjectId(appUserId);
  const fx = await resolveBaseAmount(input.amount, input.currency, baseCurrency);

  const recurrence = input.isSubscription
    ? {
        frequency: input.frequency === "quarterly" ? "monthly" : input.frequency ?? "monthly",
        interval: input.frequency === "quarterly" ? 3 : 1,
        detectedAt: new Date(),
        confidence: input.confidence,
      }
    : undefined;

  try {
    const doc = await Transaction.create({
      user,
      ...counting,
      amount: input.amount,
      currency: input.currency,
      baseAmount: fx.baseAmount,
      baseCurrency: fx.baseCurrency,
      exchangeRate: fx.exchangeRate,
      category: input.category,
      merchant: input.merchant,
      description: input.description,
      notes: input.notes,
      tags: ["email", ...(input.isSubscription ? ["subscription"] : [])],
      date: input.date,
      paymentMethod: input.paymentMethod,
      source: "email",
      aiMeta: { model: input.model, confidence: input.confidence },
      isRecurring: Boolean(input.isSubscription),
      recurrence,
      external: { provider: "gmail", ...ref },
    });
    return { id: doc._id.toString(), created: true };
  } catch (err) {
    if ((err as { code?: number }).code === 11000) {
      const existing = await Transaction.findOne({
        user,
        "external.provider": "gmail",
        "external.messageId": ref.messageId,
      }).select("_id");
      if (existing) return { id: existing._id.toString(), created: false };
    }
    throw err;
  }
}
