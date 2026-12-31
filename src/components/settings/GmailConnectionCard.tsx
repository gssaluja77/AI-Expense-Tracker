"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  History,
  Inbox,
  Loader2,
  Mail,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import {
  disconnectGmailAction,
  importOlderEmailsAction,
  removeIgnoredSenderAction,
  syncGmailNowAction,
  updateGmailPreferencesAction,
} from "@/actions/gmail";
import { ImportOlderDialog } from "@/components/settings/ImportOlderDialog";
import { announceSyncStarted } from "@/lib/gmail/sync-event";
import type { GmailStatus } from "@/lib/gmail/queries";

const FLASH: Record<string, { tone: "ok" | "error"; text: string }> = {
  connected: { tone: "ok", text: "Gmail connected. Your first import is running in the background. Check back in a minute." },
  denied: { tone: "error", text: "Gmail access was not granted." },
  missing_scope: { tone: "error", text: "Please tick the “Read your email” permission on Google's consent screen, then try again." },
  invalid_state: { tone: "error", text: "The connect link expired. Please try again." },
  no_refresh_token: { tone: "error", text: "Google didn't return a long-lived token. Remove TrackFlow at myaccount.google.com/permissions and connect again." },
  not_configured: { tone: "error", text: "Google OAuth isn't configured on the server (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET)." },
  error: { tone: "error", text: "Could not connect Gmail. Please try again." },
};

const THRESHOLDS = [
  { value: 0.9, label: "Strict (only very clear emails)" },
  { value: 0.75, label: "Balanced (recommended)" },
  { value: 0.6, label: "Lenient (import more, review less)" },
  { value: 1, label: "Review everything myself" },
];

const BACKFILL: Array<{ value: string; label: string }> = [
  { value: "month", label: "the start of this month" },
  { value: "7", label: "the last 7 days" },
  { value: "30", label: "the last 30 days" },
  { value: "90", label: "the last 90 days" },
  { value: "180", label: "the last 180 days" },
];

function timeAgo(iso: string | null): string {
  if (!iso) return "never";
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.round(diff / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

export function GmailConnectionCard({ status, flash }: { status: GmailStatus; flash: string | null }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(
    flash ? FLASH[flash] ?? null : null
  );
  const [backfill, setBackfill] = useState("month");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [olderOpen, setOlderOpen] = useState(false);
  const [deleteHistory, setDeleteHistory] = useState(false);
  const conn = status.connection;

  const syncing = conn?.syncing ?? false;

  // Say what a sync we started brought in, once the server reports it's done.
  const { imported, needsReview, skipped } = status.counts;
  const before = useRef<GmailStatus["counts"] | null>(null);
  const failed = conn?.status !== "active";
  const paused = Boolean(conn?.lastError);
  useEffect(() => {
    const start = before.current;
    if (syncing || !start) return;
    before.current = null;
    if (failed || paused) return; // those have their own message below
    const added = [
      [imported - start.imported, "imported"],
      [needsReview - start.needsReview, "to review"],
      [skipped - start.skipped, "skipped"],
    ] as const;
    const parts = added.filter(([n]) => n > 0).map(([n, label]) => `${n} ${label}`);
    setMessage({
      tone: "ok",
      text: parts.length ? `Sync finished: ${parts.join(" · ")}.` : "You're all caught up. No new expense emails.",
    });
  }, [syncing, imported, needsReview, skipped, failed, paused]);

  const startSync = (start: typeof syncGmailNowAction) =>
    startTransition(async () => {
      setMessage(null);
      const res = await start();
      setOlderOpen(false);
      if (!res.ok) {
        setMessage({ tone: "error", text: res.error });
        return;
      }
      before.current = { imported, needsReview, skipped };
      announceSyncStarted();
    });

  const disconnect = () =>
    startTransition(async () => {
      const res = await disconnectGmailAction({ deleteHistory });
      setConfirmOpen(false);
      setMessage(res.ok ? { tone: "ok", text: "Gmail disconnected and access revoked." } : { tone: "error", text: res.error });
      router.refresh();
    });

  const setThreshold = (value: number) =>
    startTransition(async () => {
      const res = await updateGmailPreferencesAction({ autoImportThreshold: value });
      if (!res.ok) setMessage({ tone: "error", text: res.error });
      router.refresh();
    });

  const unignore = (sender: string) =>
    startTransition(async () => {
      await removeIgnoredSenderAction(sender);
      router.refresh();
    });

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-900/30 dark:text-brand-400">
          <Mail className="h-4 w-4" />
        </span>
        <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Gmail auto-import</h2>
        {conn ? (
          <span
            className={cn(
              "ml-auto inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium",
              conn.status === "active"
                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                : "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300"
            )}
          >
            {conn.status === "active" ? "Connected" : "Needs attention"}
          </span>
        ) : null}
      </div>

      <div className="space-y-4 px-5 py-4 text-sm">
        {message ? (
          <div
            className={cn(
              "flex items-start gap-2 rounded-xl px-3 py-2.5 text-sm",
              message.tone === "ok"
                ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
                : "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300"
            )}
          >
            {message.tone === "ok" ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />}
            <span>{message.text}</span>
          </div>
        ) : null}

        {!status.configured ? (
          <p className="text-slate-600 dark:text-slate-400">
            Gmail import needs a Google OAuth client. Set <code>GOOGLE_CLIENT_ID</code> and{" "}
            <code>GOOGLE_CLIENT_SECRET</code> on the server (see README → Gmail setup).
          </p>
        ) : !conn && status.full ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
            <p className="font-medium">Gmail import is full for now</p>
            <p className="mt-1">
              We&apos;ve reached the number of Gmail accounts we can connect at the moment. Contact support and
              we&apos;ll let you know when more people can join. You can still use Quick add and receipt scanning.
            </p>
            <a
              href={`mailto:${status.supportEmail}?subject=${encodeURIComponent("Gmail import in TrackFlow")}&body=${encodeURIComponent("Hi, I'd like to use Gmail import in TrackFlow. Please let me know when a place is available.")}`}
              className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-lg border border-amber-300 bg-white px-3 py-2 font-medium text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200 dark:hover:bg-amber-900/60"
            >
              <Mail className="h-4 w-4" />
              Contact support
            </a>
            <p className="mt-2 text-xs">
              Or write to <span className="select-all font-medium">{status.supportEmail}</span>
            </p>
          </div>
        ) : !conn ? (
          <>
            <p className="text-slate-600 dark:text-slate-400">
              Connect your Gmail and TrackFlow will automatically log card alerts, UPI debits, receipts and
              subscription renewals. Anything it isn&apos;t sure about waits for you under To Review.
            </p>
            <ul className="space-y-1.5 text-xs text-slate-500 dark:text-slate-400">
              <li className="flex gap-2"><ShieldCheck className="h-4 w-4 shrink-0 text-emerald-500" />Read-only access: TrackFlow can never send, delete or change mail.</li>
              <li className="flex gap-2"><ShieldCheck className="h-4 w-4 shrink-0 text-emerald-500" />Only money-related emails are read; we keep the subject and a short snippet, never full emails.</li>
              <li className="flex gap-2"><ShieldCheck className="h-4 w-4 shrink-0 text-emerald-500" />Disconnect any time. Access is revoked at Google immediately.</li>
            </ul>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex w-full flex-col gap-1.5 text-xs text-slate-600 dark:text-slate-400 sm:w-auto sm:flex-row sm:items-center sm:gap-2">
                Import emails from
                <select
                  value={backfill}
                  onChange={(e) => setBackfill(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-sm dark:border-slate-700 dark:bg-slate-800"
                >
                  {BACKFILL.map((b) => (
                    <option key={b.value} value={b.value}>{b.label}</option>
                  ))}
                </select>
              </label>
              <a
                href={backfill === "month" ? "/api/integrations/gmail/connect" : `/api/integrations/gmail/connect?days=${backfill}`}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 sm:w-auto sm:py-2"
              >
                <Mail className="h-4 w-4" />
                Connect Gmail
              </a>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              This only sets where the first import starts. After that, new emails are checked automatically.
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Google will say it hasn&apos;t verified TrackFlow yet. To continue, choose <strong>Advanced</strong>, then <strong>Go to TrackFlow</strong>. We can only read your mail, and you can disconnect any time.
            </p>
          </>
        ) : (
          <>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="truncate font-medium text-slate-800 dark:text-slate-100">{conn.email}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {syncing ? "Syncing in the background, you can leave this page" : `Last synced ${timeAgo(conn.lastSyncAt)}`} · syncs automatically
                  {conn.backfillFrom ? ` · importing since ${new Date(conn.backfillFrom).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}` : ""}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => startSync(syncGmailNowAction)}
                  disabled={pending || syncing}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 sm:w-auto hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  {pending || syncing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                  {pending || syncing ? "Syncing…" : "Sync now"}
                </button>
                <button
                  type="button"
                  onClick={() => setOlderOpen(true)}
                  disabled={pending || syncing}
                  className="inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 sm:w-auto hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <History className="h-4 w-4" />
                  Import older
                </button>
              </div>
            </div>

            {conn.status !== "active" && conn.lastError ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-rose-50 px-3 py-2.5 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                <span className="flex items-start gap-2"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{conn.lastError}</span>
                <a href="/api/integrations/gmail/connect" className="font-semibold underline">Reconnect</a>
              </div>
            ) : null}

            {conn.status === "active" && conn.lastError && !syncing ? (
              <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {conn.lastError}
              </p>
            ) : null}

            {!status.aiConfigured ? (
              <p className="rounded-xl bg-amber-50 px-3 py-2.5 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                No AI key is configured, so emails are parsed with built-in rules. Add a free{" "}
                <code>GOOGLE_GENERATIVE_AI_API_KEY</code> for much better accuracy.
              </p>
            ) : null}

            <div className="grid grid-cols-3 gap-2 text-center">
              <Stat label="Imported" value={status.counts.imported} />
              <Link href="/dashboard/inbox" className="rounded-xl ring-brand-500 hover:ring-1">
                <Stat label="To Review" value={status.counts.needsReview} highlight={status.counts.needsReview > 0} />
              </Link>
              <Link href="/dashboard/inbox?tab=skipped" className="rounded-xl ring-brand-500 hover:ring-1">
                <Stat label="Skipped" value={status.counts.skipped} />
              </Link>
            </div>

            <div className="flex flex-col gap-3 border-t border-slate-100 pt-4 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-medium text-slate-700 dark:text-slate-300">Auto-import</p>
                <p className="text-xs text-slate-500">Emails it isn&apos;t sure about wait under To Review</p>
              </div>
              <select
                aria-label="Auto-import strictness"
                value={conn.autoImportThreshold}
                disabled={pending}
                onChange={(e) => setThreshold(Number(e.target.value))}
                className="w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800 sm:w-auto"
              >
                {THRESHOLDS.map((t) => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
            </div>

            {conn.ignoredSenders.length > 0 ? (
              <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
                <p className="font-medium text-slate-700 dark:text-slate-300">Ignored senders</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {conn.ignoredSenders.map((s) => (
                    <span key={s} className="inline-flex max-w-full items-center gap-2 rounded-full bg-slate-100 px-3 py-1.5 text-xs dark:bg-slate-800">
                      <span className="truncate">{s}</span>
                      <button type="button" onClick={() => unignore(s)} aria-label={`Stop ignoring ${s}`} className="tap-target shrink-0 text-slate-400 hover:text-rose-500">
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
              <Link href="/dashboard/inbox" className="inline-flex min-h-10 items-center gap-2 font-medium text-brand-600 hover:text-brand-700 dark:text-brand-300">
                <Inbox className="h-4 w-4" />
                Open To Review
              </Link>
              <button
                type="button"
                onClick={() => setConfirmOpen(true)}
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-100 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-400"
              >
                Disconnect
              </button>
            </div>
          </>
        )}
      </div>

      {olderOpen ? (
        <ImportOlderDialog
          options={BACKFILL}
          pending={pending}
          onClose={() => setOlderOpen(false)}
          onImport={(from) => startSync(() => importOlderEmailsAction({ from }))}
        />
      ) : null}

      <ConfirmDialog
        open={confirmOpen}
        title="Disconnect Gmail?"
        tone="danger"
        confirmLabel="Disconnect"
        pending={pending}
        onClose={() => setConfirmOpen(false)}
        onConfirm={disconnect}
        description={
          <div className="space-y-3">
            <p>TrackFlow will stop reading your inbox and revoke its access at Google. Transactions already imported stay.</p>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={deleteHistory} onChange={(e) => setDeleteHistory(e.target.checked)} />
              Also delete the list of processed emails (subjects &amp; snippets)
            </label>
          </div>
        }
      />
    </div>
  );
}

function Stat({ label, value, highlight }: { label: string; value: number; highlight?: boolean }) {
  return (
    <div className={cn("rounded-xl bg-slate-50 px-2 py-3 dark:bg-slate-800/60", highlight && "bg-amber-50 dark:bg-amber-950/30")}>
      <p className={cn("text-lg font-bold tabular-nums", highlight && "text-amber-700 dark:text-amber-300")}>{value}</p>
      <p className="text-xs text-slate-500 dark:text-slate-400">{label}</p>
    </div>
  );
}
