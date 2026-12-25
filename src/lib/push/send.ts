import "server-only";
import webpush from "web-push";
import { Types } from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import { User, type IUser } from "@/models/User";

/**
 * Web Push (VAPID) sender, built on the open-source `web-push` library.
 * Works on Android/desktop browsers and on iOS 16.4+ once the PWA is added
 * to the Home Screen. No paid push service is involved: browsers deliver
 * through their vendor's free push endpoint.
 *
 * Keys: `npx web-push generate-vapid-keys`, then set
 *   NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:…)
 */

export type NotificationKind =
  | "budget"
  | "subscription"
  | "bill"
  | "email-import"
  | "test";

const PREF_FOR_KIND: Record<NotificationKind, keyof IUser["preferences"] | null> = {
  budget: "notifyOnBudgetExceeded",
  subscription: "notifyOnSubscriptionDetected",
  bill: "notifyOnPredictedBill",
  "email-import": "notifyOnEmailImport",
  test: null,
};

export interface PushPayload {
  title: string;
  body: string;
  /** Opened when the notification is tapped. */
  url?: string;
  /** Same tag replaces an older notification instead of stacking. */
  tag?: string;
}

let configured: boolean | null = null;

export function isPushConfigured(): boolean {
  if (configured !== null) return configured;
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return (configured = false);
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:admin@example.com", pub, priv);
  return (configured = true);
}

/**
 * Send a notification to every device the user enabled. Silently does
 * nothing if push isn't configured, the user has no devices, or the
 * matching preference toggle is off. Expired devices are pruned.
 */
export async function sendPushToUser(
  appUserId: string,
  kind: NotificationKind,
  payload: PushPayload
): Promise<{ sent: number }> {
  if (!isPushConfigured()) return { sent: 0 };
  await connectToDatabase();
  const user = await User.findById(new Types.ObjectId(appUserId)).select("pushSubscriptions preferences").lean();
  if (!user?.pushSubscriptions?.length) return { sent: 0 };

  const pref = PREF_FOR_KIND[kind];
  if (pref && user.preferences?.[pref] === false) return { sent: 0 };

  const body = JSON.stringify({ ...payload, url: payload.url ?? "/dashboard", tag: payload.tag ?? kind });
  const dead: string[] = [];
  let sent = 0;

  await Promise.all(
    user.pushSubscriptions.map(async (sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } },
          body,
          { TTL: 60 * 60 * 24, urgency: kind === "budget" ? "high" : "normal" }
        );
        sent++;
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) dead.push(sub.endpoint);
        else console.warn("[push] send failed", status, (err as Error).message?.slice(0, 160));
      }
    })
  );

  if (dead.length) {
    await User.updateOne({ _id: user._id }, { $pull: { pushSubscriptions: { endpoint: { $in: dead } } } });
  }
  return { sent };
}
