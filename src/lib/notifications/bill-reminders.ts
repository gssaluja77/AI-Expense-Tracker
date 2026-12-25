import "server-only";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Subscription } from "@/models/Subscription";
import { User } from "@/models/User";
import { addPeriod } from "@/lib/subscriptions/detect";
import { sendPushToUser, isPushConfigured } from "@/lib/push/send";
import { formatCurrency } from "@/lib/utils/format";

const DAY = 86_400_000;

function localHour(timeZone: string): number {
  try {
    return Number(new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hourCycle: "h23" }).format(new Date()));
  } catch {
    return new Date().getUTCHours();
  }
}

/**
 * Push a reminder for active subscriptions expected in the next `withinDays`
 * days. One reminder per expected charge; only sent between 08:00 and 21:59
 * in the user's own time zone, so the frequent cron never pings at night.
 */
export async function sendBillReminders(withinDays = 3): Promise<{ reminded: number }> {
  if (!isPushConfigured()) return { reminded: 0 };
  await connectToDatabase();

  const now = Date.now();
  const subs = await Subscription.find({
    status: "active",
    nextExpected: { $exists: true, $lte: new Date(now + withinDays * DAY) },
  }).lean();
  if (!subs.length) return { reminded: 0 };

  const userIds = [...new Set(subs.map((s) => String(s.user)))];
  const users = await User.find({ _id: { $in: userIds }, "pushSubscriptions.0": { $exists: true } })
    .select("_id timeZone")
    .lean();
  const tzById = new Map(users.map((u) => [String(u._id), u.timeZone || "Asia/Kolkata"]));

  let reminded = 0;
  for (const s of subs) {
    const tz = tzById.get(String(s.user));
    if (!tz) continue; // no devices
    const hour = localHour(tz);
    if (hour < 8 || hour > 21) continue;

    // Roll stale dates forward the same way the UI does; skip long-overdue ones.
    let next = new Date(s.nextExpected!);
    if (now - next.getTime() > 10 * DAY) continue;
    while (next.getTime() < now - DAY) next = addPeriod(next, s.frequency, s.interval);
    const days = Math.ceil((next.getTime() - now) / DAY);
    if (days < 0 || days > withinDays) continue;
    if (s.remindedFor && Math.abs(s.remindedFor.getTime() - next.getTime()) < DAY) continue;

    const when = days <= 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
    await sendPushToUser(String(s.user), "bill", {
      title: `${s.merchant} renews ${when}`,
      body: `Expected charge: ${formatCurrency(s.amount, s.currency)}. Cancel or change it before then if you don't need it.`,
      url: "/dashboard/subscriptions",
      tag: `bill-${s._id}`,
    });
    await Subscription.updateOne({ _id: s._id }, { $set: { remindedFor: next } });
    reminded++;
  }
  return { reminded };
}
