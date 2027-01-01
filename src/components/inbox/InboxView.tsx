"use client";

import { useOptimistic, useState, useTransition, type MouseEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeftRight, Ban, CheckCircle2, Copy, EyeOff, Loader2, MailX, Pencil, RotateCcw, Sparkles, X } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { useRedraw } from "@/lib/hooks/useRedraw";
import { formatCurrency, formatDate } from "@/lib/utils/format";
import { isSupportedCurrency } from "@/lib/constants/currencies";
import { PAYMENT_METHOD_LABELS } from "@/lib/constants/payment-methods";
import { DraftReviewForm } from "@/components/transactions/DraftReviewForm";
import {
  approveImportedEmailAction,
  bulkReviewAction,
  confirmSelfTransferAction,
  dismissImportedEmailAction,
  ignoreSenderAction,
  recheckSkippedEmailsAction,
  restoreImportedEmailAction,
} from "@/actions/gmail";
import { Pager } from "@/components/ui/Pager";
import { announceSyncStarted } from "@/lib/gmail/sync-event";
import type { ImportedEmailItem, ImportedEmailPage, InboxTab } from "@/lib/gmail/queries";

interface InboxViewProps {
  tab: InboxTab;
  list: ImportedEmailPage;
  counts: { imported: number; needsReview: number; skipped: number };
  baseCurrency: string;
}

export function InboxView({ tab, list, counts, baseCurrency }: InboxViewProps) {
  const router = useRouter();
  // The tab that was clicked, highlighted at once while its emails load.
  const [shownTab, setShownTab] = useOptimistic(tab);
  const [, startSwitch] = useTransition();
  const switching = shownTab !== tab;
  const { items } = list;
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const canSelect = tab === "review" && items.length > 1;
  const toggle = (id: string, on: boolean) =>
    setTicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const hrefFor = (tabId: InboxTab, page = 1) => {
    const params = new URLSearchParams();
    if (tabId !== "review") params.set("tab", tabId);
    if (page > 1) params.set("page", String(page));
    const qs = params.toString();
    return qs ? `/dashboard/inbox?${qs}` : "/dashboard/inbox";
  };
  const switchTo = (e: MouseEvent, id: InboxTab) => {
    // Leave "open in a new browser tab" to the browser.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    startSwitch(() => {
      setShownTab(id);
      router.push(hrefFor(id));
    });
  };
  const tabs: Array<{ id: InboxTab; label: string; count: number }> = [
    { id: "review", label: "Needs review", count: counts.needsReview },
    { id: "imported", label: "Imported", count: counts.imported },
    { id: "skipped", label: "Skipped", count: counts.skipped },
  ];

  return (
    <div>
      <nav className="mb-5 flex gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-900" aria-label="Inbox tabs">
        {tabs.map((t) => (
          <Link
            key={t.id}
            href={hrefFor(t.id)}
            onClick={(e) => switchTo(e, t.id)}
            aria-current={shownTab === t.id ? "page" : undefined}
            className={cn(
              "flex min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-1 py-2.5 text-[13px] sm:gap-2 sm:px-3 sm:py-2 sm:text-sm font-medium transition",
              shownTab === t.id
                ? "bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100"
                : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            )}
          >
            {t.id === "review" ? (
              <>
                <span className="sm:hidden">Review</span>
                <span className="hidden sm:inline">{t.label}</span>
              </>
            ) : (
              t.label
            )}
            <span
              className={cn(
                "rounded-full px-1.5 text-xs tabular-nums",
                t.id === "review" && t.count > 0
                  ? "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200"
                  : "bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300"
              )}
            >
              {t.count}
            </span>
          </Link>
        ))}
      </nav>

      {switching ? (
        <div role="status" className="flex justify-center py-20">
          <Loader2 className="h-8 w-8 animate-spin text-brand-600 dark:text-brand-400" />
          <span className="sr-only">Loading</span>
        </div>
      ) : null}

      {/* Hidden, not removed: half-filled forms survive if the switch fails. */}
      <div hidden={switching}>
        {tab === "skipped" && counts.skipped > 0 ? <RecheckSkipped /> : null}

        {tab === "review" ? (
          <BulkBar
            items={items}
            ticked={ticked}
            paged={list.pageCount > 1}
            show={canSelect}
            onTick={(ids) => setTicked(new Set(ids))}
          />
        ) : null}

        {items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
            {tab === "review"
              ? "Nothing to review. You're all caught up."
              : tab === "imported"
                ? "No emails imported yet. New ones appear after the next sync."
                : "No skipped emails."}
          </div>
        ) : (
          <ul className="space-y-3">
            {items.map((item) =>
              tab === "review" ? (
                <ReviewItem
                  key={item.id}
                  item={item}
                  baseCurrency={baseCurrency}
                  ticked={ticked.has(item.id)}
                  onTick={canSelect ? (on) => toggle(item.id, on) : undefined}
                />
              ) : (
                <HistoryItem key={item.id} item={item} />
              )
            )}
          </ul>
        )}
        <Pager
          className="mt-4"
          page={list.page}
          pageCount={list.pageCount}
          total={list.total}
          hrefFor={(p) => hrefFor(tab, p)}
        />
      </div>
    </div>
  );
}

/** Has to be looked at on its own, so "Add" for several leaves it in the list. */
function needsAnswer(item: ImportedEmailItem): boolean {
  const { draft } = item;
  return (
    !draft ||
    !(draft.amount > 0) ||
    !isSupportedCurrency(draft.currency) ||
    item.askCounting ||
    Boolean(item.otherHalf || item.duplicateOf)
  );
}

const emails = (n: number) => `${n} email${n === 1 ? "" : "s"}`;

/** Select several emails, then add or dismiss them together. */
function BulkBar({
  items,
  ticked,
  paged,
  show,
  onTick,
}: {
  items: ImportedEmailItem[];
  ticked: ReadonlySet<string>;
  paged: boolean;
  show: boolean;
  onTick: (ids: string[]) => void;
}) {
  const router = useRouter();
  const [action, setAction] = useState<"add" | "dismiss" | null>(null);
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  useRedraw(message);

  // Emails handled one by one, or on another page, no longer count.
  const selected = items.filter((i) => ticked.has(i.id));
  const ready = selected.filter((i) => !needsAnswer(i));
  const waiting = selected.length - ready.length;
  const all = selected.length === items.length;

  const run = (what: "add" | "dismiss") => {
    const ids = (what === "add" ? ready : selected).map((i) => i.id);
    setAction(what);
    startTransition(async () => {
      setMessage(null);
      const res = await bulkReviewAction({ ids, action: what }).catch(() => null);
      if (!res?.ok) {
        setMessage({ ok: false, text: res?.error ?? "Something went wrong. Please try again." });
        return;
      }
      onTick([]);
      const left = res.left
        ? ` ${emails(res.left)} may be a duplicate or need${res.left === 1 ? "s" : ""} an answer from you, so ${res.left === 1 ? "it's" : "they're"} still here.`
        : "";
      setMessage({
        ok: true,
        text:
          what === "add"
            ? `${emails(res.done)} added to your transactions.${left}`
            : `${emails(res.done)} dismissed. You can bring them back from Skipped.`,
      });
      router.refresh();
    });
  };

  const button =
    "inline-flex min-h-10 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-60 sm:flex-none";

  return (
    <>
      <p role="status" className={cn(message && "mb-3 text-sm", message?.ok ? "text-emerald-700 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>
        {message?.text}
      </p>
      {show ? (
        // Sticks right under the top bar. On phones <main> scrolls and its padding
        // already clears that bar.
        <div className="sticky -top-2 z-10 mb-3 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 shadow-md sm:px-5 md:top-[4.5rem] dark:border-slate-700 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <label className="flex min-h-10 cursor-pointer items-center gap-3 text-sm font-medium">
              <input
                type="checkbox"
                checked={all}
                ref={(el) => {
                  if (el) el.indeterminate = selected.length > 0 && !all;
                }}
                disabled={pending}
                onChange={() => onTick(all ? [] : items.map((i) => i.id))}
                className="h-4 w-4"
              />
              {selected.length ? `${selected.length} selected` : paged ? `Select all ${items.length} on this page` : "Select all"}
            </label>
            {selected.length ? (
              <div className="flex w-full gap-2 sm:w-auto">
                <button
                  type="button"
                  onClick={() => run("add")}
                  disabled={pending || ready.length === 0}
                  className={cn(button, "bg-brand-600 text-white hover:bg-brand-700")}
                >
                  {pending && action === "add" ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  Add {ready.length}
                </button>
                <button
                  type="button"
                  onClick={() => run("dismiss")}
                  disabled={pending}
                  className={cn(button, "border border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800")}
                >
                  {pending && action === "dismiss" ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-4 w-4" />}
                  Not an expense
                </button>
              </div>
            ) : null}
          </div>
          {waiting ? (
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              {waiting} of these need{waiting === 1 ? "s" : ""} an answer from you, so Add leaves {waiting === 1 ? "it" : "them"} here.
            </p>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

function RecheckSkipped() {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  const recheck = () =>
    startTransition(async () => {
      setMessage(null);
      const res = await recheckSkippedEmailsAction();
      if (!res.ok) setMessage(res.error);
      else {
        setMessage("Reading them again in the background. This page updates when it's done.");
        announceSyncStarted();
      }
    });

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3 dark:border-slate-800 dark:bg-slate-900">
      <p className="text-sm text-slate-600 dark:text-slate-400" aria-live="polite">
        {message ?? "Missing an expense? Read the skipped emails again."}
      </p>
      <button
        type="button"
        disabled={pending}
        onClick={recheck}
        className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 sm:w-auto dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
      >
        {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
        {pending ? "Checking…" : "Re-check skipped"}
      </button>
    </div>
  );
}

function EmailHeader({ item }: { item: ImportedEmailItem }) {
  const sender = item.from.replace(/<[^>]+>/, "").replace(/"/g, "").trim() || item.from;
  return (
    <div className="min-w-0">
      <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{item.subject}</p>
      <p className="truncate text-xs text-slate-500 dark:text-slate-400">
        {sender} · {formatDate(item.receivedAt)}
      </p>
    </div>
  );
}

function ReviewItem({
  item,
  baseCurrency,
  ticked,
  onTick,
}: {
  item: ImportedEmailItem;
  baseCurrency: string;
  ticked: boolean;
  /** Left out when there is nothing to select together. */
  onTick?: (on: boolean) => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [count, setCount] = useState(false);

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, label: string) =>
    startTransition(async () => {
      setError(null);
      const res = await fn();
      if (!res.ok) setError(res.error ?? "Something went wrong.");
      else {
        setDone(label);
        router.refresh();
      }
    });

  const draft = item.draft ?? {
    type: "expense" as const,
    amount: 0,
    currency: baseCurrency,
    category: "Uncategorized",
    date: item.receivedAt,
  };
  // Without a usable amount and currency there's nothing to add in one tap.
  const canAddAsIs = draft.amount > 0 && isSupportedCurrency(draft.currency);
  const [editing, setEditing] = useState(!canAddAsIs);

  if (done) {
    return (
      <li className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-5 py-3 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
        <CheckCircle2 className="h-4 w-4 text-emerald-500" />
        {done}
      </li>
    );
  }

  return (
    <li
      className={cn(
        "rounded-2xl border bg-white p-4 shadow-sm sm:p-5 dark:bg-slate-900",
        ticked ? "border-brand-500" : "border-slate-200 dark:border-slate-800"
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          {onTick ? (
            <span className="tap-target flex shrink-0 pt-0.5">
              <input
                type="checkbox"
                checked={ticked}
                onChange={(e) => onTick(e.target.checked)}
                aria-label={`Select ${item.subject}`}
                className="relative z-[1] h-4 w-4 cursor-pointer"
              />
            </span>
          ) : null}
          <EmailHeader item={item} />
        </div>
        <p className="shrink-0 text-right font-semibold tabular-nums">
          {draft.amount > 0 ? (
            <>
              {draft.type === "income" ? "+" : draft.type === "expense" ? "−" : ""}
              {formatCurrency(draft.amount, draft.currency)}
            </>
          ) : null}
        </p>
      </div>

      {item.askCounting ? (
        <fieldset className="mt-3 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-900 dark:border-brand-900 dark:bg-brand-950/40 dark:text-brand-100">
          <legend className="sr-only">Should this money count?</legend>
          <p className="flex items-center gap-2 font-semibold">
            <EyeOff className="h-4 w-4 shrink-0" />
            Should this count as real {draft.type === "income" ? "income" : "spending"}?
          </p>
          <p className="mt-0.5 text-xs opacity-80">
            It looks like money inside a store wallet that never becomes cash. Your answer is remembered for similar emails.
          </p>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5">
            <label className="flex items-center gap-2">
              <input type="radio" name={`count-${item.id}`} checked={!count} onChange={() => setCount(false)} />
              No, just keep it in my history
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name={`count-${item.id}`} checked={count} onChange={() => setCount(true)} />
              Yes, count it
            </label>
          </div>
        </fieldset>
      ) : item.otherHalf ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-900 dark:border-brand-900 dark:bg-brand-950/40 dark:text-brand-100">
          <div className="flex min-w-0 flex-1 basis-60 items-start gap-2">
            <ArrowLeftRight className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0">
              <p className="font-semibold">Is this a self transfer?</p>
              <p className="text-xs opacity-80">
                {formatCurrency(draft.amount, draft.currency)} also{" "}
                {item.otherHalf.type === "income" ? "came in" : item.otherHalf.type === "expense" ? "went out" : "moved"} on{" "}
                {formatDate(item.otherHalf.date)}: {item.otherHalf.label}
                {item.otherHalf.inReview ? " (also in this inbox)" : ""}. If not, add it below.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              run(() => confirmSelfTransferAction(item.id), "Saved as one self transfer. It won't count as spending or income.")
            }
            className="shrink-0 rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
          >
            Yes, self transfer
          </button>
        </div>
      ) : item.reason ? (
        <p
          className={cn(
            "mt-3 flex items-center gap-2 rounded-lg px-3 py-2 text-xs",
            item.duplicateOf
              ? "bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-300"
              : "bg-slate-50 text-slate-600 dark:bg-slate-800/60 dark:text-slate-300"
          )}
        >
          {item.duplicateOf ? <Copy className="h-3.5 w-3.5 shrink-0" /> : <AlertTriangle className="h-3.5 w-3.5 shrink-0" />}
          {item.reason}
          {item.duplicateOf ? ". If it's the same payment, choose “Not an expense”." : ""}
        </p>
      ) : null}

      {item.snippet ? (
        <p className="mt-3 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">“{item.snippet}”</p>
      ) : null}

      {error ? <p className="mt-3 text-sm text-rose-600 dark:text-rose-400">{error}</p> : null}

      {editing ? (
        <div className="mt-4">
          <DraftReviewForm
            compact
            draft={draft}
            baseCurrency={baseCurrency}
            source="email"
            confirmLabel="Add transaction"
            submit={(confirmed) => approveImportedEmailAction(item.id, confirmed, item.askCounting ? count : undefined)}
            onCancel={canAddAsIs ? () => setEditing(false) : undefined}
            onSaved={() => {
              setDone("Added to your transactions.");
              router.refresh();
            }}
          />
        </div>
      ) : (
        <>
          <p className="mt-3 text-sm text-slate-700 dark:text-slate-200">
            <span className="font-medium">{draft.merchant || draft.description || "Unknown merchant"}</span>
            <span className="text-slate-500 dark:text-slate-400">
              {" "}
              · {draft.category} · {formatDate(draft.date)}
              {draft.paymentMethod ? ` · ${PAYMENT_METHOD_LABELS[draft.paymentMethod]}` : ""}
            </span>
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:flex">
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                run(
                  () =>
                    approveImportedEmailAction(
                      item.id,
                      {
                        type: draft.type,
                        amount: draft.amount,
                        currency: draft.currency,
                        category: draft.category || "Uncategorized",
                        merchant: draft.merchant,
                        description: draft.description?.slice(0, 280),
                        date: draft.date,
                        paymentMethod: draft.paymentMethod,
                        source: "email",
                      },
                      item.askCounting ? count : undefined
                    ),
                  "Added to your transactions."
                )
              }
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
            >
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              Add
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => setEditing(true)}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              <Pencil className="h-4 w-4" />
              Edit first
            </button>
          </div>
        </>
      )}

      <div className="mt-2 grid grid-cols-2 gap-2 text-sm text-slate-500 dark:text-slate-400 sm:flex">
        <button
          type="button"
          disabled={pending}
          onClick={() => run(() => dismissImportedEmailAction(item.id), "Dismissed.")}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 font-medium hover:bg-rose-50 hover:text-rose-600 disabled:opacity-60 dark:hover:bg-rose-950/40"
        >
          <X className="h-4 w-4" />
          Not an expense
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => run(() => ignoreSenderAction(item.id), "Sender ignored. Their emails won't be imported.")}
          title="Never import from this sender"
          className="inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 font-medium hover:bg-slate-100 hover:text-slate-800 disabled:opacity-60 dark:hover:bg-slate-800 dark:hover:text-slate-200"
        >
          <Ban className="h-4 w-4" />
          Ignore sender
        </button>
      </div>
    </li>
  );
}

function HistoryItem({ item }: { item: ImportedEmailItem }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const d = item.draft;
  const isImported = item.status === "imported" || item.status === "approved";

  return (
    <li className="flex items-start justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 max-sm:flex-col max-sm:items-stretch max-sm:gap-1 sm:px-5 sm:py-4 dark:border-slate-800 dark:bg-slate-900">
      <div className="min-w-0 flex-1">
        <EmailHeader item={item} />
        <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
          {isImported ? (
            <>
              {item.extractor === "ai" ? <Sparkles className="h-3 w-3" /> : null}
              {item.status === "approved" ? "Approved by you" : "Imported automatically"}
              {d?.category ? ` · ${d.category}` : ""}
            </>
          ) : (
            <>
              <MailX className="h-3 w-3" />
              {item.reason ?? (item.status === "dismissed" ? "Dismissed" : "Skipped")}
            </>
          )}
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-start gap-1 sm:items-end">
        {isImported && d?.amount ? (
          <span className="text-sm font-semibold tabular-nums">
            {d.type === "income" ? "+" : "−"}
            {formatCurrency(d.amount, d.currency)}
          </span>
        ) : null}
        {!isImported ? (
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                await restoreImportedEmailAction(item.id);
                router.refresh();
              })
            }
            className="-ml-2 inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-brand-600 sm:ml-0 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-brand-950/40"
          >
            {pending ? <Loader2 className="h-3 w-3 animate-spin" /> : <RotateCcw className="h-3 w-3" />}
            This is an expense
          </button>
        ) : null}
      </div>
    </li>
  );
}
