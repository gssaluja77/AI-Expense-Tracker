"use server";

import { revalidatePath } from "next/cache";
import { Types } from "mongoose";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Transaction } from "@/models/Transaction";
import { SplitContact } from "@/models/SplitContact";
import { normalizePhone } from "@/lib/splits/reminder";
import { personKey } from "@/lib/splits/queries";
import { invalidateUserDashboardCaches } from "@/lib/transactions/persist";

export type SplitActionResult = { ok: true } | { ok: false; error: string };

const SplitInput = z.object({
  transactionId: z.string().refine((v) => Types.ObjectId.isValid(v), "Invalid transaction."),
  splits: z
    .array(
      z.object({
        name: z.string().trim().min(1, "Every person needs a name.").max(60),
        share: z.number().positive("Shares must be more than 0.").max(1_000_000_000),
      })
    )
    .max(20, "At most 20 people per expense."),
});

function refresh(appUserId: string) {
  revalidatePath("/dashboard", "layout");
  return invalidateUserDashboardCaches(appUserId);
}

function recomputeTotal(splits: { share: number; settled: boolean }[]) {
  return Math.round(splits.filter((s) => !s.settled).reduce((a, s) => a + s.share, 0) * 100) / 100;
}

/** Set (or replace) who owes you what for one transaction. Empty list = unsplit. */
export async function setTransactionSplitsAction(input: z.infer<typeof SplitInput>): Promise<SplitActionResult> {
  const user = await requireUser();
  const parsed = SplitInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.errors[0]?.message ?? "Invalid split." };

  await connectToDatabase();
  const tx = await Transaction.findOne({
    _id: new Types.ObjectId(parsed.data.transactionId),
    user: new Types.ObjectId(user.appUserId),
    deleted: { $ne: true },
  });
  if (!tx) return { ok: false, error: "Transaction not found." };

  const keys = new Set<string>();
  for (const s of parsed.data.splits) {
    const k = personKey(s.name);
    if (keys.has(k)) return { ok: false, error: `${s.name} is listed twice.` };
    keys.add(k);
  }
  const othersTotal = parsed.data.splits.reduce((a, s) => a + s.share, 0);
  if (othersTotal > tx.amount + 0.005) {
    return { ok: false, error: "Friends' shares add up to more than the expense." };
  }

  // Keep "settled" for people whose share didn't change.
  const previous = new Map((tx.shared?.splits ?? []).map((s) => [s.userId, s]));
  const splits = parsed.data.splits.map((s) => {
    const key = personKey(s.name);
    const prev = previous.get(key);
    const share = Math.round(s.share * 100) / 100;
    const keepSettled = prev && Math.abs(prev.share - share) < 0.005 && prev.settled;
    return {
      userId: key,
      name: s.name.trim(),
      share,
      settled: Boolean(keepSettled),
      settledAt: keepSettled ? prev!.settledAt : undefined,
    };
  });

  tx.shared = { isShared: splits.length > 0, splits, totalOwed: recomputeTotal(splits) };
  await tx.save();
  await refresh(user.appUserId);
  return { ok: true };
}

const SettleInput = z.object({
  transactionId: z.string().refine((v) => Types.ObjectId.isValid(v)),
  key: z.string().min(1),
  settled: z.boolean(),
});

export async function settleSplitAction(input: z.infer<typeof SettleInput>): Promise<SplitActionResult> {
  const user = await requireUser();
  const parsed = SettleInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  await connectToDatabase();
  const tx = await Transaction.findOne({
    _id: new Types.ObjectId(parsed.data.transactionId),
    user: new Types.ObjectId(user.appUserId),
  });
  if (!tx) return { ok: false, error: "Transaction not found." };
  const split = tx.shared.splits.find((s) => s.userId === parsed.data.key);
  if (!split) return { ok: false, error: "Person not found on this expense." };
  split.settled = parsed.data.settled;
  split.settledAt = parsed.data.settled ? new Date() : undefined;
  tx.shared.totalOwed = recomputeTotal(tx.shared.splits);
  tx.markModified("shared");
  await tx.save();
  await refresh(user.appUserId);
  return { ok: true };
}

const PhoneInput = z.object({ key: z.string().startsWith("contact:").max(80), phone: z.string().max(40) });

/** Save a friend's number for reminders. "" removes it. */
export async function saveContactPhoneAction(input: z.infer<typeof PhoneInput>): Promise<SplitActionResult> {
  const user = await requireUser();
  const parsed = PhoneInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid phone number." };
  const { key, phone } = parsed.data;
  await connectToDatabase();
  const filter = { user: new Types.ObjectId(user.appUserId), key };
  if (!phone) {
    await SplitContact.deleteOne(filter);
  } else {
    const digits = normalizePhone(`+${phone}`);
    if (!digits) return { ok: false, error: "Invalid phone number." };
    await SplitContact.updateOne(filter, { $set: { phone: digits } }, { upsert: true });
  }
  revalidatePath("/dashboard/splits");
  return { ok: true };
}

/** "Settle up": mark everything a person owes you as paid back. */
export async function settlePersonAction(key: string): Promise<SplitActionResult> {
  const user = await requireUser();
  if (!key.startsWith("contact:")) return { ok: false, error: "Invalid person." };
  await connectToDatabase();
  const txs = await Transaction.find({
    user: new Types.ObjectId(user.appUserId),
    deleted: { $ne: true },
    "shared.splits": { $elemMatch: { userId: key, settled: false } },
  });
  const now = new Date();
  for (const tx of txs) {
    for (const s of tx.shared.splits) {
      if (s.userId === key && !s.settled) {
        s.settled = true;
        s.settledAt = now;
      }
    }
    tx.shared.totalOwed = recomputeTotal(tx.shared.splits);
    tx.markModified("shared");
    await tx.save();
  }
  await refresh(user.appUserId);
  return { ok: true };
}
