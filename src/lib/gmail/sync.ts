import "server-only";
import { Types } from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import { EmailConnection, type IEmailConnection } from "@/models/EmailConnection";
import { ImportedEmail, type IImportedEmail } from "@/models/ImportedEmail";
import { User } from "@/models/User";
import { decryptSecret, encryptSecret } from "@/lib/crypto/secrets";
import { GoogleAuthError, refreshAccessToken } from "@/lib/gmail/oauth";
import { GmailApiError, getMessage, listMessageIds, type ParsedEmail } from "@/lib/gmail/client";
import { buildGmailQuery, guessCategory, prefilter } from "@/lib/gmail/rules";
import { extractTransactions, type ExtractedEmail } from "@/lib/gmail/extract";
import { createEmailTransaction } from "@/lib/gmail/persist";
import { findDuplicate } from "@/lib/gmail/duplicates";
import { planFor } from "@/lib/counting/store";
import { extractRefs } from "@/lib/gmail/duplicate-rules";
import { findOtherHalf } from "@/lib/gmail/self-transfer";
import { aiModelId, isAiConfigured } from "@/lib/ai/model";
import { applySelfTransfer } from "@/lib/constants/payment-methods";
import { isSupportedCurrency } from "@/lib/constants/currencies";
import { invalidateUserDashboardCaches } from "@/lib/transactions/persist";
import { detectSubscriptions } from "@/lib/subscriptions/detect";
import { checkBudgetAlerts } from "@/lib/notifications/budget-alerts";
import { sendPushToUser } from "@/lib/push/send";

/**
 * Gmail → transactions sync engine.
 *
 *  1. Take a short lease on the connection so two syncs never overlap.
 *  2. Ask Gmail for message ids newer than the cursor that match a
 *     money-related search (cheap: ids only).
 *  3. Drop ids we have already processed (ImportedEmail is the ledger).
 *  4. Download the rest oldest-first, pre-filter with rules, then extract
 *     with AI in small batches.
 *  5. Auto-import confident, non-duplicate results; queue the rest for
 *     review; record skipped mail so it is never downloaded again.
 *  6. Advance the cursor only past what was fully processed, so a run cut
 *     short by the time budget or the AI quota resumes where it stopped.
 */

const OTHER_HALF_REASON = "Same amount moved the other way around the same time";
const WALLET_REASON = "This money seems to stay in a store wallet";
/**
 * Gmail lists the newest first, so mail beyond this would never be reached.
 * Ids are cheap (500 per request): keep it far above a year of money emails.
 */
const LIST_CAP = 10_000;
const AI_BUSY_MESSAGE = "The AI is busy right now. The remaining emails will be read on the next sync.";
/** No AI was available. These are read again as soon as there is one. */
const WITHOUT_AI_REASON = "Read without AI, please check";
/** The AI was asked and still couldn't make sense of it: final. */
const UNREADABLE_REASON = "Couldn't read this one fully, please check";
/** Emails from WITHOUT_AI_REASON to read again per run. */
const REREAD_CAP = 24;
const LOCK_MS = 3 * 60_000;
const CURSOR_OVERLAP_MS = 60 * 60_000;
const FETCH_CONCURRENCY = 5;

export interface SyncResult {
  ok: boolean;
  processed: number;
  imported: number;
  needsReview: number;
  skipped: number;
  /** More matching mail is waiting (time budget / AI quota / cap). */
  hasMore: boolean;
  /** The lock was kept (see `holdLock`): the caller must continue or release it. */
  lockHeld?: boolean;
  message?: string;
}

export interface SyncOptions {
  /** Stop starting new work after this many ms. */
  timeBudgetMs?: number;
  /** Max messages to download per run. */
  maxMessages?: number;
  /** Push a "N expenses imported" notification (background runs only). */
  notify?: boolean;
  /** Connection already locked by `claimSync`. */
  claimed?: IEmailConnection;
  /** Keep the lock when more mail is waiting, for a caller that runs several passes. */
  holdLock?: boolean;
}

const emptyResult = (message?: string, ok = true): SyncResult => ({
  ok,
  processed: 0,
  imported: 0,
  needsReview: 0,
  skipped: 0,
  hasMore: false,
  message,
});

/** Take the sync lock. Null when a sync is running or the connection is gone. */
export async function claimSync(connectionId: string): Promise<IEmailConnection | null> {
  await connectToDatabase();
  const now = new Date();
  return EmailConnection.findOneAndUpdate(
    {
      _id: new Types.ObjectId(connectionId),
      status: { $ne: "revoked" },
      $or: [{ syncLockedUntil: { $exists: false } }, { syncLockedUntil: null }, { syncLockedUntil: { $lt: now } }],
    },
    { $set: { syncLockedUntil: new Date(now.getTime() + LOCK_MS) } },
    { new: true }
  );
}

/** Extend a lock we hold and re-read the cursor. Null if Gmail was disconnected. */
export async function renewClaim(connectionId: string): Promise<IEmailConnection | null> {
  return EmailConnection.findOneAndUpdate(
    { _id: new Types.ObjectId(connectionId), status: { $ne: "revoked" } },
    { $set: { syncLockedUntil: new Date(Date.now() + LOCK_MS) } },
    { new: true }
  );
}

export async function syncConnection(connectionId: string, opts: SyncOptions = {}): Promise<SyncResult> {
  const started = Date.now();
  const budget = opts.timeBudgetMs ?? 40_000;
  const maxMessages = opts.maxMessages ?? 40;
  const outOfTime = () => Date.now() - started > budget;

  await connectToDatabase();

  const now = new Date();
  const conn = opts.claimed ?? (await claimSync(connectionId));
  if (!conn) return emptyResult("A sync is already running.");

  const appUserId = conn.user.toString();
  const result = emptyResult();

  try {
    const user = await User.findById(conn.user).select("baseCurrency timeZone").lean();
    const baseCurrency = user?.baseCurrency ?? "INR";
    const timeZone = user?.timeZone ?? "Asia/Kolkata";

    // Emails that were waiting because of a possible duplicate: look again,
    // as the original may be gone or the rules may have improved.
    const settled = await settleDuplicateReviews(conn, appUserId, baseCurrency, timeZone);
    result.imported += settled.imported;
    const importedCategories: string[] = settled.categories;

    const accessToken = await getAccessToken(conn);

    const query = buildGmailQuery(new Date(conn.syncCursor.getTime() - CURSOR_OVERLAP_MS));
    const ids = (await listMessageIds(accessToken, query, LIST_CAP)).reverse(); // oldest first

    const known = new Set<string>(
      await ImportedEmail.find({ user: conn.user, messageId: { $in: ids } }).distinct("messageId")
    );
    const todo = ids.filter((id) => !known.has(id));
    const batch = todo.slice(0, maxMessages);

    // Download in parallel (bounded), keep chronological order.
    const emails: ParsedEmail[] = [];
    for (let i = 0; i < batch.length && !outOfTime(); i += FETCH_CONCURRENCY) {
      const settled = await Promise.allSettled(
        batch.slice(i, i + FETCH_CONCURRENCY).map((id) => getMessage(accessToken, id))
      );
      for (const s of settled) {
        if (s.status === "fulfilled") emails.push(s.value);
        else if (s.reason instanceof GmailApiError && s.reason.status === 401) throw s.reason;
        else console.warn("[gmail/sync] could not fetch a message", String(s.reason).slice(0, 200));
      }
    }

    const candidates: ParsedEmail[] = [];
    const skippedByRules = new Map<string, string>();
    for (const email of emails) {
      const verdict = prefilter(email, conn.ignoredSenders);
      if (verdict.keep) candidates.push(email);
      else skippedByRules.set(email.id, verdict.reason);
    }

    const { results, aiUnavailable } = outOfTime()
      ? { results: new Map(), aiUnavailable: false }
      : await extractTransactions(candidates, {
          baseCurrency,
          // Leave room to save results before a serverless time limit hits.
          softDeadline: started + budget * 0.7,
          hardDeadline: started + budget + 5_000,
        });

    // Disconnected while we were reading: don't import anything more.
    if (!(await EmailConnection.exists({ _id: conn._id }))) return emptyResult("Gmail was disconnected.");

    let lastProcessedAt: Date | null = null;
    for (const email of emails) {
      const skipReason = skippedByRules.get(email.id);
      const extracted = results.get(email.id) as (ExtractedEmail & { extractor: "ai" | "rules" }) | undefined;
      // No verdict yet (AI quota / time budget) → stop here; resume next run.
      if (!skipReason && !extracted) break;

      if (skipReason) {
        await recordEmail(conn, email, { status: "skipped", reason: skipReason });
        result.skipped++;
      } else {
        const handled = await handleExtraction(conn, appUserId, baseCurrency, timeZone, email, extracted!);
        result[handled.outcome]++;
        if (handled.category) importedCategories.push(handled.category);
      }
      result.processed++;
      lastProcessedAt = email.receivedAt;
    }

    result.hasMore = result.processed < todo.length || ids.length >= LIST_CAP;
    if (aiUnavailable) {
      result.message = AI_BUSY_MESSAGE;
    }

    const fullyCaughtUp = result.processed === todo.length && ids.length < LIST_CAP;
    const nextCursor = fullyCaughtUp ? now : lastProcessedAt ?? conn.syncCursor;

    // Caught up: use the time left on emails that were once read without AI.
    let reread = 0;
    if (fullyCaughtUp && !aiUnavailable && isAiConfigured() && !outOfTime()) {
      const again = await rereadWithAi(conn, appUserId, baseCurrency, timeZone, accessToken, {
        softDeadline: started + budget * 0.7,
        hardDeadline: started + budget + 5_000,
      });
      reread = again.done;
      result.imported += again.imported;
      importedCategories.push(...again.categories);
      result.hasMore ||= again.more;
    }

    // Only go on if this pass got somewhere, or it could loop forever.
    const lockHeld = Boolean(opts.holdLock && result.hasMore && !aiUnavailable && result.processed + reread > 0);
    result.lockHeld = lockHeld;

    await EmailConnection.updateOne(
      { _id: conn._id },
      {
        $set: {
          syncCursor: nextCursor > conn.syncCursor ? nextCursor : conn.syncCursor,
          lastSyncAt: new Date(),
          status: "active",
          // Status stays "active": this is a pause, shown as a note.
          ...(aiUnavailable ? { lastError: result.message } : {}),
          ...(lockHeld ? { syncLockedUntil: new Date(Date.now() + LOCK_MS) } : {}),
        },
        $unset: {
          ...(aiUnavailable ? {} : { lastError: 1 }),
          ...(lockHeld ? {} : { syncLockedUntil: 1 }),
        },
      }
    );

    if (result.imported > 0) {
      await invalidateUserDashboardCaches(appUserId);
      await detectSubscriptions(appUserId, baseCurrency).catch((err) =>
        console.error("[gmail/sync] subscription detection failed", err)
      );
      await checkBudgetAlerts(appUserId, importedCategories);
    }
    if (opts.notify && (result.imported > 0 || result.needsReview > 0)) {
      const parts = [];
      if (result.imported) parts.push(`${result.imported} expense${result.imported === 1 ? "" : "s"} added`);
      if (result.needsReview) parts.push(`${result.needsReview} to review`);
      await sendPushToUser(appUserId, "email-import", {
        title: "New expenses from Gmail",
        body: `${parts.join(" · ")}.`,
        url: result.needsReview ? "/dashboard/inbox" : "/dashboard/transactions",
        tag: "email-import",
      }).catch(() => undefined);
    }
    return result;
  } catch (err) {
    const revoked =
      (err instanceof GoogleAuthError && err.revoked) || (err instanceof GmailApiError && err.status === 401);
    const message = revoked
      ? "Gmail access expired or was revoked. Please reconnect Gmail."
      : err instanceof Error
        ? err.message.slice(0, 300)
        : "Sync failed.";
    console.error("[gmail/sync] failed", { connectionId, message });
    await EmailConnection.updateOne(
      { _id: conn._id },
      { $set: { status: "error", lastError: message, lastSyncAt: new Date() }, $unset: { syncLockedUntil: 1 } }
    );
    return { ...result, ok: false, lockHeld: false, message };
  }
}

/* -------------------------------------------------------------------------- */

async function getAccessToken(conn: IEmailConnection): Promise<string> {
  if (conn.encryptedAccessToken && conn.accessTokenExpiresAt && conn.accessTokenExpiresAt.getTime() > Date.now() + 60_000) {
    return decryptSecret(conn.encryptedAccessToken);
  }
  const tokens = await refreshAccessToken(decryptSecret(conn.encryptedRefreshToken));
  const update: Record<string, unknown> = {
    encryptedAccessToken: encryptSecret(tokens.access_token),
    accessTokenExpiresAt: new Date(Date.now() + tokens.expires_in * 1000),
  };
  // Google may rotate the refresh token.
  if (tokens.refresh_token) update.encryptedRefreshToken = encryptSecret(tokens.refresh_token);
  await EmailConnection.updateOne({ _id: conn._id }, { $set: update });
  return tokens.access_token;
}

async function recordEmail(
  conn: IEmailConnection,
  email: ParsedEmail,
  fields: Partial<Pick<IImportedEmail, "status" | "reason" | "kind" | "confidence" | "draft" | "duplicateOf" | "transaction" | "extractor">>,
  /** Row to update, when this email was already waiting for review. */
  waitingId?: Types.ObjectId
) {
  if (waitingId) {
    const { status, reason, kind, confidence, draft, duplicateOf, transaction, extractor } = fields;
    const values = Object.entries({ status, reason, kind, confidence, draft, duplicateOf, transaction, extractor });
    await ImportedEmail.updateOne(
      { _id: waitingId, status: "needs_review" },
      {
        $set: Object.fromEntries(values.filter(([, v]) => v !== undefined)),
        $unset: Object.fromEntries(values.filter(([, v]) => v === undefined).map(([k]) => [k, 1])),
      }
    );
    return;
  }
  await ImportedEmail.updateOne(
    { user: conn.user, messageId: email.id },
    {
      $setOnInsert: {
        user: conn.user,
        connection: conn._id,
        messageId: email.id,
        threadId: email.threadId,
        from: email.from.slice(0, 200),
        subject: email.subject.slice(0, 300),
        snippet: (email.snippet || email.text).slice(0, 240),
        receivedAt: email.receivedAt,
        refs: extractRefs(`${email.subject}\n${email.text}`),
        ...fields,
      },
    },
    { upsert: true }
  );
}

export const POSSIBLE_DUPLICATE = "Possible duplicate";
const duplicateReason = (label: string) => `Same payment as "${label}", already recorded`;

/** Re-judge emails held back as possible duplicates. No AI needed. */
async function settleDuplicateReviews(
  conn: IEmailConnection,
  appUserId: string,
  baseCurrency: string,
  timeZone: string
): Promise<{ imported: number; categories: string[] }> {
  const items = await ImportedEmail.find({
    user: conn.user,
    status: "needs_review",
    reason: { $regex: `^${POSSIBLE_DUPLICATE}` },
    "draft.amount": { $gt: 0 },
  })
    .sort({ receivedAt: 1 })
    .limit(200);

  const categories: string[] = [];
  let imported = 0;
  for (const item of items) {
    const draft = item.draft!;
    const date = new Date(draft.date);
    const plan = await planFor(appUserId, { ...draft, from: item.from, subject: item.subject });
    draft.type = plan.type;
    const dup = await findDuplicate(
      appUserId,
      {
        ...draft,
        date,
        email: { from: item.from ?? "", subject: item.subject ?? "", kind: item.kind, refs: item.refs ?? [] },
      },
      timeZone
    );
    if (dup?.verdict === "unsure") continue;
    if (dup) {
      item.status = "skipped";
      item.reason = duplicateReason(dup.label);
      item.duplicateOf = new Types.ObjectId(dup.id);
      await item.save();
      continue;
    }

    item.duplicateOf = undefined;
    const isWalletMoney = !plan.counted && plan.type !== "transfer";
    const otherHalf = isWalletMoney
      ? null
      : await findOtherHalf(appUserId, { ...draft, date, kind: item.kind }, { ignoreImportId: item._id });
    if (plan.ask || otherHalf || (item.confidence ?? 0) < conn.autoImportThreshold) {
      item.reason = plan.ask
        ? WALLET_REASON
        : otherHalf
          ? OTHER_HALF_REASON
          : "Not sure about this one, please check";
      await item.save();
      continue;
    }
    const tx = await createEmailTransaction(
      appUserId,
      baseCurrency,
      { ...draft, date, confidence: item.confidence, model: item.extractor === "ai" ? aiModelId() : "rules" },
      { messageId: item.messageId, from: item.from, subject: item.subject }
    );
    item.status = "imported";
    item.reason = undefined;
    item.transaction = new Types.ObjectId(tx.id);
    await item.save();
    imported++;
    if (plan.counted && draft.type === "expense") categories.push(draft.category);
  }
  return { imported, categories };
}

/** Give emails that were read without AI a proper reading, and settle them. */
async function rereadWithAi(
  conn: IEmailConnection,
  appUserId: string,
  baseCurrency: string,
  timeZone: string,
  accessToken: string,
  deadlines: { softDeadline: number; hardDeadline: number }
): Promise<{ done: number; imported: number; categories: string[]; more: boolean }> {
  // Older rows have a slightly different wording.
  const filter = { user: conn.user, status: "needs_review" as const, reason: { $regex: "without AI" } };
  const rows = await ImportedEmail.find(filter).sort({ receivedAt: 1 }).limit(REREAD_CAP);
  const out = { done: 0, imported: 0, categories: [] as string[], more: false };
  if (!rows.length) return out;

  const emails = new Map<string, ParsedEmail>();
  for (let i = 0; i < rows.length; i += FETCH_CONCURRENCY) {
    await Promise.all(
      rows.slice(i, i + FETCH_CONCURRENCY).map(async (row) => {
        try {
          emails.set(row.messageId, await getMessage(accessToken, row.messageId));
        } catch (err) {
          if (!(err instanceof GmailApiError) || err.status !== 404) return;
          // Deleted from Gmail: nothing left to read.
          await ImportedEmail.updateOne({ _id: row._id, status: "needs_review" }, { $set: { reason: UNREADABLE_REASON } });
          out.done++;
        }
      })
    );
  }

  const verdicts = new Map([...emails.values()].map((e) => [e.id, prefilter(e, conn.ignoredSenders)]));
  const { results } = await extractTransactions(
    [...emails.values()].filter((e) => verdicts.get(e.id)!.keep),
    { baseCurrency, ...deadlines }
  );

  for (const row of rows) {
    const email = emails.get(row.messageId);
    if (!email) continue;
    // Answered by the user, or disconnected, in the meantime.
    if (!(await ImportedEmail.exists({ _id: row._id, status: "needs_review" }))) continue;
    const verdict = verdicts.get(email.id)!;
    const extracted = results.get(email.id);
    if (!verdict.keep) {
      await recordEmail(conn, email, { status: "skipped", reason: verdict.reason }, row._id);
    } else if (extracted) {
      const handled = await handleExtraction(conn, appUserId, baseCurrency, timeZone, email, extracted, row._id);
      if (handled.outcome === "imported") out.imported++;
      if (handled.category) out.categories.push(handled.category);
    } else continue;
    out.done++;
  }
  out.more = (await ImportedEmail.countDocuments(filter)) > 0;
  return out;
}

type Outcome = "imported" | "needsReview" | "skipped";
type Handled = { outcome: Outcome; category?: string };

async function handleExtraction(
  conn: IEmailConnection,
  appUserId: string,
  baseCurrency: string,
  timeZone: string,
  email: ParsedEmail,
  x: ExtractedEmail & { extractor: "ai" | "rules" },
  waitingId?: Types.ObjectId
): Promise<Handled> {
  if (!x.isTransaction || !x.amount || x.amount <= 0) {
    await recordEmail(conn, email, {
      status: "skipped",
      kind: x.kind,
      reason: x.reason || "Not a transaction",
      extractor: x.extractor,
    }, waitingId);
    return { outcome: "skipped" };
  }

  const currency = (x.currency || baseCurrency).toUpperCase();
  const date = sanitizeDate(x.date, email.receivedAt);
  const category = x.category && x.category !== "Uncategorized" ? x.category : guessCategory(x.merchant, email.text);
  const type = x.type ?? "expense";
  const confidence = x.confidence ?? 0.5;
  const draft = applySelfTransfer({
    type,
    amount: Math.round(x.amount * 100) / 100,
    currency,
    category,
    merchant: x.merchant,
    description: x.description || email.subject.slice(0, 120),
    notes: x.cardLast4 ? `Card/account ending ${x.cardLast4}` : undefined,
    date: date.toISOString(),
    paymentMethod: x.paymentMethod,
    confidence,
    isSubscription: x.isSubscription,
    frequency: x.frequency,
    cardLast4: x.cardLast4,
    insideWallet: x.insideWallet,
  });
  const plan = await planFor(appUserId, { ...draft, from: email.from, subject: email.subject });
  draft.type = plan.type;

  const review = async (reason: string, duplicateOf?: string): Promise<Handled> => {
    await recordEmail(conn, email, {
      status: "needs_review",
      kind: x.kind,
      reason,
      confidence,
      draft,
      duplicateOf: duplicateOf ? new Types.ObjectId(duplicateOf) : undefined,
      extractor: x.extractor,
    }, waitingId);
    return { outcome: "needsReview" };
  };

  if (!isSupportedCurrency(currency)) {
    return review(`Currency ${currency} isn't supported yet. Convert it manually.`);
  }
  const dup = await findDuplicate(
    appUserId,
    {
      ...draft,
      date,
      email: {
        from: email.from,
        subject: email.subject,
        kind: x.kind,
        refs: extractRefs(`${email.subject}\n${email.text}`),
      },
    },
    timeZone
  );
  if (dup?.verdict === "duplicate") {
    await recordEmail(conn, email, {
      status: "skipped",
      kind: x.kind,
      reason: duplicateReason(dup.label),
      confidence,
      draft,
      duplicateOf: new Types.ObjectId(dup.id),
      extractor: x.extractor,
    }, waitingId);
    return { outcome: "skipped" };
  }
  if (dup) return review(`${POSSIBLE_DUPLICATE} of "${dup.label}"`, dup.id);
  if (plan.ask) return review(WALLET_REASON);
  // Store-wallet money never reaches a bank account, so it has no other half.
  const isWalletMoney = !plan.counted && plan.type !== "transfer";
  const otherHalf = isWalletMoney
    ? null
    : await findOtherHalf(appUserId, { ...draft, currency, date, kind: x.kind }, { ignoreImportId: waitingId });
  if (otherHalf) return review(OTHER_HALF_REASON);
  if (confidence < conn.autoImportThreshold) {
    if (x.extractor === "ai") return review("Not sure about this one, please check");
    return review(isAiConfigured() ? UNREADABLE_REASON : WITHOUT_AI_REASON);
  }

  const tx = await createEmailTransaction(
    appUserId,
    baseCurrency,
    { ...draft, date, model: x.extractor === "ai" ? aiModelId() : "rules" },
    { messageId: email.id, from: email.from.slice(0, 200), subject: email.subject.slice(0, 300) }
  );
  await recordEmail(conn, email, {
    status: "imported",
    kind: x.kind,
    confidence,
    draft,
    transaction: new Types.ObjectId(tx.id),
    extractor: x.extractor,
  }, waitingId);
  return { outcome: "imported", category: plan.counted && draft.type === "expense" ? draft.category : undefined };
}

function sanitizeDate(value: string | undefined, fallback: Date): Date {
  if (!value) return fallback;
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00Z` : value);
  if (Number.isNaN(d.getTime())) return fallback;
  // Reject future dates and anything more than 45 days before the email.
  if (d.getTime() > Date.now() + 86_400_000) return fallback;
  if (fallback.getTime() - d.getTime() > 45 * 86_400_000) return fallback;
  return d;
}

/* -------------------------------------------------------------------------- */
/*                               Batch (cron)                                 */
/* -------------------------------------------------------------------------- */

/**
 * Sync every active connection that hasn't synced in `minIntervalMin`,
 * least-recently-synced first, until the overall time budget is spent.
 */
export async function syncDueConnections(opts: { timeBudgetMs: number; minIntervalMin?: number }) {
  await connectToDatabase();
  const started = Date.now();
  const cutoff = new Date(Date.now() - (opts.minIntervalMin ?? 10) * 60_000);
  const due = await EmailConnection.find({
    status: { $in: ["active", "error"] },
    $or: [{ lastSyncAt: { $exists: false } }, { lastSyncAt: { $lt: cutoff } }],
  })
    .sort({ lastSyncAt: 1 })
    .limit(50)
    .select("_id status lastError")
    .lean();

  const summary = { connections: 0, imported: 0, needsReview: 0, skipped: 0, failed: 0 };
  for (const c of due) {
    const remaining = opts.timeBudgetMs - (Date.now() - started);
    if (remaining < 10_000) break;
    // Don't hammer Google with a grant we know is dead.
    if (c.status === "error" && /reconnect/i.test(c.lastError ?? "")) continue;
    const r = await syncConnection(String(c._id), { timeBudgetMs: Math.min(remaining - 5_000, 40_000), notify: true });
    summary.connections++;
    summary.imported += r.imported;
    summary.needsReview += r.needsReview;
    summary.skipped += r.skipped;
    if (!r.ok) summary.failed++;
  }
  return summary;
}
