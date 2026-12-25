import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getInboxPulse, scheduleBackgroundSyncIfStale } from "@/lib/gmail/queries";

export const dynamic = "force-dynamic";

/** Emails waiting for review, and whether a sync is running. Polled by the banner. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // The layout does this on full page loads only; this covers an app left open.
  await scheduleBackgroundSyncIfStale(user.appUserId);
  const pulse = await getInboxPulse(user.appUserId);
  return NextResponse.json(pulse, { headers: { "Cache-Control": "no-store" } });
}
