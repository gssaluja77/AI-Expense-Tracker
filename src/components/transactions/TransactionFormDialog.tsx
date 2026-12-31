"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { X, Loader2, Merge } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { useFormErrors } from "@/lib/hooks/useFormErrors";
import { FieldError } from "@/components/ui/FieldError";
import { validateTransaction } from "@/lib/validation/forms";
import { toDateInputValue } from "@/lib/utils/format";
import {
  createTransactionAction,
  updateTransactionAction,
  type ActionResult,
} from "@/actions/transactions";
import type { TransactionListItem } from "@/lib/transactions/queries";
import {
  SUPPORTED_CURRENCIES,
  normalizeCurrency,
} from "@/lib/constants/currencies";
import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  SELF_TRANSFER_HINT,
  TRANSFER_CATEGORY,
  needsTransferCategory,
} from "@/lib/constants/payment-methods";

type PaymentMethod = NonNullable<TransactionListItem["paymentMethod"]>;
type TxType = TransactionListItem["type"];

interface TransactionFormDialogProps {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  /** Editing only: this and another entry are the same payment. */
  onMerge?: (transaction: TransactionListItem) => void;
  /** When provided the dialog acts as an editor, otherwise a creator. */
  transaction?: TransactionListItem | null;
  baseCurrency: string;
  categorySuggestions: string[];
}

/** Mounted fresh each time it opens, so no state leaks between transactions. */
export function TransactionFormDialog(props: TransactionFormDialogProps) {
  return props.open ? <TransactionFormDialogBody {...props} /> : null;
}

function TransactionFormDialogBody({
  onClose,
  onSaved,
  onMerge,
  transaction,
  baseCurrency,
  categorySuggestions,
}: TransactionFormDialogProps) {
  const isEdit = !!transaction;
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [pending, startTransition] = useTransition();
  const { errors, check, formProps } = useFormErrors(validateTransaction);
  const errorFor = (name: string) => errors[name] ?? fieldErrors[name]?.[0];
  const [type, setType] = useState<TxType>(transaction?.type ?? "expense");
  const [method, setMethod] = useState<PaymentMethod | "">(transaction?.paymentMethod ?? "");
  /** Merging uses the saved entry, so typed changes have to be saved first. */
  const [changed, setChanged] = useState(false);
  const categoryRef = useRef<HTMLInputElement>(null);

  // A self transfer is always a transfer, so the two fields move together.
  const changeMethod = (next: PaymentMethod | "") => {
    setMethod(next);
    if (next !== "self_transfer") return;
    setType("transfer");
    const category = categoryRef.current;
    if (category && needsTransferCategory(category.value)) category.value = TRANSFER_CATEGORY;
  };
  const changeType = (next: TxType) => {
    setType(next);
    setChanged(true);
    if (next !== "transfer" && method === "self_transfer") setMethod("");
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !pending) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pending, onClose]);

  const defaults = {
    amount: transaction?.amount?.toString() ?? "",
    currency: normalizeCurrency(
      transaction?.currency ?? baseCurrency,
      normalizeCurrency(baseCurrency)
    ),
    category: transaction?.category ?? "",
    merchant: transaction?.merchant ?? "",
    description: transaction?.description ?? "",
    notes: transaction?.notes ?? "",
    tags: (transaction?.tags ?? []).join(", "),
    date: toDateInputValue(transaction?.date ?? new Date()),
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (!check(form)) return;
    const data = new FormData(form);

    startTransition(async () => {
      let res: ActionResult<{ id: string }>;
      if (isEdit && transaction) {
        data.set("id", transaction.id);
        res = await updateTransactionAction(data);
      } else {
        res = await createTransactionAction(data);
      }

      if (!res.ok) {
        setError(res.error);
        setFieldErrors(res.fieldErrors ?? {});
        return;
      }
      setError(null);
      setFieldErrors({});
      onSaved();
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tx-form-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !pending) onClose();
      }}
    >
      <div className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:rounded-2xl dark:border-slate-800 dark:bg-slate-950">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white/95 px-5 py-4 backdrop-blur dark:border-slate-800 dark:bg-slate-950/95">
          <h2 id="tx-form-title" className="text-lg font-semibold">
            {isEdit ? "Edit transaction" : "New transaction"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 dark:hover:bg-slate-900 dark:hover:text-slate-100"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form {...formProps} onInput={() => setChanged(true)} onSubmit={handleSubmit} className="space-y-4 px-5 py-5">
          <TypeSelector value={type} onChange={changeType} />

          <div className="grid grid-cols-3 gap-3">
            <Field
              label="Amount"
              className="col-span-2"
              error={errorFor("amount")}
            >
              <input
                name="amount"
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                defaultValue={defaults.amount}
                className={inputClass(!!errorFor("amount"))}
                placeholder="0.00"
                autoFocus
              />
            </Field>
            <Field label="Currency" error={errorFor("currency")}>
              <select
                name="currency"
                defaultValue={defaults.currency}
                className={inputClass(!!errorFor("currency"))}
              >
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.symbol} {c.code}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <Field label="Category" error={errorFor("category")}>
            <input
              ref={categoryRef}
              name="category"
              list="tx-categories"
              defaultValue={defaults.category}
              className={inputClass(!!errorFor("category"))}
              placeholder="e.g. Food"
            />
            <datalist id="tx-categories">
              {categorySuggestions.map((c) => (
                <option key={c} value={c} />
              ))}
              {DEFAULT_CATEGORIES.filter(
                (c) => !categorySuggestions.includes(c)
              ).map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Merchant" error={errorFor("merchant")}>
              <input
                name="merchant"
                type="text"
                defaultValue={defaults.merchant}
                className={inputClass(!!errorFor("merchant"))}
                placeholder="Where did you spend?"
              />
            </Field>
            <Field label="Date" error={errorFor("date")}>
              <input
                name="date"
                type="date"
                defaultValue={defaults.date}
                className={inputClass(!!errorFor("date"))}
              />
            </Field>
          </div>

          <Field
            label="Payment method"
            hint={method === "self_transfer" ? SELF_TRANSFER_HINT : undefined}
            error={errorFor("paymentMethod")}
          >
            <select
              name="paymentMethod"
              value={method}
              onChange={(e) => changeMethod(e.target.value as PaymentMethod | "")}
              className={inputClass(!!errorFor("paymentMethod"))}
            >
              <option value="">Not set</option>
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_METHOD_LABELS[m]}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Description" error={errorFor("description")}>
            <input
              name="description"
              type="text"
              defaultValue={defaults.description}
              className={inputClass(!!errorFor("description"))}
              placeholder="Optional"
            />
          </Field>

          <Field
            label="Tags"
            hint="Comma-separated, e.g. work, reimbursable"
            error={errorFor("tags")}
          >
            <input
              name="tags"
              type="text"
              defaultValue={defaults.tags}
              className={inputClass(!!errorFor("tags"))}
            />
          </Field>

          <Field label="Notes" error={errorFor("notes")}>
            <textarea
              name="notes"
              rows={2}
              defaultValue={defaults.notes}
              className={cn(inputClass(!!errorFor("notes")), "resize-y")}
              placeholder="Anything else?"
            />
          </Field>

          {error ? (
            <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            {transaction && onMerge ? (
              <div className="w-full sm:mr-auto sm:w-auto">
                <button
                  type="button"
                  onClick={() => onMerge(transaction)}
                  disabled={pending || changed}
                  aria-describedby={changed ? "merge-hint" : undefined}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 sm:w-auto dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Merge className="h-4 w-4" />
                  Merge with another
                </button>
                {changed ? (
                  <p id="merge-hint" className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Save your changes first to merge.
                  </p>
                ) : null}
              </div>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              disabled={pending}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={pending}
              className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 disabled:opacity-60"
            >
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {isEdit ? "Save changes" : "Add transaction"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

const DEFAULT_CATEGORIES = [
  "Food",
  "Groceries",
  "Transport",
  "Rent",
  "Utilities",
  "Shopping",
  "Entertainment",
  "Health",
  "Travel",
  "Subscriptions",
  "Salary",
  "Investments",
  "Transfers",
  "Uncategorized",
];

function TypeSelector({ value, onChange }: { value: TxType; onChange: (type: TxType) => void }) {
  const options: { value: TxType; label: string }[] = [
    { value: "expense", label: "Expense" },
    { value: "income", label: "Income" },
    { value: "transfer", label: "Transfer" },
  ];
  return (
    <div>
      <input type="hidden" name="type" value={value} />
      <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/60 p-1 text-xs font-medium dark:border-slate-800 dark:bg-slate-900/60">
        {options.map((opt) => (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={cn(
              "rounded-lg px-3 py-1.5 transition",
              value === opt.value
                ? "bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-slate-100"
                : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            )}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Field({
  label,
  hint,
  error,
  className,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={cn("flex flex-col gap-1", className)}>
      <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
        {label}
      </span>
      {children}
      {error ? (
        <FieldError>{error}</FieldError>
      ) : hint ? (
        <span className="text-xs text-slate-500 dark:text-slate-400">{hint}</span>
      ) : null}
    </label>
  );
}

function inputClass(hasError: boolean) {
  return cn(
    "w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:ring-2 dark:bg-slate-950 dark:text-slate-200",
    hasError
      ? "border-rose-400 focus:border-rose-500 focus:ring-rose-200 dark:border-rose-700 dark:focus:ring-rose-900/50"
      : "border-slate-200 focus:border-brand-500 focus:ring-brand-200 dark:border-slate-800 dark:focus:ring-brand-900/50"
  );
}
