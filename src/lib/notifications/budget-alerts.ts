import "server-only";
import { Types } from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Budget } from "@/models/Budget";
import { Transaction } from "@/models/Transaction";
import { getCurrentPeriodWindow } from "@/lib/budgets/period";
import { sendPushToUser } from "@/lib/push/send";
import { formatCurrency } from "@/lib/utils/format";

/**
 * After expenses are added, check the budgets for the affected categories
 * and push an alert when one crosses its alert threshold (default 80%) or
 * its limit. Each level alerts once per budget period.
 */
export async function checkBudgetAlerts(appUserId: string, categories: string[]): Promise<void> {
  const unique = [...new Set(categories.filter(Boolean))];
  if (!unique.length) return;
  try {
    await connectToDatabase();
    const user = new Types.ObjectId(appUserId);
    const budgets = await Budget.find({ user, archived: { $ne: true }, category: { $in: unique } });

    for (const b of budgets) {
      const win = getCurrentPeriodWindow(b.period, b.startDate, b.endDate);
      const [agg] = await Transaction.aggregate<{ total: number }>([
        {
          $match: {
            user,
            type: "expense",
            deleted: { $ne: true },
            category: b.category,
            date: { $gte: win.start, $lte: win.end },
          },
        },
        { $group: { _id: null, total: { $sum: "$baseAmount" } } },
      ]);
      const spent = agg?.total ?? 0;
      if (b.limit <= 0) continue;
      const ratio = spent / b.limit;
      const level = ratio >= 1 ? "exceeded" : ratio >= b.alertThreshold ? "threshold" : null;
      if (!level) continue;

      const samePeriod = b.alertedPeriodStart?.getTime() === win.start.getTime();
      if (samePeriod && (b.alertedLevel === "exceeded" || b.alertedLevel === level)) continue;

      const money = (n: number) => formatCurrency(n, b.currency || "INR");
      await sendPushToUser(appUserId, "budget", {
        title: level === "exceeded" ? `Over budget: ${b.name}` : `${Math.round(ratio * 100)}% of ${b.name} used`,
        body:
          level === "exceeded"
            ? `You've spent ${money(spent)} of ${money(b.limit)} (${win.label}).`
            : `${money(Math.max(0, b.limit - spent))} left of ${money(b.limit)} for ${win.label}.`,
        url: "/dashboard/budgets",
        tag: `budget-${b._id}`,
      });
      b.alertedPeriodStart = win.start;
      b.alertedLevel = level;
      await b.save();
    }
  } catch (err) {
    console.error("[notifications] budget alert check failed", err);
  }
}
