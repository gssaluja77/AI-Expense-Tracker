"use client";

import { useState, useTransition } from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { setCountedAction } from "@/actions/counting";
import { formatCurrency } from "@/lib/utils/format";
import type { TransactionListItem } from "@/lib/transactions/queries";

/** "Don't count this" / "Count this", for one entry or everything like it. */
export function CountingDialog({
  transaction: tx,
  onClose,
  onDone,
}: {
  transaction: TransactionListItem;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const counting = Boolean(tx.uncounted); // currently not counted → offer to count it
  const [similar, setSimilar] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const kind = (tx.uncounted?.was ?? tx.type) === "income" ? "income" : "spending";

  const confirm = () =>
    startTransition(async () => {
      setError(null);
      const res = await setCountedAction({ transactionId: tx.id, counted: counting, similar });
      if (!res.ok) return setError(res.error);
      const n = `${res.changed} ${res.changed === 1 ? "entry" : "entries"}`;
      onDone(counting ? `${n} counted again.` : `${n} no longer counted.`);
    });

  const option = (value: boolean, title: string, sub: string) => (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 px-3 py-2.5 has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50 dark:border-slate-700 dark:has-[:checked]:border-brand-500 dark:has-[:checked]:bg-brand-950/40">
      <input type="radio" name="counting-scope" checked={similar === value} onChange={() => setSimilar(value)} className="mt-1" />
      <span>
        <span className="block font-medium text-slate-800 dark:text-slate-100">{title}</span>
        <span className="block text-xs text-slate-500 dark:text-slate-400">{sub}</span>
      </span>
    </label>
  );

  return (
    <ConfirmDialog
      open
      title={counting ? `Count this as ${kind}?` : `Don't count this as ${kind}?`}
      confirmLabel={counting ? "Count it" : "Don't count it"}
      pending={pending}
      onConfirm={confirm}
      onClose={onClose}
      description={
        <div className="space-y-3">
          <p>
            {tx.merchant || tx.description || tx.category}, {formatCurrency(tx.amount, tx.currency)}.{" "}
            {counting
              ? "It will be included in totals, budgets and charts again."
              : "It stays in your history, but is left out of totals, budgets and charts."}
          </p>
          {option(false, "Only this one", "Nothing else changes.")}
          {tx.merchant
            ? option(true, `All ${kind} from ${tx.merchant}`, "Existing entries and every new one from now on.")
            : null}
          {error ? <p className="text-rose-600 dark:text-rose-400">{error}</p> : null}
        </div>
      }
    />
  );
}
