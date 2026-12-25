import "server-only";
import { after } from "next/server";
import { Types } from "mongoose";
import { EmailConnection, type IEmailConnection } from "@/models/EmailConnection";
import { claimSync, renewClaim, syncConnection } from "@/lib/gmail/sync";

/** Serverless functions are killed at 60s; a normal server can finish the job. */
const TOTAL_BUDGET_MS = process.env.VERCEL ? 45_000 : 10 * 60_000;
const MIN_PASS_MS = 10_000;

/**
 * Sync after the response is sent, so the user can keep using the app. The
 * lock is taken before returning, so the very next page render already says
 * "syncing". Returns false when a sync is already running.
 */
export async function startBackgroundSync(connectionId: string): Promise<boolean> {
  const claimed = await claimSync(connectionId);
  if (!claimed) return false;
  continueInBackground(claimed);
  return true;
}

/** Same, for callers that already hold the lock. */
export function continueInBackground(claimed: IEmailConnection) {
  after(() => drain(claimed));
}

/** Run passes until the inbox is caught up, the AI quota or the time runs out. */
async function drain(first: IEmailConnection): Promise<void> {
  const id = String(first._id);
  const deadline = Date.now() + TOTAL_BUDGET_MS;
  let claimed: IEmailConnection | null = first;
  try {
    while (claimed) {
      const remaining = deadline - Date.now();
      if (remaining < MIN_PASS_MS) break;
      const result = await syncConnection(id, {
        claimed,
        holdLock: true,
        timeBudgetMs: Math.min(45_000, remaining),
      });
      // Not continuing means syncConnection already released the lock.
      if (!result.lockHeld) return;
      claimed = await renewClaim(id);
    }
  } catch (err) {
    console.error("[gmail] background sync failed", err);
  }
  await EmailConnection.updateOne({ _id: new Types.ObjectId(id) }, { $unset: { syncLockedUntil: 1 } }).catch(
    () => undefined // the lock expires by itself
  );
}
