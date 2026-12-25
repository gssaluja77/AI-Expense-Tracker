"use server";

import { revalidatePath } from "next/cache";
import { Types } from "mongoose";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Subscription } from "@/models/Subscription";
import { Transaction } from "@/models/Transaction";
import { addPeriod, detectSubscriptions } from "@/lib/subscriptions/detect";

export type SubscriptionActionResult = { ok: true; message?: string } | { ok: false; error: string };

export async function rescanSubscriptionsAction(): Promise<SubscriptionActionResult> {
  const user = await requireUser();
  const { created, updated } = await detectSubscriptions(user.appUserId, user.baseCurrency);
  revalidatePath("/dashboard", "layout");
  return {
    ok: true,
    message:
      created > 0
        ? `Found ${created} new subscription${created === 1 ? "" : "s"}.`
        : updated > 0
          ? "Subscriptions are up to date."
          : "No subscriptions found. If one is missing, set its category to Subscriptions on the Transactions page.",
  };
}

const UpdateSchema = z.object({
  id: z.string().refine((v) => Types.ObjectId.isValid(v)),
  status: z.enum(["active", "paused", "cancelled", "ignored"]).optional(),
  frequency: z.enum(["weekly", "monthly", "quarterly", "yearly"]).optional(),
  amount: z.number().positive().max(10_000_000).optional(),
  /** "" clears a custom link. */
  manageUrl: z
    .union([z.literal(""), z.string().trim().url().max(500).refine((u) => /^https?:\/\//i.test(u), "Use an http(s) link")])
    .optional(),
});

export async function updateSubscriptionAction(input: z.infer<typeof UpdateSchema>): Promise<SubscriptionActionResult> {
  const user = await requireUser();
  const parsed = UpdateSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.errors[0]?.message ?? "Invalid update." };
  const { id, ...changes } = parsed.data;

  await connectToDatabase();
  const sub = await Subscription.findOne({ _id: new Types.ObjectId(id), user: new Types.ObjectId(user.appUserId) });
  if (!sub) return { ok: false, error: "Subscription not found." };

  if (changes.status) sub.status = changes.status;
  if (changes.amount) sub.amount = changes.amount;
  if (changes.manageUrl !== undefined) sub.manageUrl = changes.manageUrl || undefined;
  if (changes.frequency) {
    sub.frequency = changes.frequency;
    sub.interval = 1;
    if (sub.lastChargedAt) sub.nextExpected = addPeriod(sub.lastChargedAt, changes.frequency);
  }
  if (changes.status === "ignored") {
    // Unlink so it no longer counts as recurring anywhere.
    await Transaction.updateMany({ subscription: sub._id }, { $unset: { subscription: 1 }, $set: { isRecurring: false } });
  } else if (changes.status || changes.frequency || changes.amount) {
    sub.userConfirmed = true;
  }
  await sub.save();
  revalidatePath("/dashboard", "layout");
  return { ok: true };
}
