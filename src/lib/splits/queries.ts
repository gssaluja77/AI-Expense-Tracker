import "server-only";
import { Types } from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Transaction } from "@/models/Transaction";
import { SplitContact } from "@/models/SplitContact";

/**
 * Split-expense balances. Model: YOU paid the full transaction; each split
 * is what a friend owes you back. Shares are stored in the transaction's
 * currency and converted to base with the transaction's captured FX rate.
 */

export interface PersonBalance {
  key: string;
  name: string;
  /** Unsettled amount they owe you, in base currency. */
  owed: number;
  /** Lifetime number of shared expenses with them. */
  count: number;
  lastDate: string;
}

export interface SharedTransactionItem {
  id: string;
  date: string;
  merchant: string;
  category: string;
  amount: number;
  currency: string;
  yourShare: number;
  splits: { key: string; name: string; share: number; settled: boolean; settledAt: string | null }[];
}

export interface SplitsSummary {
  people: PersonBalance[];
  totalOwed: number;
  transactions: SharedTransactionItem[];
}

export function personKey(name: string): string {
  return `contact:${name.trim().toLowerCase().replace(/\s+/g, " ")}`;
}

export async function getSplitsSummary(appUserId: string): Promise<SplitsSummary> {
  await connectToDatabase();
  const docs = await Transaction.find({
    user: new Types.ObjectId(appUserId),
    deleted: { $ne: true },
    "shared.isShared": true,
    // An expense later changed to a transfer is no longer something to pay back.
    type: "expense",
  })
    .sort({ date: -1 })
    .limit(300)
    .select("date merchant description category amount currency exchangeRate shared")
    .lean();

  const people = new Map<string, PersonBalance>();
  let totalOwed = 0;

  const transactions: SharedTransactionItem[] = docs.map((d) => {
    const splits = d.shared?.splits ?? [];
    for (const sp of splits) {
      const p = people.get(sp.userId) ?? {
        key: sp.userId,
        name: sp.name ?? sp.userId.replace(/^contact:/, ""),
        owed: 0,
        count: 0,
        lastDate: new Date(d.date).toISOString(),
      };
      p.count++;
      if (!sp.settled) {
        const base = sp.share * (d.exchangeRate || 1);
        p.owed += base;
        totalOwed += base;
      }
      people.set(sp.userId, p);
    }
    const others = splits.reduce((sum, sp) => sum + sp.share, 0);
    return {
      id: String(d._id),
      date: new Date(d.date).toISOString(),
      merchant: d.merchant || d.description || d.category,
      category: d.category,
      amount: d.amount,
      currency: d.currency,
      yourShare: Math.round((d.amount - others) * 100) / 100,
      splits: splits.map((sp) => ({
        key: sp.userId,
        name: sp.name ?? sp.userId.replace(/^contact:/, ""),
        share: sp.share,
        settled: !!sp.settled,
        settledAt: sp.settledAt ? new Date(sp.settledAt).toISOString() : null,
      })),
    };
  });

  return {
    people: [...people.values()]
      .map((p) => ({ ...p, owed: Math.round(p.owed * 100) / 100 }))
      .sort((a, b) => b.owed - a.owed || a.name.localeCompare(b.name)),
    totalOwed: Math.round(totalOwed * 100) / 100,
    transactions,
  };
}

/**
 * Saved phone numbers by person key. Kept out of `getSplitsSummary` on
 * purpose: the AI chat reads that, and numbers should never reach a model.
 */
export async function getContactPhones(appUserId: string): Promise<Record<string, string>> {
  await connectToDatabase();
  const docs = await SplitContact.find({ user: new Types.ObjectId(appUserId) }).select("key phone").lean();
  return Object.fromEntries(docs.map((d) => [d.key, d.phone]));
}

/** Distinct friend names used before — for autocomplete. */
export async function listSplitContacts(appUserId: string): Promise<string[]> {
  await connectToDatabase();
  const names = await Transaction.distinct("shared.splits.name", {
    user: new Types.ObjectId(appUserId),
    "shared.isShared": true,
  });
  return (names as string[]).filter(Boolean).sort((a, b) => a.localeCompare(b));
}
