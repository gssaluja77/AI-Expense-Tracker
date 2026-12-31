"use server";

import { revalidatePath } from "next/cache";
import { Types } from "mongoose";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { connectToDatabase } from "@/lib/db/mongodb";
import { EmailConnection } from "@/models/EmailConnection";
import { ImportedEmail, type IImportedEmail } from "@/models/ImportedEmail";
import { decryptSecret } from "@/lib/crypto/secrets";
import { revokeToken } from "@/lib/gmail/oauth";
import { POSSIBLE_DUPLICATE, claimSync, renewClaim } from "@/lib/gmail/sync";
import { continueInBackground, startBackgroundSync } from "@/lib/gmail/background";
import { createEmailTransaction } from "@/lib/gmail/persist";
import { invalidateUserDashboardCaches } from "@/lib/transactions/persist";
import { detectSubscriptions } from "@/lib/subscriptions/detect";
import { checkBudgetAlerts } from "@/lib/notifications/budget-alerts";
import { PAYMENT_METHODS, TRANSFER_CATEGORY } from "@/lib/constants/payment-methods";
import { planFor, saveCountingRule } from "@/lib/counting/store";
import { findOtherHalf, findOtherHalfOfEmail } from "@/lib/gmail/self-transfer";
import { findDuplicate } from "@/lib/gmail/duplicates";
import { MAX_BULK_REVIEW, MAX_IMPORT_DAYS } from "@/lib/gmail/limits";
import { Transaction } from "@/models/Transaction";
import { SUPPORTED_CURRENCY_CODES } from "@/lib/constants/currencies";
import type { ConfirmedTransaction } from "@/types/draft-transaction";

export type GmailActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };

function revalidateAll() {
  revalidatePath("/dashboard", "layout");
}

async function myConnection(appUserId: string) {
  await connectToDatabase();
  return EmailConnection.findOne({ user: new Types.ObjectId(appUserId), provider: "gmail" });
}

/* ------------------------------- Sync now -------------------------------- */

/** Starts a sync and returns immediately; the work happens after the response. */
export async function syncGmailNowAction(): Promise<GmailActionResult> {
  const user = await requireUser();
  const conn = await myConnection(user.appUserId);
  if (!conn) return { ok: false, error: "Gmail is not connected." };
  // Already running is fine too: the page just shows that one.
  await startBackgroundSync(conn._id.toString());
  revalidateAll();
  return { ok: true };
}

const OlderSchema = z.object({ from: z.string().datetime() });

/** Read mail from `from` onwards. Anything already handled is left alone. */
export async function importOlderEmailsAction(input: { from: string }): Promise<GmailActionResult> {
  const user = await requireUser();
  const parsed = OlderSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Pick a valid date." };
  const from = new Date(parsed.data.from);
  // Two spare days, for time zones and a dialog left open overnight.
  if (from.getTime() > Date.now() || from.getTime() < Date.now() - (MAX_IMPORT_DAYS + 2) * 86_400_000) {
    return { ok: false, error: `Pick a start within the last ${MAX_IMPORT_DAYS} days.` };
  }
  const conn = await myConnection(user.appUserId);
  if (!conn) return { ok: false, error: "Gmail is not connected." };

  // A running sync would overwrite the new starting point when it finishes.
  if (!(await claimSync(conn._id.toString()))) {
    return { ok: false, error: "A sync is already running. Try again when it's done." };
  }
  await EmailConnection.updateOne({ _id: conn._id }, { $min: { syncCursor: from, backfillFrom: from } });
  const claimed = await renewClaim(conn._id.toString());
  if (claimed) continueInBackground(claimed);
  revalidateAll();
  return { ok: true };
}

/**
 * Forget the skipped emails (except OTPs) and process them again, e.g. after
 * the AI was having a bad day. Imported and reviewed mail is not touched.
 */
export async function recheckSkippedEmailsAction(): Promise<GmailActionResult> {
  const user = await requireUser();
  const conn = await myConnection(user.appUserId);
  if (!conn) return { ok: false, error: "Gmail is not connected." };
  const filter = { user: conn.user, status: "skipped" as const, reason: { $not: /OTP/ } };
  const oldest = await ImportedEmail.findOne(filter).sort({ receivedAt: 1 }).select("receivedAt").lean();
  if (!oldest) return { ok: false, error: "There are no skipped emails to check." };

  // Lock before deleting, so a running sync can't trip over it.
  if (!(await claimSync(conn._id.toString()))) {
    return { ok: false, error: "A sync is already running. Try again when it's done." };
  }
  // Rewind first: if anything below fails, the next sync still picks them up.
  await EmailConnection.updateOne({ _id: conn._id }, { $min: { syncCursor: oldest.receivedAt } });
  await ImportedEmail.deleteMany(filter);
  const claimed = await renewClaim(conn._id.toString());
  if (claimed) continueInBackground(claimed);
  revalidateAll();
  return { ok: true };
}

/* ------------------------------ Disconnect ------------------------------- */

export async function disconnectGmailAction(opts: { deleteHistory: boolean }): Promise<GmailActionResult> {
  const user = await requireUser();
  const conn = await myConnection(user.appUserId);
  if (!conn) return { ok: true };
  try {
    await revokeToken(decryptSecret(conn.encryptedRefreshToken));
  } catch {
    /* token may be undecryptable after a secret rotation — still delete */
  }
  await EmailConnection.deleteOne({ _id: conn._id });
  if (opts.deleteHistory) {
    // Transactions already created are kept; only the email ledger goes.
    await ImportedEmail.deleteMany({ user: conn.user });
  }
  revalidateAll();
  return { ok: true };
}

/* ------------------------------ Preferences ------------------------------ */

const PrefsSchema = z.object({
  autoImportThreshold: z.number().min(0.5).max(1),
});

export async function updateGmailPreferencesAction(input: { autoImportThreshold: number }): Promise<GmailActionResult> {
  const user = await requireUser();
  const parsed = PrefsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid preference." };
  const conn = await myConnection(user.appUserId);
  if (!conn) return { ok: false, error: "Gmail is not connected." };
  await EmailConnection.updateOne({ _id: conn._id }, { $set: parsed.data });
  revalidatePath("/dashboard/settings");
  return { ok: true };
}

export async function removeIgnoredSenderAction(sender: string): Promise<GmailActionResult> {
  const user = await requireUser();
  const conn = await myConnection(user.appUserId);
  if (!conn) return { ok: false, error: "Gmail is not connected." };
  await EmailConnection.updateOne({ _id: conn._id }, { $pull: { ignoredSenders: sender } });
  revalidatePath("/dashboard/settings");
  return { ok: true };
}

/* ----------------------------- Review inbox ------------------------------ */

const ApproveSchema = z.object({
  type: z.enum(["expense", "income", "transfer"]),
  amount: z.number().positive().max(1_000_000_000),
  currency: z.enum(SUPPORTED_CURRENCY_CODES as [string, ...string[]]),
  category: z.string().trim().min(1).max(60),
  merchant: z.string().trim().max(120).optional(),
  description: z.string().trim().max(280).optional(),
  date: z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Invalid date"),
  paymentMethod: z.enum(PAYMENT_METHODS).optional(),
});

async function loadOwnImport(appUserId: string, importId: string) {
  if (!Types.ObjectId.isValid(importId)) return null;
  await connectToDatabase();
  return ImportedEmail.findOne({ _id: new Types.ObjectId(importId), user: new Types.ObjectId(appUserId) });
}

function senderName(from?: string): string | undefined {
  return from?.replace(/<[^>]+>/, "").replace(/"/g, "").trim() || undefined;
}

type ReviewUser = { appUserId: string; baseCurrency: string };

/** Turn a reviewed email into a transaction. The caller refreshes the totals. */
async function addReviewedEmail(user: ReviewUser, item: IImportedEmail, data: z.output<typeof ApproveSchema>, count?: boolean) {
  const tx = await createEmailTransaction(
    user.appUserId,
    user.baseCurrency,
    {
      ...data,
      date: new Date(data.date),
      notes: item.draft?.notes,
      isSubscription: item.draft?.isSubscription,
      frequency: item.draft?.frequency,
      insideWallet: count === undefined ? undefined : !count,
      merchant: data.merchant || (count === undefined ? undefined : item.draft?.merchant || senderName(item.from)),
      confidence: 1,
      model: "user-reviewed",
    },
    { messageId: item.messageId, from: item.from, subject: item.subject }
  );
  item.status = "approved";
  item.transaction = new Types.ObjectId(tx.id);
  await item.save();
  return tx;
}

async function refreshAfterReview(user: ReviewUser, expenseCategories: string[]) {
  await invalidateUserDashboardCaches(user.appUserId);
  await detectSubscriptions(user.appUserId, user.baseCurrency).catch(() => undefined);
  if (expenseCategories.length) await checkBudgetAlerts(user.appUserId, [...new Set(expenseCategories)]);
  revalidateAll();
}

const BulkSchema = z.object({
  ids: z.array(z.string().refine((v) => Types.ObjectId.isValid(v))).min(1).max(MAX_BULK_REVIEW),
  action: z.enum(["add", "dismiss"]),
});

/**
 * Add or dismiss several emails. "Add" leaves the ones that need an answer
 * (possible duplicate, self transfer, wallet money, no amount) in the list.
 */
export async function bulkReviewAction(
  input: z.input<typeof BulkSchema>
): Promise<{ ok: true; done: number; left: number } | { ok: false; error: string }> {
  const user = await requireUser();
  const parsed = BulkSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: `Select up to ${MAX_BULK_REVIEW} emails.` };
  await connectToDatabase();
  const filter = {
    _id: { $in: parsed.data.ids.map((id) => new Types.ObjectId(id)) },
    user: new Types.ObjectId(user.appUserId),
    status: "needs_review" as const,
  };

  if (parsed.data.action === "dismiss") {
    const res = await ImportedEmail.updateMany(filter, { $set: { status: "dismissed" } });
    revalidateAll();
    return { ok: true, done: res.modifiedCount, left: 0 };
  }

  const items = await ImportedEmail.find(filter).sort({ receivedAt: 1 });
  const categories: string[] = [];
  let done = 0;
  let failed = false;
  // One by one: two of them may be about the same payment.
  for (const item of items) {
    try {
      const { draft } = item;
      const data = ApproveSchema.safeParse({
        ...draft,
        category: draft?.category || "Uncategorized",
        merchant: draft?.merchant ?? undefined,
        description: draft?.description?.slice(0, 280),
        paymentMethod: draft?.paymentMethod ?? undefined,
      });
      if (!draft || !data.success) continue;
      if ((await planFor(user.appUserId, { ...draft, from: item.from, subject: item.subject })).ask) continue;
      const dup = await findDuplicate(
        user.appUserId,
        {
          ...draft,
          date: new Date(draft.date),
          email: { from: item.from ?? "", subject: item.subject ?? "", kind: item.kind, refs: item.refs ?? [] },
        },
        user.timeZone || "Asia/Kolkata"
      );
      if (dup) {
        item.reason = `${POSSIBLE_DUPLICATE} of "${dup.label}"`;
        item.duplicateOf = new Types.ObjectId(dup.id);
        await item.save();
        continue;
      }
      if (await findOtherHalfOfEmail(user.appUserId, item)) continue;
      await addReviewedEmail(user, item, data.data);
      if (data.data.type === "expense") categories.push(data.data.category);
      done++;
    } catch (err) {
      failed = true;
      console.error("[gmail] bulk add failed for one email", err);
    }
  }
  await refreshAfterReview(user, categories);
  if (failed && !done) return { ok: false, error: "Could not add them. Please try again." };
  return { ok: true, done, left: items.length - done };
}

export async function approveImportedEmailAction(
  importId: string,
  confirmed: ConfirmedTransaction,
  /** Answer to "does this money count?". Remembered for similar emails. */
  count?: boolean
): Promise<{ ok: true; data: { id: string } } | { ok: false; error: string }> {
  const user = await requireUser();
  const parsed = ApproveSchema.safeParse(confirmed);
  if (!parsed.success) return { ok: false, error: parsed.error.errors[0]?.message ?? "Invalid transaction." };

  const item = await loadOwnImport(user.appUserId, importId);
  if (!item) return { ok: false, error: "Email not found." };
  if (item.status !== "needs_review") return { ok: false, error: "This email was already handled." };

  const data = parsed.data;
  if (count !== undefined && data.type !== "transfer") {
    await saveCountingRule(
      user.appUserId,
      { merchant: data.merchant || item.draft?.merchant || senderName(item.from), from: item.from, type: data.type },
      count
    );
  }
  const tx = await addReviewedEmail(user, item, data, count);
  await refreshAfterReview(user, data.type === "expense" ? [data.category] : []);
  return { ok: true, data: { id: tx.id } };
}

/**
 * "Yes, self transfer": the debit and credit alerts become ONE transfer in the
 * history, which no total counts.
 */
export async function confirmSelfTransferAction(importId: string): Promise<GmailActionResult> {
  const user = await requireUser();
  const item = await loadOwnImport(user.appUserId, importId);
  if (!item) return { ok: false, error: "Email not found." };
  if (item.status !== "needs_review" || !item.draft) return { ok: false, error: "This email was already handled." };

  const match = await findOtherHalf(
    user.appUserId,
    { ...item.draft, date: new Date(item.draft.date), kind: item.kind },
    { ignoreImportId: item._id }
  );
  if (!match) return { ok: false, error: "The matching transaction is gone. Add this one below instead." };

  let transactionId = match.id;
  if (match.where === "transaction") {
    const updated = await Transaction.updateOne(
      { _id: new Types.ObjectId(match.id), user: item.user, deleted: { $ne: true } },
      {
        $set: { type: "transfer", paymentMethod: "self_transfer", category: TRANSFER_CATEGORY, isRecurring: false },
        $unset: { subscription: 1, recurrence: 1, uncounted: 1 },
      }
    );
    if (!updated.matchedCount) return { ok: false, error: "The matching transaction is gone. Add this one below instead." };
  } else {
    const other = await loadOwnImport(user.appUserId, match.id);
    if (!other || other.status !== "needs_review" || !other.draft) {
      return { ok: false, error: "The matching email was already handled. Reload and try again." };
    }
    // The debit says where the money went, so it names the entry.
    const main = item.draft.type === "income" ? other : item;
    const d = main.draft!;
    const tx = await createEmailTransaction(
      user.appUserId,
      user.baseCurrency,
      {
        type: "transfer",
        paymentMethod: "self_transfer",
        category: TRANSFER_CATEGORY,
        amount: d.amount,
        currency: d.currency,
        merchant: d.merchant,
        description: d.description,
        notes: d.notes,
        date: new Date(d.date),
        confidence: 1,
        model: "user-reviewed",
      },
      { messageId: main.messageId, from: main.from, subject: main.subject }
    );
    transactionId = tx.id;
    other.status = "approved";
    other.transaction = new Types.ObjectId(transactionId);
    await other.save();
  }
  item.status = "approved";
  item.transaction = new Types.ObjectId(transactionId);
  await item.save();

  await invalidateUserDashboardCaches(user.appUserId);
  await detectSubscriptions(user.appUserId, user.baseCurrency).catch(() => undefined);
  revalidateAll();
  return { ok: true };
}

export async function dismissImportedEmailAction(importId: string): Promise<GmailActionResult> {
  const user = await requireUser();
  const item = await loadOwnImport(user.appUserId, importId);
  if (!item) return { ok: false, error: "Email not found." };
  if (item.status === "needs_review") {
    item.status = "dismissed";
    await item.save();
  }
  revalidateAll();
  return { ok: true };
}

/** Ignore this sender from now on, and dismiss their pending reviews. */
export async function ignoreSenderAction(importId: string): Promise<GmailActionResult<{ sender: string }>> {
  const user = await requireUser();
  const item = await loadOwnImport(user.appUserId, importId);
  if (!item?.from) return { ok: false, error: "Email not found." };
  const sender = (item.from.match(/<([^>]+)>/)?.[1] ?? item.from).trim().toLowerCase();
  if (!sender.includes("@")) return { ok: false, error: "Could not read the sender address." };

  await EmailConnection.updateOne({ _id: item.connection }, { $addToSet: { ignoredSenders: sender } });
  const escaped = sender.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  await ImportedEmail.updateMany(
    { user: item.user, status: "needs_review", from: { $regex: escaped, $options: "i" } },
    { $set: { status: "dismissed", reason: "Sender ignored" } }
  );
  revalidateAll();
  return { ok: true, data: { sender } };
}

/** Put a skipped / dismissed email back in the review queue. */
export async function restoreImportedEmailAction(importId: string): Promise<GmailActionResult> {
  const user = await requireUser();
  const item = await loadOwnImport(user.appUserId, importId);
  if (!item) return { ok: false, error: "Email not found." };
  if (!["skipped", "dismissed"].includes(item.status)) return { ok: false, error: "Only skipped emails can be restored." };
  item.status = "needs_review";
  if (!item.draft) {
    item.draft = {
      type: "expense",
      amount: 0,
      currency: user.baseCurrency,
      category: "Uncategorized",
      description: item.subject?.slice(0, 120),
      date: item.receivedAt.toISOString(),
    } as never;
  }
  item.reason = "Restored by you. Fill in the details";
  await item.save();
  revalidateAll();
  return { ok: true };
}
