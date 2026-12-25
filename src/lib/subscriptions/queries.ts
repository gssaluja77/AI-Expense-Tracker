import "server-only";
import { Types } from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Subscription } from "@/models/Subscription";
import { addPeriod, monthlyEquivalent } from "@/lib/subscriptions/detect";
import { manageLinkFor, type ManageLinkSource } from "@/lib/subscriptions/manage-links";

export interface SubscriptionItem {
  id: string;
  merchant: string;
  category: string;
  amount: number;
  currency: string;
  frequency: "weekly" | "monthly" | "quarterly" | "yearly" | "custom";
  monthlyCost: number;
  lastChargedAt: string | null;
  nextExpected: string | null;
  occurrences: number;
  confidence: number;
  status: "active" | "paused" | "cancelled" | "ignored";
  userConfirmed: boolean;
  /** Next charge is >10 days late — maybe it was cancelled. */
  overdue: boolean;
  manageUrl: string;
  manageUrlSource: ManageLinkSource;
}

export interface SubscriptionsSummary {
  items: SubscriptionItem[];
  monthlyTotal: number;
  yearlyTotal: number;
  activeCount: number;
}

export async function getSubscriptions(appUserId: string): Promise<SubscriptionsSummary> {
  await connectToDatabase();
  const docs = await Subscription.find({
    user: new Types.ObjectId(appUserId),
    status: { $ne: "ignored" },
  })
    .sort({ nextExpected: 1 })
    .lean();

  const now = Date.now();
  const items: SubscriptionItem[] = docs.map((d) => {
    // Roll a stale "next" date forward so upcoming lists stay useful.
    let next = d.nextExpected ? new Date(d.nextExpected) : null;
    const overdue = Boolean(next && now - next.getTime() > 10 * 86_400_000);
    if (next && !overdue) {
      while (next.getTime() < now - 86_400_000) next = addPeriod(next, d.frequency, d.interval);
    }
    return {
      id: String(d._id),
      merchant: d.merchant,
      category: d.category ?? "Subscriptions",
      amount: d.amount,
      currency: d.currency,
      frequency: d.frequency,
      monthlyCost: Math.round(monthlyEquivalent(d.amount, d.frequency, d.interval) * 100) / 100,
      lastChargedAt: d.lastChargedAt?.toISOString() ?? null,
      nextExpected: next?.toISOString() ?? null,
      occurrences: d.occurrences,
      confidence: d.confidence,
      status: d.status,
      userConfirmed: d.userConfirmed,
      overdue,
      ...(() => {
        const link = manageLinkFor(d.merchant, d.currency, d.manageUrl);
        return { manageUrl: link.url, manageUrlSource: link.source };
      })(),
    };
  });

  const active = items.filter((i) => i.status === "active");
  const monthlyTotal = active.reduce((s, i) => s + i.monthlyCost, 0);
  return {
    items,
    monthlyTotal: Math.round(monthlyTotal * 100) / 100,
    yearlyTotal: Math.round(monthlyTotal * 12 * 100) / 100,
    activeCount: active.length,
  };
}

export interface UpcomingBill {
  id: string;
  merchant: string;
  amount: number;
  currency: string;
  dueDate: string;
  daysUntil: number;
}

export async function getUpcomingBills(appUserId: string, withinDays = 14): Promise<UpcomingBill[]> {
  const { items } = await getSubscriptions(appUserId);
  const now = Date.now();
  return items
    .filter((i) => i.status === "active" && !i.overdue && i.nextExpected)
    .map((i) => ({
      id: i.id,
      merchant: i.merchant,
      amount: i.amount,
      currency: i.currency,
      dueDate: i.nextExpected!,
      daysUntil: Math.max(0, Math.ceil((new Date(i.nextExpected!).getTime() - now) / 86_400_000)),
    }))
    .filter((b) => b.daysUntil <= withinDays)
    .sort((a, b) => a.daysUntil - b.daysUntil);
}
