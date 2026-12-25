import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { syncDueConnections } from "@/lib/gmail/sync";
import { sendBillReminders } from "@/lib/notifications/bill-reminders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * `GET /api/cron/sync` — the app's background job:
 *   1. syncs every connected Gmail inbox that is due, then
 *   2. sends push reminders for bills/subscriptions due in the next 3 days.
 *
 * Auth: `Authorization: Bearer $CRON_SECRET`. Vercel Cron sends this header
 * automatically when CRON_SECRET is set; the GitHub Actions workflow in
 * `.github/workflows/background-sync.yml` sends it too (free, every 30 min).
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "CRON_SECRET is not configured." }, { status: 503 });
  }
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const gmail = await syncDueConnections({ timeBudgetMs: 45_000, minIntervalMin: 10 });
  const reminders = await sendBillReminders(3).catch((err) => {
    console.error("[cron] bill reminders failed", err);
    return { reminded: 0 };
  });
  return NextResponse.json({ ok: true, gmail, reminders });
}
