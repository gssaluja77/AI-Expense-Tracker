"use client";

import { useEffect, useState, useTransition } from "react";
import { ArrowLeft, Loader2, Mail, Merge, Search, X } from "lucide-react";
import { listMergeCandidatesAction, mergeTransactionsAction } from "@/actions/transactions";
import { planMerge, type MergeField, type MergePicks } from "@/lib/transactions/merge-rules";
import type { TransactionListItem } from "@/lib/transactions/queries";
import { formatCurrency, formatDate } from "@/lib/utils/format";

type Tx = TransactionListItem;

const nameOf = (t: Tx) => t.merchant || t.description || t.category;
const FIELD_LABELS: Record<MergeField, string> = {
  amount: "Amount",
  merchant: "Merchant",
  category: "Category",
  date: "Date",
};

function valueOf(t: Tx, field: MergeField): string {
  if (field === "amount") return formatCurrency(t.amount, t.currency);
  if (field === "date") return formatDate(t.date);
  return (field === "merchant" ? t.merchant : t.category) || "Not set";
}

const secondary =
  "rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800";

/** Two entries, one payment: find the other one, then settle the differences. */
export function MergeDialog({
  transaction: tx,
  onClose,
  onMerged,
}: {
  transaction: Tx;
  onClose: () => void;
  onMerged: () => void;
}) {
  const [other, setOther] = useState<Tx | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !pending) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pending, onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="merge-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !pending) onClose();
      }}
    >
      <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950 sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="min-w-0">
            <h2 id="merge-title" className="flex items-center gap-2 text-lg font-semibold">
              <Merge className="h-5 w-5 shrink-0" />
              Merge transactions
            </h2>
            <p className="mt-0.5 break-words text-xs text-slate-500 dark:text-slate-400">
              {nameOf(tx)} · {formatCurrency(tx.amount, tx.currency)} · {formatDate(tx.date)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            aria-label="Close"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {other ? (
          <Differences
            key={other.id}
            tx={tx}
            other={other}
            pending={pending}
            startTransition={startTransition}
            onBack={() => setOther(null)}
            onMerged={onMerged}
          />
        ) : (
          <Picker tx={tx} onPick={setOther} />
        )}
      </div>
    </div>
  );
}

function Picker({ tx, onPick }: { tx: Tx; onPick: (t: Tx) => void }) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{ query: string; items: Tx[]; error?: string } | null>(null);
  const search = query.trim();
  const loading = result?.query !== search;

  useEffect(() => {
    let current = true;
    const timer = setTimeout(
      async () => {
        const res = await listMergeCandidatesAction({ id: tx.id, search }).catch(() => null);
        if (!current) return;
        setResult(
          res?.ok
            ? { query: search, items: res.data }
            : { query: search, items: [], error: res?.error ?? "Could not load your transactions. Please try again." }
        );
      },
      search ? 300 : 0
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [tx.id, search]);

  return (
    <div className="space-y-3 px-5 py-5">
      <p className="text-sm text-slate-600 dark:text-slate-300">Which entry is the same payment?</p>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          maxLength={80}
          aria-label="Search your transactions"
          placeholder="Search older or other entries"
          className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm shadow-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200 dark:border-slate-800 dark:bg-slate-950 dark:focus:ring-brand-900/50"
        />
      </div>
      <div aria-live="polite">
        {loading ? (
          <p className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500 dark:text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin" /> Looking…
          </p>
        ) : result?.error ? (
          <p className="py-6 text-center text-sm text-rose-600 dark:text-rose-400">{result.error}</p>
        ) : result?.items.length ? (
          <ul className="space-y-2">
            {result.items.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => onPick(t)}
                  className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-200 px-4 py-3 text-left transition hover:border-brand-500 hover:bg-brand-50 dark:border-slate-700 dark:hover:border-brand-500 dark:hover:bg-brand-950/40"
                >
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 text-sm font-medium">
                      <span className="truncate">{nameOf(t)}</span>
                      {t.source === "email" ? <Mail aria-label="From Gmail" className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-300" /> : null}
                    </span>
                    <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
                      {formatDate(t.date)} · {t.category}
                      {t.merchant && t.description ? ` · ${t.description}` : ""}
                    </span>
                  </span>
                  <span className="shrink-0 text-sm font-semibold tabular-nums">{formatCurrency(t.amount, t.currency)}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
            {search ? "Nothing found." : "Nothing similar within a week. Search to look further."}
          </p>
        )}
      </div>
    </div>
  );
}

function Differences({
  tx,
  other,
  pending,
  startTransition,
  onBack,
  onMerged,
}: {
  tx: Tx;
  other: Tx;
  pending: boolean;
  startTransition: React.TransitionStartFunction;
  onBack: () => void;
  onMerged: () => void;
}) {
  const plan = planMerge(tx, other);
  const [picks, setPicks] = useState<MergePicks>(plan.picks);
  const [error, setError] = useState<string | null>(null);
  const chosen = (field: MergeField) => valueOf(picks[field] === "other" ? other : tx, field);

  const merge = () =>
    startTransition(async () => {
      setError(null);
      const res = await mergeTransactionsAction({ keepId: tx.id, otherId: other.id, picks });
      if (res.ok) onMerged();
      else setError(res.error);
    });

  return (
    <>
      <div className="space-y-4 px-5 py-5">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {plan.ask.length ? "Pick what's right where they differ." : "Both entries say the same, so there's nothing to choose."}
        </p>
        {plan.ask.map((field) => (
          <fieldset key={field}>
            <legend className="mb-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">{FIELD_LABELS[field]}</legend>
            <div className="grid grid-cols-2 gap-2">
              {([["keep", tx], ["other", other]] as const).map(([side, entry]) => (
                <label
                  key={side}
                  className="flex min-w-0 cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 px-3 py-2.5 text-sm has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500 dark:border-slate-700 dark:has-[:checked]:border-brand-500 dark:has-[:checked]:bg-brand-950/40"
                >
                  <input
                    type="radio"
                    name={`merge-${field}`}
                    checked={picks[field] === side}
                    disabled={pending}
                    onChange={() => setPicks((p) => ({ ...p, [field]: side }))}
                    className="shrink-0"
                  />
                  <span className="min-w-0 break-words font-medium">{valueOf(entry, field)}</span>
                </label>
              ))}
            </div>
          </fieldset>
        ))}

        <div className="rounded-xl bg-slate-50 px-4 py-3 text-sm dark:bg-slate-900">
          <p className="text-xs text-slate-500 dark:text-slate-400">You&apos;ll have one entry</p>
          <div className="mt-1 flex items-baseline justify-between gap-3">
            <span className="min-w-0 break-words font-semibold">{chosen("merchant")}</span>
            <span className="shrink-0 font-semibold tabular-nums">{chosen("amount")}</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {chosen("date")} · {chosen("category")}
          </p>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Notes and tags from both are kept. This can&apos;t be undone.
          </p>
        </div>
        {error ? (
          <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">
            {error}
          </p>
        ) : null}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-slate-200 px-5 py-4 dark:border-slate-800">
        <button type="button" onClick={onBack} disabled={pending} className={`${secondary} inline-flex items-center gap-2`}>
          <ArrowLeft className="h-4 w-4" />
          Back
        </button>
        <button
          type="button"
          onClick={merge}
          disabled={pending}
          className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 disabled:opacity-60"
        >
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Merge className="h-4 w-4" />}
          Merge
        </button>
      </div>
    </>
  );
}
