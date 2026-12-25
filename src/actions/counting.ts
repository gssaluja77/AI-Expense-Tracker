"use server";

import { revalidatePath } from "next/cache";
import { Types } from "mongoose";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { connectToDatabase } from "@/lib/db/mongodb";
import { CountingRule } from "@/models/CountingRule";
import { Transaction } from "@/models/Transaction";
import { ruleMatches } from "@/lib/counting/rules";
import { saveCountingRule } from "@/lib/counting/store";
import { detectSubscriptions } from "@/lib/subscriptions/detect";
import { invalidateUserDashboardCaches } from "@/lib/transactions/persist";

export type CountingActionResult = { ok: true; changed: number } | { ok: false; error: string };

const Input = z.object({
  transactionId: z.string().refine((v) => Types.ObjectId.isValid(v)),
  counted: z.boolean(),
  /** Also everything like it, now and in future. */
  similar: z.boolean(),
});

/** Leave an entry out of every total (or put it back). It stays in the history. */
export async function setCountedAction(input: z.infer<typeof Input>): Promise<CountingActionResult> {
  const user = await requireUser();
  const parsed = Input.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const { transactionId, counted, similar } = parsed.data;

  await connectToDatabase();
  const owner = new Types.ObjectId(user.appUserId);
  const tx = await Transaction.findOne({ _id: new Types.ObjectId(transactionId), user: owner, deleted: { $ne: true } })
    .select("type uncounted merchant external shared")
    .lean();
  if (!tx) return { ok: false, error: "Transaction not found." };
  const realType = tx.type === "transfer" ? tx.uncounted?.was : tx.type;
  if (!realType) return { ok: false, error: "Edit this transfer and change its type to count it." };
  if (!counted && tx.shared?.isShared) return { ok: false, error: "Remove the split on this expense first." };

  const ids = new Set([String(tx._id)]);
  if (similar) {
    const rule = await saveCountingRule(
      user.appUserId,
      { merchant: tx.merchant, from: tx.external?.from, type: realType },
      counted
    );
    if (!rule) return { ok: false, error: "This entry has no merchant name, so there's nothing to recognise similar ones by." };
    const candidates = await Transaction.find({
      user: owner,
      deleted: { $ne: true },
      "shared.isShared": { $ne: true },
      ...(counted ? { type: "transfer", "uncounted.was": realType } : { type: realType }),
    })
      .select("merchant external")
      .lean();
    for (const c of candidates) {
      if (ruleMatches(rule, { type: realType, merchant: c.merchant, from: c.external?.from })) ids.add(String(c._id));
    }
  }

  const filter = { user: owner, _id: { $in: [...ids].map((id) => new Types.ObjectId(id)) } };
  const res = counted
    ? await Transaction.updateMany(filter, { $set: { type: realType }, $unset: { uncounted: 1 } })
    : await Transaction.updateMany(filter, {
        $set: { type: "transfer", uncounted: { was: realType }, isRecurring: false },
        $unset: { subscription: 1 },
      });

  await invalidateUserDashboardCaches(user.appUserId);
  await detectSubscriptions(user.appUserId, user.baseCurrency).catch(() => undefined);
  revalidatePath("/dashboard", "layout");
  return { ok: true, changed: res.modifiedCount };
}

/** Forget an answer. Entries it already changed stay as they are. */
export async function deleteCountingRuleAction(id: string): Promise<{ ok: boolean }> {
  const user = await requireUser();
  if (!Types.ObjectId.isValid(id)) return { ok: false };
  await connectToDatabase();
  await CountingRule.deleteOne({ _id: new Types.ObjectId(id), user: new Types.ObjectId(user.appUserId) });
  revalidatePath("/dashboard/settings");
  return { ok: true };
}
