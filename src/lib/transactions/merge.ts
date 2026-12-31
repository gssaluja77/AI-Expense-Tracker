import "server-only";

import mongoose, { Types, type UpdateQuery } from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import { LIMITS } from "@/lib/validation/forms";
import { ImportedEmail } from "@/models/ImportedEmail";
import { Transaction, type ITransaction } from "@/models/Transaction";
import { getTransactionById, listTransactions, type TransactionListItem } from "@/lib/transactions/queries";
import { directionOf, rankMergeCandidates, type MergePicks } from "@/lib/transactions/merge-rules";

const DAYS_AROUND = 7;

/** Entries that could be the same payment. A search looks at any date. */
export async function findMergeCandidates(userId: string, id: string, search?: string): Promise<TransactionListItem[]> {
  const target = await getTransactionById(userId, id);
  if (!target) return [];
  const at = Date.parse(target.date);
  const { items } = await listTransactions({
    userId,
    search,
    ...(search
      ? {}
      : { from: new Date(at - DAYS_AROUND * 86_400_000), to: new Date(at + DAYS_AROUND * 86_400_000) }),
    pageSize: 100,
  });
  const direction = directionOf(target);
  return rankMergeCandidates(
    target,
    items.filter((t) => t.id !== id && directionOf(t) === direction)
  ).slice(0, search ? 20 : 6);
}

/** Shown to the user as is. */
export class MergeError extends Error {}

function joinNotes(a?: string, b?: string): string | undefined {
  const parts = [a?.trim(), b?.trim()].filter((v): v is string => Boolean(v));
  return [...new Set(parts)].join("\n").slice(0, LIMITS.notes) || undefined;
}

/**
 * Turn two records of one payment into one. All or nothing: a half-done merge
 * would either count the payment twice or lose it.
 */
export async function mergeTransactions(
  userId: string,
  { keepId, otherId, picks }: { keepId: string; otherId: string; picks: MergePicks }
): Promise<ITransaction> {
  await connectToDatabase();
  const user = new Types.ObjectId(userId);
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(async () => {
      const load = (id: string) =>
        Transaction.findOne({ _id: new Types.ObjectId(id), user, deleted: { $ne: true } }).session(session).lean();
      const keep = await load(keepId);
      const other = await load(otherId);
      if (!keep || !other) throw new MergeError("One of these entries is gone. Reload and try again.");
      if (directionOf(keep) !== directionOf(other)) {
        throw new MergeError("Only two entries of the same type can be merged.");
      }
      if (keep.shared?.isShared && other.shared?.isShared) {
        throw new MergeError("Both are split with friends. Remove the split from one of them first.");
      }

      const from = (field: keyof MergePicks) => (picks[field] === "other" ? other : keep);
      const money = from("amount");
      const shared = other.shared?.isShared ? other.shared : keep.shared;
      if (shared?.isShared) {
        const owed = shared.splits.reduce((sum, s) => sum + s.share, 0);
        if (owed > money.amount + 0.005) {
          throw new MergeError("Your friends' shares add up to more than this amount. Change the split first.");
        }
        if (keep.type === "transfer") throw new MergeError("Remove the split first, or count this entry again.");
      }

      const set: Record<string, unknown> = {
        amount: money.amount,
        currency: money.currency,
        baseAmount: money.baseAmount,
        baseCurrency: money.baseCurrency,
        exchangeRate: money.exchangeRate,
        merchant: from("merchant").merchant,
        category: from("category").category,
        subcategory: from("category").subcategory,
        date: from("date").date,
        description: keep.description || other.description,
        notes: joinNotes(keep.notes, other.notes),
        tags: [...new Set([...(keep.tags ?? []), ...(other.tags ?? [])])].slice(0, LIMITS.tags),
        paymentMethod: keep.paymentMethod ?? other.paymentMethod,
        receipt: keep.receipt ?? other.receipt,
        location: keep.location ?? other.location,
        shared,
        isRecurring: keep.isRecurring || other.isRecurring,
        subscription: keep.subscription ?? other.subscription,
        recurrence: keep.recurrence ?? other.recurrence,
      };
      for (const key of Object.keys(set)) if (set[key] === undefined) delete set[key];

      const merged = await Transaction.findOneAndUpdate({ _id: keep._id }, { $set: set } as UpdateQuery<ITransaction>, {
        new: true,
        runValidators: true,
        session,
      });
      await Transaction.updateOne({ _id: other._id }, { $set: { deleted: true } }, { session });
      // Its emails now belong to the entry that stays, so a later email about
      // this payment is still recognised.
      await ImportedEmail.updateMany({ user, transaction: other._id }, { $set: { transaction: keep._id } }, { session });
      await ImportedEmail.updateMany({ user, duplicateOf: other._id }, { $set: { duplicateOf: keep._id } }, { session });
      return merged!;
    });
  } finally {
    await session.endSession();
  }
}
