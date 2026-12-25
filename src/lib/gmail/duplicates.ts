import "server-only";
import { Types } from "mongoose";
import { ImportedEmail } from "@/models/ImportedEmail";
import { Transaction } from "@/models/Transaction";
import {
  calendarDay,
  compareForDuplicate,
  type EmailEvidence,
} from "@/lib/gmail/duplicate-rules";
import type { PaymentMethod, TransactionType } from "@/types/transaction";

export interface DuplicateCheckInput {
  type: TransactionType;
  amount: number;
  currency: string;
  date: Date;
  merchant?: string;
  paymentMethod?: PaymentMethod;
  email: EmailEvidence;
}

export interface DuplicateMatch {
  verdict: "duplicate" | "unsure";
  id: string;
  label: string;
}

/** Compare with recorded transactions. Null means it's a new one. */
export async function findDuplicate(
  appUserId: string,
  input: DuplicateCheckInput,
  timeZone: string
): Promise<DuplicateMatch | null> {
  const user = new Types.ObjectId(appUserId);
  // Wide enough for "one calendar day apart" in any time zone.
  const window = 2.5 * 86_400_000;
  const txs = await Transaction.find({
    user,
    deleted: { $ne: true },
    // Entries left out of the totals are stored as transfers.
    $or: [{ type: input.type }, { type: "transfer", "uncounted.was": input.type }],
    currency: input.currency,
    amount: { $gte: input.amount - 0.01, $lte: input.amount + 0.01 },
    date: { $gte: new Date(input.date.getTime() - window), $lte: new Date(input.date.getTime() + window) },
  })
    .select("merchant description category date paymentMethod")
    .sort({ date: -1 })
    .limit(100)
    .lean();
  if (!txs.length) return null;

  const ids = txs.map((t) => t._id);
  const linked = await ImportedEmail.find({
    user,
    $or: [
      { transaction: { $in: ids } },
      // Receipts already recognised as belonging to one of them.
      { duplicateOf: { $in: ids }, status: "skipped" },
    ],
  })
    .select("from subject kind refs transaction duplicateOf")
    .lean();

  const incoming = { ...input, day: calendarDay(input.date, timeZone) };
  let unsure: DuplicateMatch | null = null;
  for (const t of txs) {
    const verdict = compareForDuplicate(incoming, {
      day: calendarDay(new Date(t.date), timeZone),
      merchant: t.merchant,
      paymentMethod: t.paymentMethod,
      emails: linked
        .filter((e) => String(e.transaction ?? e.duplicateOf) === String(t._id))
        .map((e) => ({ from: e.from ?? "", subject: e.subject ?? "", kind: e.kind, refs: e.refs ?? [] })),
    });
    if (verdict === "distinct") continue;
    const match = { verdict, id: String(t._id), label: t.merchant || t.description || t.category };
    if (verdict === "duplicate") return match;
    unsure ??= match;
  }
  return unsure;
}
