"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Divide, Loader2, Plus, Trash2, Users, X } from "lucide-react";
import { FieldError } from "@/components/ui/FieldError";
import { validateSplitRows } from "@/lib/validation/forms";
import { formatCurrency } from "@/lib/utils/format";
import { setTransactionSplitsAction } from "@/actions/splits";
import type { TransactionListItem } from "@/lib/transactions/queries";

interface SplitDialogProps {
  transaction: TransactionListItem;
  contacts: string[];
  onClose: () => void;
  onSaved: () => void;
}

interface RowState {
  name: string;
  share: string;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Split an expense you paid: list who owes you and how much. Your own share
 * is whatever is left. Settling up happens on the Splits page.
 */
export function SplitDialog({ transaction, contacts, onClose, onSaved }: SplitDialogProps) {
  const tx = transaction;
  const [rows, setRows] = useState<RowState[]>(() =>
    tx.shared.splits.length
      ? tx.shared.splits.map((s) => ({ name: s.name, share: String(s.share) }))
      : [{ name: "", share: "" }]
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !pending) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pending, onClose]);

  const othersTotal = useMemo(
    () => rows.reduce((sum, r) => sum + (Number(r.share) > 0 ? Number(r.share) : 0), 0),
    [rows]
  );
  const yourShare = round2(tx.amount - othersTotal);
  const money = (n: number) => formatCurrency(n, tx.currency);

  const update = (i: number, patch: Partial<RowState>) =>
    setRows((prev) => prev.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const splitEqually = () => {
    // Every row counts, named yet or not: each of them gets this amount.
    const people = rows.length;
    // Everyone including you pays the same; you absorb rounding pennies.
    const each = Math.floor((tx.amount / (people + 1)) * 100) / 100;
    setRows((prev) => prev.map((r) => ({ ...r, share: String(each) })));
  };

  // Shown after the first try, then kept up to date while typing.
  const [showErrors, setShowErrors] = useState(false);
  const rowErrors = useMemo(() => validateSplitRows(rows), [rows]);
  const listRef = useRef<HTMLDivElement>(null);

  const save = (clear = false) => {
    if (!clear && rowErrors.some((e) => e.name || e.share)) {
      setError(null);
      setShowErrors(true);
      const i = rowErrors.findIndex((e) => e.name || e.share);
      listRef.current?.querySelectorAll<HTMLInputElement>("input")[i * 2 + (rowErrors[i].name ? 0 : 1)]?.focus();
      return;
    }
    startTransition(async () => {
      setError(null);
      const splits = clear
        ? []
        : rows
            .filter((r) => r.name.trim() || r.share)
            .map((r) => ({ name: r.name.trim(), share: Number(r.share) }));
      const res = await setTransactionSplitsAction({ transactionId: tx.id, splits });
      if (!res.ok) setError(res.error);
      else onSaved();
    });
  };

  const input =
    "min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm shadow-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200 dark:border-slate-800 dark:bg-slate-950 dark:focus:ring-brand-900/50";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="split-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !pending) onClose();
      }}
    >
      <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950 sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 id="split-title" className="flex items-center gap-2 text-lg font-semibold">
              <Users className="h-5 w-5" />
              Split expense
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {tx.merchant || tx.description || tx.category} · {money(tx.amount)}, you paid, friends owe you
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={pending} aria-label="Close" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-900">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div ref={listRef} className="space-y-3 px-5 py-5">
          <datalist id="split-contacts">
            {contacts.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>

          {rows.map((row, i) => (
            <div key={i}>
            <div className="flex items-center gap-2">
              <input
                className={`${input} flex-1`}
                placeholder="Name"
                list="split-contacts"
                value={row.name}
                onChange={(e) => update(i, { name: e.target.value })}
                aria-label={`Person ${i + 1} name`}
                aria-invalid={showErrors && Boolean(rowErrors[i].name)}
              />
              <input
                className={`${input} w-28 shrink-0 text-right tabular-nums sm:w-32`}
                placeholder="0.00"
                inputMode="decimal"
                type="number"
                min="0"
                step="0.01"
                // Scrolling over a focused number field would change the amount.
                onWheel={(e) => e.currentTarget.blur()}
                value={row.share}
                onChange={(e) => update(i, { share: e.target.value })}
                aria-label={`Person ${i + 1} owes`}
                aria-invalid={showErrors && Boolean(rowErrors[i].share)}
              />
              <button
                type="button"
                onClick={() => setRows((prev) => (prev.length > 1 ? prev.filter((_, j) => j !== i) : [{ name: "", share: "" }]))}
                className="shrink-0 rounded-lg p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                title="Remove person"
                aria-label={`Remove ${row.name.trim() || `person ${i + 1}`}`}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
            {showErrors && (rowErrors[i].name || rowErrors[i].share) ? (
              <div className="flex justify-between gap-3 pr-10">
                <FieldError>{rowErrors[i].name}</FieldError>
                <span className="ml-auto text-right">
                  <FieldError>{rowErrors[i].share}</FieldError>
                </span>
              </div>
            ) : null}
            </div>
          ))}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setRows((prev) => [...prev, { name: "", share: "" }])}
              disabled={rows.length >= 20}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-900"
            >
              <Plus className="h-4 w-4" />
              Add person
            </button>
            <button
              type="button"
              onClick={splitEqually}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-900"
            >
              <Divide className="h-4 w-4" />
              Split equally with me
            </button>
          </div>

          <div className="rounded-xl bg-slate-50 px-4 py-3 text-sm dark:bg-slate-900">
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Friends owe you</span>
              <span className="font-semibold tabular-nums">{money(round2(othersTotal))}</span>
            </div>
            <div className="mt-1 flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Your share</span>
              <span className={`font-semibold tabular-nums ${yourShare < 0 ? "text-rose-600" : ""}`}>{money(yourShare)}</span>
            </div>
          </div>

          {yourShare < 0 ? (
            <p className="text-sm text-rose-600 dark:text-rose-400">
              Your friends&apos; shares add up to more than {money(tx.amount)}. Lower an amount or remove someone.
            </p>
          ) : null}
          {error ? <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p> : null}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-slate-200 px-5 py-4 dark:border-slate-800">
          {tx.shared.isShared ? (
            <button type="button" onClick={() => save(true)} disabled={pending} className="rounded-lg px-3 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40">
              Remove split
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} disabled={pending} className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-900">
              Cancel
            </button>
            <button type="button" onClick={() => save()} disabled={pending || yourShare < 0} className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Save split
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
