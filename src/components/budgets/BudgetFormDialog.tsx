"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { X } from "lucide-react";
import { useFormErrors } from "@/lib/hooks/useFormErrors";
import { FieldError } from "@/components/ui/FieldError";
import { LIMITS, validateBudget } from "@/lib/validation/forms";
import { cn } from "@/lib/utils/cn";
import {
  createBudget,
  updateBudget,
  type BudgetActionResult,
} from "@/actions/budgets";
import type { BudgetSummary } from "@/lib/budgets/queries";
import { BUDGET_PERIODS, SUGGESTED_CATEGORIES } from "./constants";
import {
  SUPPORTED_CURRENCIES,
  normalizeCurrency,
} from "@/lib/constants/currencies";

interface BudgetFormDialogProps {
  open: boolean;
  onClose: () => void;
  initial?: BudgetSummary | null;
  defaultCurrency: string;
}

const EMPTY_RESULT: BudgetActionResult = { ok: false };

/**
 * Modal form used for both creating a new envelope and editing an existing
 * one. Checked in the browser first, then saved with the server action.
 */
export function BudgetFormDialog(props: BudgetFormDialogProps) {
  // Mounted fresh each time, so nothing carries over from the last budget.
  return props.open ? <BudgetFormBody {...props} /> : null;
}

function BudgetFormBody({ onClose, initial, defaultCurrency }: BudgetFormDialogProps) {
  const isEdit = Boolean(initial);
  const [result, setResult] = useState<BudgetActionResult>(EMPTY_RESULT);
  const [pending, startTransition] = useTransition();
  const [period, setPeriod] = useState<BudgetSummary["period"]>(initial?.period ?? "monthly");
  const { errors, check, formProps } = useFormErrors(validateBudget);
  const errorFor = (name: string) => errors[name] ?? result.fieldErrors?.[name];
  const titleId = useId();

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!check(e.currentTarget)) return;
    const data = new FormData(e.currentTarget);
    data.set("alertThreshold", String(Number(data.get("alertPercent")) / 100));
    startTransition(async () => {
      const res = initial
        ? await updateBudget(initial.id, undefined, data)
        : await createBudget(undefined, data);
      if (res.ok) onClose();
      else setResult(res);
    });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-slate-950/40 p-4 backdrop-blur-sm sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <h2 id={titleId} className="text-base font-semibold tracking-tight">
            {isEdit ? "Edit budget" : "New budget"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form {...formProps} onSubmit={handleSubmit} className="space-y-4 px-5 py-5">
          <Field label="Name" error={errorFor("name")}>
            <input
              name="name"
              type="text"
              maxLength={LIMITS.budgetName}
              placeholder="e.g. Weekend dining"
              defaultValue={initial?.name ?? ""}
              className={inputClass(!!errorFor("name"))}
            />
          </Field>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Category" error={errorFor("category")}>
              <input
                name="category"
                type="text"
                list="budget-category-options"
                defaultValue={initial?.category ?? ""}
                placeholder="Pick or type"
                className={inputClass(!!errorFor("category"))}
              />
              <datalist id="budget-category-options">
                {SUGGESTED_CATEGORIES.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </Field>

            <Field label="Period" error={errorFor("period")}>
              <select
                name="period"
                required
                value={period}
                onChange={(e) =>
                  setPeriod(e.target.value as BudgetSummary["period"])
                }
                className={inputClass(!!errorFor("period"))}
              >
                {BUDGET_PERIODS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Limit" error={errorFor("limit")}>
              <input
                name="limit"
                type="number"
                min={1}
                step="0.01"
                inputMode="decimal"
                placeholder="5000"
                defaultValue={initial?.limit ?? ""}
                className={inputClass(!!errorFor("limit"))}
              />
            </Field>

            <Field label="Currency" error={errorFor("currency")}>
              <select
                name="currency"
                defaultValue={normalizeCurrency(
                  initial?.currency,
                  normalizeCurrency(defaultCurrency)
                )}
                className={inputClass(!!errorFor("currency"))}
              >
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Start date" error={errorFor("startDate")}>
              <input
                name="startDate"
                type="date"
                defaultValue={toDateInput(initial?.startDate) ?? todayIso()}
                className={inputClass(!!errorFor("startDate"))}
              />
            </Field>

            {period === "custom" ? (
              <Field label="End date" error={errorFor("endDate")}>
                <input
                  name="endDate"
                  type="date"
                  defaultValue={toDateInput(initial?.endDate) ?? ""}
                  className={inputClass(!!errorFor("endDate"))}
                />
              </Field>
            ) : (
              <Field label="Alert me at (%)" hint="We tell you when this much is used" error={errorFor("alertPercent")}>
                <input
                  name="alertPercent"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={100}
                  defaultValue={Math.round((initial?.alertThreshold ?? 0.8) * 100)}
                  className={inputClass(!!errorFor("alertPercent"))}
                />
              </Field>
            )}
          </div>

          {period === "custom" ? (
            <Field label="Alert me at (%)" hint="We tell you when this much is used" error={errorFor("alertPercent")}>
              <input
                name="alertPercent"
                type="number"
                inputMode="numeric"
                min={1}
                max={100}
                defaultValue={Math.round((initial?.alertThreshold ?? 0.8) * 100)}
                className={inputClass(!!errorFor("alertPercent"))}
              />
            </Field>
          ) : null}

          <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              name="rolloverUnused"
              defaultChecked={initial?.rolloverUnused ?? false}
              className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500 dark:border-slate-600 dark:bg-slate-800"
            />
            Roll over unused amount to next period
          </label>

          {result.error && !Object.keys(errors).length ? (
            <p className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
              {result.error}
            </p>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={pending}
              className="inline-flex items-center justify-center rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {pending ? "Saving..." : isEdit ? "Save changes" : "Create budget"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
        {label}
      </span>
      {children}
      {error ? (
        <FieldError>{error}</FieldError>
      ) : hint ? (
        <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">
          {hint}
        </span>
      ) : null}
    </label>
  );
}

function inputClass(hasError: boolean): string {
  return cn(
    "block w-full rounded-lg border bg-white px-3 py-2 text-sm shadow-sm transition placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500/40 dark:bg-slate-900",
    hasError
      ? "border-rose-400 dark:border-rose-500"
      : "border-slate-200 dark:border-slate-700"
  );
}

function todayIso(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function toDateInput(value?: string | null): string | null {
  if (!value) return null;
  try {
    return new Date(value).toISOString().slice(0, 10);
  } catch {
    return null;
  }
}
