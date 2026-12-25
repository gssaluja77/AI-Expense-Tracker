import "server-only";
import { Types } from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Transaction } from "@/models/Transaction";
import { Subscription, type ISubscription } from "@/models/Subscription";
import { sendPushToUser } from "@/lib/push/send";
import { formatCurrency } from "@/lib/utils/format";
import { knownService, subscriptionSignal } from "@/lib/subscriptions/signals";

/**
 * Smart Subscription detection.
 *
 * Purely deterministic (no AI): groups the user's expenses by normalised
 * merchant, keeps charges with a similar amount, and looks for a regular
 * cadence between them. A single charge also counts when something about it
 * says "subscription" (see signals.ts). Runs whenever an expense is saved,
 * edited, deleted or imported, and when the Subscriptions page opens.
 *
 * Re-running is cheap and idempotent: existing subscriptions are updated in
 * place, and a status the user chose (paused / cancelled) is never overridden.
 */

type Frequency = ISubscription["frequency"];

const DAY = 86_400_000;
const LOOKBACK_DAYS = 400;

const CADENCES: Array<{ frequency: Exclude<Frequency, "custom">; days: number; tolerance: number; minCount: number }> = [
  { frequency: "weekly", days: 7, tolerance: 2, minCount: 3 },
  { frequency: "monthly", days: 30.4, tolerance: 5, minCount: 2 },
  { frequency: "quarterly", days: 91, tolerance: 10, minCount: 2 },
  { frequency: "yearly", days: 365, tolerance: 20, minCount: 2 },
];

export function merchantKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\.(com|in|net|io|co|org)\b/g, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\b(pvt|ltd|limited|inc|llc|india|payments?|subscriptions?|services?|online|digital|technologies|www|the)\b/g, " ")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .join(" ");
}

export function monthlyEquivalent(amount: number, frequency: Frequency, interval = 1): number {
  const perMonth: Record<Frequency, number> = {
    weekly: 52 / 12,
    monthly: 1,
    quarterly: 1 / 3,
    yearly: 1 / 12,
    custom: 1,
  };
  return (amount * perMonth[frequency]) / Math.max(1, interval);
}

export function addPeriod(date: Date, frequency: Frequency, interval = 1): Date {
  const d = new Date(date);
  switch (frequency) {
    case "weekly":
      d.setDate(d.getDate() + 7 * interval);
      break;
    case "quarterly":
      d.setMonth(d.getMonth() + 3 * interval);
      break;
    case "yearly":
      d.setFullYear(d.getFullYear() + interval);
      break;
    default:
      d.setMonth(d.getMonth() + interval);
  }
  return d;
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

interface TxLite {
  _id: Types.ObjectId;
  date: Date;
  baseAmount: number;
  merchant?: string;
  description?: string;
  tags?: string[];
  category?: string;
  isRecurring?: boolean;
  recurrence?: { frequency?: string; interval?: number };
}

export interface DetectionSummary {
  created: number;
  updated: number;
}

export async function detectSubscriptions(appUserId: string, baseCurrency: string): Promise<DetectionSummary> {
  await connectToDatabase();
  const user = new Types.ObjectId(appUserId);
  const since = new Date(Date.now() - LOOKBACK_DAYS * DAY);

  const txs = await Transaction.find({
    user,
    deleted: { $ne: true },
    type: "expense",
    date: { $gte: since },
  })
    .select("_id date baseAmount merchant description tags category isRecurring recurrence")
    .sort({ date: 1 })
    .lean<TxLite[]>();

  const groups = new Map<string, TxLite[]>();
  for (const tx of txs) {
    // Without a merchant, only group charges that look like a subscription.
    if (!tx.merchant && !subscriptionSignal(tx)) continue;
    const key = merchantKey(displayName(tx));
    if (!key) continue;
    const list = groups.get(key) ?? [];
    list.push(tx);
    groups.set(key, list);
  }

  const summary: DetectionSummary = { created: 0, updated: 0 };
  const createdLabels: string[] = [];
  const foundKeys: string[] = [];

  for (const [key, list] of groups) {
    const candidate = analyse(list);
    if (!candidate) continue;
    foundKeys.push(key);

    const latest = candidate.matches[candidate.matches.length - 1];
    const amounts = candidate.matches.map((t) => t.baseAmount);
    const avg = amounts.reduce((a, b) => a + b, 0) / amounts.length;
    const variance = amounts.reduce((a, b) => a + (b - avg) ** 2, 0) / amounts.length;

    const fields = {
      merchant: displayName(latest),
      category: latest.category ?? "Subscriptions",
      amount: Math.round(latest.baseAmount * 100) / 100,
      currency: baseCurrency,
      frequency: candidate.frequency as Frequency,
      interval: 1,
      lastChargedAt: latest.date,
      nextExpected: addPeriod(latest.date, candidate.frequency),
      averageAmount: Math.round(avg * 100) / 100,
      variance: Math.round(variance * 100) / 100,
      occurrences: candidate.matches.length,
      confidence: candidate.confidence,
    };

    const existing = await Subscription.findOne({ user, merchantKey: key });
    if (existing?.status === "ignored") continue;
    let subId: Types.ObjectId;
    if (existing) {
      // Keep the user's frequency choice once they've confirmed it.
      if (existing.userConfirmed) {
        fields.frequency = existing.frequency;
        fields.nextExpected = addPeriod(latest.date, existing.frequency, existing.interval);
      }
      await Subscription.updateOne({ _id: existing._id }, { $set: fields });
      subId = existing._id;
      summary.updated++;
    } else {
      // Two scans can run at once (page load + a save): the other one won.
      const doc = await Subscription.create({
        user,
        merchantKey: key,
        ...fields,
        firstDetectedAt: new Date(),
        status: "active",
        detectedFrom: candidate.fromEmail && candidate.matches.length === 1 ? "email" : "history",
        aiGenerated: false,
      }).catch((err: { code?: number }) => {
        if (err.code === 11000) return null;
        throw err;
      });
      if (!doc) continue;
      subId = doc._id;
      summary.created++;
      createdLabels.push(`${fields.merchant} (${formatCurrency(fields.amount, baseCurrency)} ${fields.frequency})`);
    }

    await Transaction.updateMany(
      // Only rows that need it, so a scan without news doesn't touch `updatedAt`.
      {
        _id: { $in: candidate.matches.map((t) => t._id) },
        $or: [{ subscription: { $ne: subId } }, { isRecurring: { $ne: true } }],
      },
      { $set: { subscription: subId, isRecurring: true } }
    );
  }

  await removeUnsupported(user, since, foundKeys);

  if (createdLabels.length) {
    // One notification per scan, even if the first Gmail import finds many.
    await sendPushToUser(appUserId, "subscription", {
      title:
        createdLabels.length === 1
          ? `New subscription detected`
          : `${createdLabels.length} subscriptions detected`,
      body: `${createdLabels.slice(0, 3).join(", ")}${createdLabels.length > 3 ? "…" : ""}. Review them, or mark any as “not a subscription”.`,
      url: "/dashboard/subscriptions",
      tag: "subscriptions-detected",
    }).catch(() => undefined);
  }

  return summary;
}

/** Known services get one name, so "NETFLIX.COM" and "Netflix India" match. */
function displayName(tx: TxLite): string {
  return knownService(tx) ?? (tx.merchant || tx.description || "").trim().slice(0, 60);
}

/**
 * Drop auto-detected entries whose charges were deleted or edited so they no
 * longer look like a subscription. Anything the user touched is kept.
 */
async function removeUnsupported(user: Types.ObjectId, since: Date, foundKeys: string[]) {
  const stale = await Subscription.find({
    user,
    status: "active",
    userConfirmed: { $ne: true },
    manageUrl: { $exists: false },
    detectedFrom: { $in: ["history", "email"] },
    lastChargedAt: { $gte: since },
    merchantKey: { $nin: foundKeys },
  }).distinct("_id");
  if (!stale.length) return;
  await Transaction.updateMany(
    { user, subscription: { $in: stale } },
    { $unset: { subscription: 1 }, $set: { isRecurring: false } }
  );
  await Subscription.deleteMany({ _id: { $in: stale } });
}

function analyse(list: TxLite[]):
  | { frequency: Exclude<Frequency, "custom">; matches: TxLite[]; confidence: number; fromEmail: boolean }
  | null {
  // Prefer a rhythm across all charges from the merchant; otherwise look only at
  // the ones that say "subscription" (one shop can sell both kinds of thing).
  const signalled = list.filter((t) => subscriptionSignal(t));
  const hasSignal = signalled.length > 0;
  const fromEmail = list.some((t) => t.isRecurring && t.recurrence?.frequency);

  const regular = findCadence(list) ?? findCadence(signalled);
  if (regular) {
    const base = Math.min(0.95, 0.45 + 0.12 * regular.matches.length);
    const confidence = Math.min(0.99, base * regular.consistent + (hasSignal ? 0.15 : 0));
    return { frequency: regular.frequency, matches: regular.matches, confidence: round2(confidence), fromEmail };
  }

  if (hasSignal) {
    const latest = signalled[signalled.length - 1];
    const signal = subscriptionSignal(latest)!;
    // Below 0.7 the page marks it "Possible": one charge can't prove a cycle.
    return {
      frequency: signal.frequency,
      matches: similarTo(latest, signalled),
      confidence: signal.frequencyKnown ? 0.65 : 0.5,
      fromEmail,
    };
  }
  return null;
}

/**
 * Charges within 20% of the reference amount (price changes happen, but a
 * one-off big order from the same shop is not the subscription), with
 * same-day duplicates collapsed.
 */
function similarTo(latest: TxLite, list: TxLite[]): TxLite[] {
  const similar = list.filter((t) => Math.abs(t.baseAmount - latest.baseAmount) <= latest.baseAmount * 0.2);
  return similar.filter((t, i) => i === 0 || t.date.getTime() - similar[i - 1].date.getTime() > DAY / 2);
}

function findCadence(list: TxLite[]) {
  if (list.length < 2) return null;
  const matches = similarTo(list[list.length - 1], list);
  if (matches.length < 2) return null;
  const intervals = matches.slice(1).map((t, i) => (t.date.getTime() - matches[i].date.getTime()) / DAY);
  const med = median(intervals);
  const cadence = CADENCES.find((c) => Math.abs(med - c.days) <= c.tolerance);
  if (!cadence || matches.length < cadence.minCount) return null;
  const consistent =
    intervals.filter((d) => Math.abs(d - cadence.days) <= cadence.tolerance).length / intervals.length;
  return consistent >= 0.6 ? { frequency: cadence.frequency, matches, consistent } : null;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
