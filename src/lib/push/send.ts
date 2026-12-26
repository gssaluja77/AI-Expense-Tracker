import "server-only";
import webpush from "web-push";
import { Types } from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import { readVapidConfig, type VapidConfig } from "@/lib/push/keys";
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

let config: VapidConfig | null = null;

function vapid(): VapidConfig {
  config ??= readVapidConfig({
    publicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
    privateKey: process.env.VAPID_PRIVATE_KEY,
    subject: process.env.VAPID_SUBJECT,
  });
  if (!config.ok) console.warn("[push]", config.reason);
  return config;
}

export function isPushConfigured(): boolean {
  return vapid().ok;
}

/** Why push can't work, in words for the settings page. Null when it's fine. */
export function pushConfigProblem(): string | null {
  const c = vapid();
  return c.ok ? null : c.reason;
}

export interface PushResult {
  sent: number;
  /** Devices the user has registered. */
  devices: number;
  /** Answers from push services for devices that didn't get it. */
  failures: { status?: number; reason: string }[];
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
): Promise<PushResult> {
  const keys = vapid();
  if (!keys.ok) return { sent: 0, devices: 0, failures: [{ reason: keys.reason }] };
  await connectToDatabase();
  const user = await User.findById(new Types.ObjectId(appUserId)).select("pushSubscriptions preferences").lean();
  const devices = user?.pushSubscriptions?.length ?? 0;
  if (!user || !devices) return { sent: 0, devices: 0, failures: [] };

  const pref = PREF_FOR_KIND[kind];
  if (pref && user.preferences?.[pref] === false) return { sent: 0, devices, failures: [] };

  const body = JSON.stringify({ ...payload, url: payload.url ?? "/dashboard", tag: payload.tag ?? kind });
  const dead: string[] = [];
  const failures: PushResult["failures"] = [];
  let sent = 0;

  await Promise.all(
    user.pushSubscriptions.map(async (sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } },
          body,
          {
            TTL: 60 * 60 * 24,
            urgency: kind === "budget" || kind === "test" ? "high" : "normal",
            vapidDetails: { subject: keys.subject, publicKey: keys.publicKey, privateKey: keys.privateKey },
          }
        );
        sent++;
      } catch (err) {
        const { statusCode: status, body: answer } = err as { statusCode?: number; body?: string };
        const reason = (answer || (err as Error).message || "unknown").slice(0, 160);
        failures.push({ status, reason });
        if (status === 404 || status === 410) dead.push(sub.endpoint);
        else console.warn("[push] send failed", new URL(sub.endpoint).host, status, reason);
      }
    })
  );

  if (dead.length) {
    await User.updateOne({ _id: user._id }, { $pull: { pushSubscriptions: { endpoint: { $in: dead } } } });
  }
  return { sent, devices, failures };
}
