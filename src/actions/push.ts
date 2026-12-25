"use server";

import { z } from "zod";
import { Types } from "mongoose";
import { requireUser } from "@/lib/auth/session";
import { connectToDatabase } from "@/lib/db/mongodb";
import { User } from "@/models/User";
import { isPushConfigured, sendPushToUser } from "@/lib/push/send";

export type PushActionResult = { ok: true; message?: string } | { ok: false; error: string };

const SubscriptionSchema = z.object({
  endpoint: z.string().url().max(2000),
  keys: z.object({ p256dh: z.string().min(1).max(500), auth: z.string().min(1).max(200) }),
  label: z.string().max(80).optional(),
});

const MAX_DEVICES = 10;

export async function savePushSubscriptionAction(input: unknown): Promise<PushActionResult> {
  const user = await requireUser();
  if (!isPushConfigured()) return { ok: false, error: "Push notifications aren't configured on the server." };
  const parsed = SubscriptionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid push subscription." };

  await connectToDatabase();
  const _id = new Types.ObjectId(user.appUserId);
  // Replace any existing entry for this device, keep the newest N devices.
  await User.updateOne({ _id }, { $pull: { pushSubscriptions: { endpoint: parsed.data.endpoint } } });
  await User.updateOne(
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
  const { sent } = await sendPushToUser(user.appUserId, "test", {
    title: "TrackFlow notifications are on 🎉",
    body: "You'll hear about budgets, upcoming bills, new subscriptions and Gmail imports here.",
    url: "/dashboard/settings",
    tag: "test",
  });
  return sent > 0
    ? { ok: true, message: `Sent to ${sent} device${sent === 1 ? "" : "s"}.` }
    : { ok: false, error: "No devices are subscribed yet." };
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
