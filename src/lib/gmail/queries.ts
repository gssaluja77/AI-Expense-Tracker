import "server-only";
import { Types } from "mongoose";
import { after } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { PAGE_SIZE, clampPage, pageCountFor } from "@/lib/utils/paging";
import { EmailConnection } from "@/models/EmailConnection";
import { Transaction } from "@/models/Transaction";
import { ImportedEmail, type ImportedEmailStatus } from "@/models/ImportedEmail";
import { stripInvisible } from "@/lib/gmail/client";
import { SUPPORT_EMAIL } from "@/lib/site";
import { isGmailFull } from "@/lib/gmail/capacity";
import { isGmailConfigured } from "@/lib/gmail/oauth";
import { isAiConfigured } from "@/lib/ai/model";
import { syncConnection } from "@/lib/gmail/sync";
import { knownWalletEvent, planCounting } from "@/lib/counting/rules";
import { loadCountingRules } from "@/lib/counting/store";
import { findOtherHalf } from "@/lib/gmail/self-transfer";
import type { TransactionType } from "@/types/transaction";
import type { DraftTransaction } from "@/types/draft-transaction";

export interface GmailStatus {
  configured: boolean;
  aiConfigured: boolean;
  /** No places left for new Gmail accounts, see lib/gmail/capacity. */
  full: boolean;
  supportEmail: string;
  connection: {
    email: string;
    status: "active" | "error" | "revoked";
    lastError: string | null;
    lastSyncAt: string | null;
    syncing: boolean;
    autoImportThreshold: number;
    ignoredSenders: string[];
    backfillFrom: string | null;
    connectedAt: string;
  } | null;
  counts: { imported: number; needsReview: number; skipped: number };
}

export async function getGmailStatus(appUserId: string): Promise<GmailStatus> {
  await connectToDatabase();
  const user = new Types.ObjectId(appUserId);
  const [conn, countRows] = await Promise.all([
    EmailConnection.findOne({ user, provider: "gmail" }).lean(),
    ImportedEmail.aggregate<{ _id: ImportedEmailStatus; n: number }>([
      { $match: { user } },
      { $group: { _id: "$status", n: { $sum: 1 } } },
    ]),
  ]);
  const count = (s: ImportedEmailStatus[]) =>
    countRows.filter((r) => s.includes(r._id)).reduce((a, r) => a + r.n, 0);

  return {
    configured: isGmailConfigured(),
    aiConfigured: isAiConfigured(),
    full: conn ? false : await isGmailFull(appUserId),
    supportEmail: SUPPORT_EMAIL,
    connection: conn
      ? {
          email: conn.email,
          status: conn.status,
          lastError: conn.lastError ?? null,
          lastSyncAt: conn.lastSyncAt?.toISOString() ?? null,
          syncing: Boolean(conn.syncLockedUntil && conn.syncLockedUntil > new Date()),
          autoImportThreshold: conn.autoImportThreshold,
          ignoredSenders: conn.ignoredSenders ?? [],
          backfillFrom: conn.backfillFrom?.toISOString() ?? null,
          connectedAt: conn.createdAt.toISOString(),
        }
      : null,
    counts: {
      imported: count(["imported", "approved"]),
      needsReview: count(["needs_review"]),
      skipped: count(["skipped", "dismissed", "error"]),
    },
  };
}

export async function countPendingReviews(appUserId: string): Promise<number> {
  await connectToDatabase();
  return ImportedEmail.countDocuments({ user: new Types.ObjectId(appUserId), status: "needs_review" });
}

export interface InboxPulse {
  count: number;
  syncing: boolean;
  /** Changes whenever pages kept in the browser may be out of date. */
  version: string;
}

/** The little the app-wide banner needs to know. */
export async function getInboxPulse(appUserId: string): Promise<InboxPulse> {
  const [count, running, version] = await Promise.all([
    countPendingReviews(appUserId),
    EmailConnection.exists({ user: new Types.ObjectId(appUserId), syncLockedUntil: { $gt: new Date() } }),
    dataVersion(appUserId),
  ]);
  return { count, syncing: Boolean(running), version };
}

async function dataVersion(appUserId: string): Promise<string> {
  // Soft-deleted rows count too: deleting one updates its `updatedAt`.
  const [row] = await Transaction.aggregate<{ n: number; last: Date }>([
    { $match: { user: new Types.ObjectId(appUserId) } },
    { $group: { _id: null, n: { $sum: 1 }, last: { $max: "$updatedAt" } } },
  ]);
  // The day is part of it because pages say things like "due in 2 days".
  const day = new Date().toISOString().slice(0, 10);
  return `${day}:${row?.n ?? 0}:${row?.last?.getTime() ?? 0}`;
}

export interface ImportedEmailItem {
  id: string;
  status: ImportedEmailStatus;
  from: string;
  subject: string;
  snippet: string;
  receivedAt: string;
  reason: string | null;
  kind: string | null;
  confidence: number | null;
  extractor: "ai" | "rules" | null;
  draft: (DraftTransaction & { isSubscription?: boolean; frequency?: string }) | null;
  transactionId: string | null;
  duplicateOf: string | null;
  /** New kind of store-wallet money: ask whether it counts. */
  askCounting: boolean;
  /** The other half, if this looks like a transfer between own accounts. */
  otherHalf: { label: string; date: string; type: TransactionType; inReview: boolean } | null;
}

export type InboxTab = "review" | "imported" | "skipped";

const TAB_STATUSES: Record<InboxTab, ImportedEmailStatus[]> = {
  review: ["needs_review"],
  imported: ["imported", "approved"],
  skipped: ["skipped", "dismissed", "error"],
};

export interface ImportedEmailPage {
  items: ImportedEmailItem[];
  page: number;
  pageCount: number;
  total: number;
}

export async function listImportedEmails(
  appUserId: string,
  tab: InboxTab,
  wantedPage = 1
): Promise<ImportedEmailPage> {
  await connectToDatabase();
  const filter = { user: new Types.ObjectId(appUserId), status: { $in: TAB_STATUSES[tab] } };
  const total = await ImportedEmail.countDocuments(filter);
  const page = clampPage(wantedPage, total);
  const docs = await ImportedEmail.find(filter)
    .sort({ receivedAt: -1, _id: -1 })
    .skip((page - 1) * PAGE_SIZE)
    .limit(PAGE_SIZE)
    .lean();

  const rules = tab === "review" ? await loadCountingRules(appUserId) : [];
  const halves = await Promise.all(
    docs.map((d) =>
      tab === "review" && d.draft && d.draft.amount > 0 && !d.draft.insideWallet && !knownWalletEvent(d.from, d.subject)
        ? findOtherHalf(
            appUserId,
            { ...d.draft, date: new Date(d.draft.date), kind: d.kind },
            { ignoreImportId: d._id }
          ).catch(() => null)
        : null
    )
  );

  const items = docs.map((d, i) => ({
    id: String(d._id),
    status: d.status,
    from: d.from ?? "",
    subject: d.subject ?? "(no subject)",
    snippet: stripInvisible(d.snippet ?? "").trim(),
    receivedAt: d.receivedAt.toISOString(),
    reason: d.reason ?? null,
    kind: d.kind ?? null,
    confidence: d.confidence ?? null,
    extractor: d.extractor ?? null,
    draft: d.draft ? (JSON.parse(JSON.stringify(d.draft)) as ImportedEmailItem["draft"]) : null,
    transactionId: d.transaction ? String(d.transaction) : null,
    duplicateOf: d.duplicateOf ? String(d.duplicateOf) : null,
    askCounting:
      tab === "review" &&
      Boolean(d.draft) &&
      planCounting({ ...d.draft!, from: d.from, subject: d.subject }, rules).ask,
    otherHalf: halves[i]
      ? {
          label: halves[i]!.label,
          date: halves[i]!.date.toISOString(),
          type: halves[i]!.type,
          inReview: halves[i]!.where === "review",
        }
      : null,
  }));
  return { items, page, pageCount: pageCountFor(total), total };
}

/**
 * Called from the dashboard layout: if the user's inbox hasn't synced for a
 * while, sync it in the background after the response is sent. This keeps
 * data fresh on free hosting tiers where cron runs only once a day.
 */
export async function scheduleBackgroundSyncIfStale(appUserId: string, staleMinutes = 30): Promise<void> {
  try {
    await connectToDatabase();
    const cutoff = new Date(Date.now() - staleMinutes * 60_000);
    const conn = await EmailConnection.findOne({
      user: new Types.ObjectId(appUserId),
      status: "active",
      $or: [{ lastSyncAt: { $exists: false } }, { lastSyncAt: { $lt: cutoff } }],
    })
      .select("_id")
      .lean();
    if (!conn) return;
    after(async () => {
      await syncConnection(String(conn._id), { timeBudgetMs: 25_000, maxMessages: 25, notify: true }).catch((err) =>
        console.error("[gmail] background sync failed", err)
      );
    });
  } catch (err) {
    console.error("[gmail] could not schedule background sync", err);
  }
}
