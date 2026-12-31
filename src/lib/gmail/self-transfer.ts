import "server-only";
import { Types } from "mongoose";
import { ImportedEmail, type IImportedEmail } from "@/models/ImportedEmail";
import { Transaction } from "@/models/Transaction";
import { knownWalletEvent } from "@/lib/counting/rules";
import type { PaymentMethod, TransactionType } from "@/types/transaction";

/**
 * Moving money between your own accounts makes both banks send an alert: one
 * "debited", one "credited". This finds the other half, so the review inbox
 * can ask "is this a self transfer?". It only ever suggests: a friend paying
 * back the same amount on the same day looks exactly the same.
 */

/** Same-day for UPI/IMPS, next day for a late NEFT. */
const WINDOW_MS = 36 * 60 * 60_000;

export interface TransferLeg {
  type: TransactionType;
  amount: number;
  currency: string;
  date: Date;
  category?: string;
  paymentMethod?: PaymentMethod;
  /** Kind of email, when it came from one. */
  kind?: string;
}

export interface TransferMatch {
  /** Already in the transactions, or still waiting in the review inbox. */
  where: "transaction" | "review";
  id: string;
  type: TransactionType;
  label: string;
  date: Date;
}

const OTHER_SIDE: Record<TransactionType, TransactionType[]> = {
  expense: ["income", "transfer"],
  income: ["expense", "transfer"],
  // The AI sometimes recognises one half on its own.
  transfer: ["expense", "income"],
};

/** Purchases, their refunds and salary are never half of a self transfer. */
function couldBeLeg(leg: Omit<TransferLeg, "date" | "amount" | "currency">): boolean {
  if (/^(refunds?|salary)$/i.test(leg.category ?? "") || leg.kind === "refund") return false;
  if (leg.type === "transfer") return true;
  return leg.paymentMethod !== "card" && !["card_alert", "receipt", "subscription"].includes(leg.kind ?? "");
}

/** The other half for an email waiting under To Review. */
export async function findOtherHalfOfEmail(
  appUserId: string,
  item: Pick<IImportedEmail, "_id" | "draft" | "kind" | "from" | "subject">
): Promise<TransferMatch | null> {
  const { draft } = item;
  if (!draft || !(draft.amount > 0) || draft.insideWallet || knownWalletEvent(item.from, item.subject)) return null;
  return findOtherHalf(
    appUserId,
    { ...draft, date: new Date(draft.date), kind: item.kind },
    { ignoreImportId: item._id }
  );
}

export async function findOtherHalf(
  appUserId: string,
  leg: TransferLeg,
  opts: { ignoreImportId?: Types.ObjectId } = {}
): Promise<TransferMatch | null> {
  if (!couldBeLeg(leg)) return null;
  const user = new Types.ObjectId(appUserId);
  const amount = { $gte: leg.amount - 0.01, $lte: leg.amount + 0.01 };
  const types = { $in: OTHER_SIDE[leg.type] };
  const distance = (d: Date) => Math.abs(d.getTime() - leg.date.getTime());

  const [txs, reviews] = await Promise.all([
    Transaction.find({
      user,
      deleted: { $ne: true },
      type: types,
      uncounted: { $exists: false },
      currency: leg.currency,
      amount,
      "shared.isShared": { $ne: true },
      date: { $gte: new Date(leg.date.getTime() - WINDOW_MS), $lte: new Date(leg.date.getTime() + WINDOW_MS) },
    })
      .select("type merchant description category paymentMethod date")
      .limit(10)
      .lean(),
    ImportedEmail.find({
      user,
      status: "needs_review",
      "draft.type": types,
      "draft.currency": leg.currency,
      "draft.amount": amount,
      ...(opts.ignoreImportId ? { _id: { $ne: opts.ignoreImportId } } : {}),
    })
      .select("kind draft subject from")
      .limit(10)
      .lean(),
  ]);

  const matches: TransferMatch[] = [];
  for (const t of txs) {
    if (!couldBeLeg({ type: t.type, category: t.category, paymentMethod: t.paymentMethod })) continue;
    matches.push({
      where: "transaction",
      id: String(t._id),
      type: t.type,
      label: t.merchant || t.description || t.category,
      date: new Date(t.date),
    });
  }
  for (const r of reviews) {
    const d = r.draft;
    // Store-wallet money never reaches a bank account.
    if (d?.insideWallet || knownWalletEvent(r.from, r.subject)) continue;
    if (!d || !couldBeLeg({ type: d.type, category: d.category, paymentMethod: d.paymentMethod, kind: r.kind })) continue;
    const date = new Date(d.date);
    if (!(distance(date) <= WINDOW_MS)) continue;
    matches.push({ where: "review", id: String(r._id), type: d.type, label: d.merchant || r.subject || d.category, date });
  }
  matches.sort((a, b) => distance(a.date) - distance(b.date));

  for (const m of matches) {
    // Two emails already belong to it: that transfer is complete.
    if (m.where === "transaction" && (await ImportedEmail.countDocuments({ user, transaction: new Types.ObjectId(m.id) })) >= 2) {
      continue;
    }
    return m;
  }
  return null;
}
