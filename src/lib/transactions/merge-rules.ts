import type { TransactionListItem } from "@/lib/transactions/queries";

/**
 * Merging two records of the same payment (e.g. the bank's alert and the
 * shop's receipt). Pure rules, shared by the dialog and the Server Action.
 *
 * "keep" is the entry that stays, "other" the one that is removed. Where they
 * disagree on something important, the user picks; the rest is combined.
 */

export const MERGE_FIELDS = ["amount", "merchant", "category", "date"] as const;
export type MergeField = (typeof MERGE_FIELDS)[number];
export type MergeSide = "keep" | "other";
export type MergePicks = Record<MergeField, MergeSide>;

type Entry = Pick<
  TransactionListItem,
  "type" | "uncounted" | "amount" | "currency" | "merchant" | "category" | "date"
>;

/** Which way the money went, also for entries left out of the totals. */
export function directionOf(t: { type: string; uncounted?: { was: string } | null }): string {
  return t.uncounted?.was ?? t.type;
}

const day = (iso: string) => new Date(iso).toDateString();
const text = (v?: string) => v?.trim().toLowerCase() ?? "";
const noCategory = (c: string) => !text(c) || text(c) === "uncategorized";

/** `ask`: fields where both have a different answer. `picks`: where to start. */
export function planMerge(keep: Entry, other: Entry): { ask: MergeField[]; picks: MergePicks } {
  const picks: MergePicks = { amount: "keep", merchant: "keep", category: "keep", date: "keep" };
  const ask: MergeField[] = [];

  if (keep.amount !== other.amount || keep.currency !== other.currency) ask.push("amount");
  if (!text(keep.merchant)) picks.merchant = "other";
  else if (text(other.merchant) && text(keep.merchant) !== text(other.merchant)) ask.push("merchant");
  if (noCategory(keep.category)) picks.category = "other";
  else if (!noCategory(other.category) && text(keep.category) !== text(other.category)) ask.push("category");
  if (day(keep.date) !== day(other.date)) ask.push("date");

  return { ask, picks };
}

/** Most likely twin first: closest amount, then closest date. */
export function rankMergeCandidates<T extends { baseAmount: number; date: string }>(target: T, list: T[]): T[] {
  const gap = (t: T) => Math.abs(t.baseAmount - target.baseAmount) / Math.max(target.baseAmount, 0.01);
  const days = (t: T) => Math.abs(Date.parse(t.date) - Date.parse(target.date)) / 86_400_000;
  return [...list].sort((a, b) => gap(a) - gap(b) || days(a) - days(b));
}
