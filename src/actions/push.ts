"use server";

import { z } from "zod";
import { Types } from "mongoose";
import { requireUser } from "@/lib/auth/session";
import { connectToDatabase } from "@/lib/db/mongodb";
import { User } from "@/models/User";
import { pushConfigProblem, sendPushToUser } from "@/lib/push/send";

export type PushActionResult = { ok: true; message?: string } | { ok: false; error: string; /** Registering this device again may fix it. */ resubscribe?: boolean };

const SubscriptionSchema = z.object({
  endpoint: z.string().url().max(2000),
  keys: z.object({ p256dh: z.string().min(1).max(500), auth: z.string().min(1).max(200) }),
  label: z.string().max(80).optional(),
});

const MAX_DEVICES = 10;

export async function savePushSubscriptionAction(input: unknown): Promise<PushActionResult> {
  const user = await requireUser();
  const problem = pushConfigProblem();
  if (problem) return { ok: false, error: problem };
  const parsed = SubscriptionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid push subscription." };

  await connectToDatabase();
  const _id = new Types.ObjectId(user.appUserId);
  // Already known: refresh it in place, so "added on" stays true.
  const { endpoint, keys, label } = parsed.data;
  const known = await User.updateOne(
    { _id, "pushSubscriptions.endpoint": endpoint },
    { $set: { "pushSubscriptions.$.keys": keys, ...(label ? { "pushSubscriptions.$.label": label } : {}) } }
  );
  if (known.matchedCount) return { ok: true };

  // New device. Keep the newest N.
  const saved = await User.updateOne(
    { _id },
    {
      $push: {
        pushSubscriptions: {
          $each: [{ ...parsed.data, createdAt: new Date() }],
          $slice: -MAX_DEVICES,
        },
      },
    }
  );
  if (!saved.matchedCount) return { ok: false, error: "Your account wasn't found. Sign out and in again." };
  return { ok: true };
}

export async function removePushSubscriptionAction(endpoint: string): Promise<PushActionResult> {
  const user = await requireUser();
  await connectToDatabase();
  await User.updateOne(
    { _id: new Types.ObjectId(user.appUserId) },
    { $pull: { pushSubscriptions: { endpoint } } }
  );
  return { ok: true };
}

export async function sendTestPushAction(): Promise<PushActionResult> {
  const user = await requireUser();
  const { sent, devices, failures } = await sendPushToUser(user.appUserId, "test", {
    title: "TrackFlow notifications are on 🎉",
    body: "You'll hear about budgets, upcoming bills, new subscriptions and Gmail imports here.",
    url: "/dashboard/settings",
    tag: "test",
  });
  if (sent > 0) return { ok: true, message: `Sent to ${sent} device${sent === 1 ? "" : "s"}.` };

  const problem = pushConfigProblem();
  if (problem) return { ok: false, error: problem };
  if (!devices) return { ok: false, resubscribe: true, error: "This device isn't registered on the server." };
  // The device subscribed with other keys, or its subscription has expired.
  const stale = failures.some((f) => [400, 401, 403, 404, 410].includes(f.status ?? 0));
  const { status, reason } = failures[0] ?? { reason: "no answer" };
  return {
    ok: false,
    resubscribe: stale,
    error: `The notification service refused it (${status ?? "no status"}: ${reason}).`,
  };
}

export async function listPushDevicesAction(): Promise<{ endpoint: string; label?: string; createdAt: string }[]> {
  const user = await requireUser();
  await connectToDatabase();
  const doc = await User.findById(new Types.ObjectId(user.appUserId)).select("pushSubscriptions").lean();
  return (doc?.pushSubscriptions ?? []).map((s) => ({
    endpoint: s.endpoint,
    label: s.label,
    createdAt: new Date(s.createdAt).toISOString(),
  }));
}
