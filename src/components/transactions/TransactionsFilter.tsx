"use client";

import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Search, SlidersHorizontal, X } from "lucide-react";
import { useFormErrors } from "@/lib/hooks/useFormErrors";
import { FieldError } from "@/components/ui/FieldError";
import { validateDateRange } from "@/lib/validation/forms";
import { cn } from "@/lib/utils/cn";

export interface TransactionFilters {
  search?: string;
  type?: "expense" | "income" | "transfer";
  category?: string;
  show?: "subscriptions" | "split" | "uncounted";
  from?: string; // YYYY-MM-DD
  to?: string; // YYYY-MM-DD
}

const BASE_PATH = "/dashboard/transactions";
const SEARCH_DELAY_MS = 350;

const SHOW_LABELS = {
  subscriptions: "Subscriptions",
  split: "Split with others",
  uncounted: "Not counted",
} as const;

/** The URL is the source of truth for filters. Changing them resets the page. */
function hrefFor(f: TransactionFilters): string {
  const params = new URLSearchParams();
  if (f.search?.trim()) params.set("q", f.search.trim());
  if (f.type) params.set("type", f.type);
  if (f.category) params.set("category", f.category);
  if (f.show) params.set("show", f.show);
  if (f.from) params.set("from", f.from);
  if (f.to) params.set("to", f.to);
  const qs = params.toString();
  return qs ? `${BASE_PATH}?${qs}` : BASE_PATH;
}

interface Chip {
  label: string;
  /** Filters to drop when the chip is removed. */
  clears: Partial<Record<keyof TransactionFilters, undefined>>;
}

/** The search text isn't a chip: it is already visible in the search box. */
function activeChips(f: TransactionFilters): Chip[] {
  const chips: Chip[] = [];
  if (f.type) chips.push({ label: f.type[0].toUpperCase() + f.type.slice(1), clears: { type: undefined } });
  if (f.category) chips.push({ label: f.category, clears: { category: undefined } });
  if (f.show) {
    chips.push({ label: SHOW_LABELS[f.show], clears: { show: undefined } });
  }
  if (f.from || f.to) {
    chips.push({ label: `${f.from || "…"} → ${f.to || "…"}`, clears: { from: undefined, to: undefined } });
  }
  return chips;
}

/**
 * Search box with the filter button inside it. Results follow the typing, and
 * the search is combined with whatever filters are on.
 */
export function TransactionsSearchBar({
  filters,
  categories,
}: {
  filters: TransactionFilters;
  categories: string[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(filters.search ?? "");
  const [pending, startTransition] = useTransition();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** The search the URL has, or is about to have. */
  const applied = useRef(filters.search ?? "");
  const latest = useRef(filters);
  latest.current = filters;

  // Follow outside changes (back button, links), but never our own search
  // arriving late, which would undo letters typed in the meantime.
  useEffect(() => {
    const fromUrl = filters.search ?? "";
    if (fromUrl === applied.current) return;
    clearTimeout(timer.current);
    applied.current = fromUrl;
    setText(fromUrl);
  }, [filters.search]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const search = (value: string) => {
    clearTimeout(timer.current);
    const next = value.trim();
    if (next === applied.current) return;
    applied.current = next;
    startTransition(() => router.replace(hrefFor({ ...latest.current, search: next }), { scroll: false }));
  };
  const onType = (value: string) => {
    setText(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => search(value), SEARCH_DELAY_MS);
  };
  const applyFilters = (next: TransactionFilters) => {
    clearTimeout(timer.current);
    applied.current = text.trim();
    router.push(hrefFor({ ...next, search: text }), { scroll: false });
  };

  const count = activeChips(filters).length;
  const label = count ? `Filters (${count} active)` : "Filters";

  return (
    <>
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          search(text);
        }}
        className="flex h-11 w-full items-center sm:h-10 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm transition focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-200 dark:border-slate-700 dark:bg-slate-950 dark:focus-within:ring-brand-900/50"
      >
        <button
          ref={buttonRef}
          type="button"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          aria-label={label}
          title={label}
          className={cn(
            "flex h-full shrink-0 items-center gap-1.5 border-r px-3 outline-none transition focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500",
            count
              ? "border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100 dark:border-brand-900 dark:bg-brand-950/50 dark:text-brand-300 dark:hover:bg-brand-950"
              : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-slate-100"
          )}
        >
          <SlidersHorizontal className="h-4 w-4" />
          {count ? <span className="text-xs font-semibold tabular-nums">{count}</span> : null}
        </button>
        <input
          type="text"
          enterKeyHint="search"
          value={text}
          onChange={(e) => onType(e.target.value)}
          placeholder="Search merchant, note, tag…"
          aria-label="Search transactions"
          className="h-full min-w-0 flex-1 bg-transparent px-3 text-sm text-slate-900 outline-none placeholder:text-slate-400 dark:text-slate-200"
        />
        <span className="flex h-full w-10 shrink-0 items-center justify-center text-slate-400">
          {pending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : text ? (
            <button
              type="button"
              onClick={() => {
                setText("");
                search("");
              }}
              aria-label="Clear search"
              className="tap-target rounded p-1 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          ) : (
            <Search className="h-4 w-4" />
          )}
        </span>
      </form>
      {open ? (
        <FilterDialog
          filters={filters}
          categories={categories}
          onApply={applyFilters}
          onClose={() => {
            setOpen(false);
            buttonRef.current?.focus();
          }}
        />
      ) : null}
    </>
  );
}

/** Applied filters, each removable without opening the dialog. */
export function ActiveFilterChips({ filters }: { filters: TransactionFilters }) {
  const router = useRouter();
  const chips = activeChips(filters);
  if (!chips.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-2.5 text-xs dark:border-slate-800 sm:px-5">
      {chips.map((chip) => (
        <button
          key={chip.label}
          type="button"
          onClick={() => router.push(hrefFor({ ...filters, ...chip.clears }), { scroll: false })}
          aria-label={`Remove filter ${chip.label}`}
          className="inline-flex max-w-full items-center gap-1 rounded-full bg-slate-100 px-3 py-2 font-medium sm:px-2.5 sm:py-1 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <span className="truncate">{chip.label}</span>
          <X className="h-3 w-3 shrink-0" />
        </button>
      ))}
      <button
        type="button"
        onClick={() => router.push(hrefFor({ search: filters.search }), { scroll: false })}
        className="px-1 py-1 font-medium text-brand-600 hover:text-brand-700 dark:text-brand-300"
      >
        Clear filters
      </button>
    </div>
  );
}

function FilterDialog({
  filters,
  categories,
  onApply,
  onClose,
}: {
  filters: TransactionFilters;
  categories: string[];
  onApply: (filters: TransactionFilters) => void;
  onClose: () => void;
}) {
  // Mounted fresh on every open, so edits that weren't applied are dropped.
  const [draft, setDraft] = useState<TransactionFilters>(filters);
  const { errors, check, formProps } = useFormErrors(validateDateRange);
  const set = (patch: Partial<TransactionFilters>) => setDraft((d) => ({ ...d, ...patch }));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const apply = (next: TransactionFilters) => {
    onApply(next);
    onClose();
  };
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (check(e.currentTarget)) apply(draft);
  };

  const inputClass =
    "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-200 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 dark:focus:ring-brand-900/50";
  const labelClass = "mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="filter-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        {...formProps}
        onSubmit={onSubmit}
        className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <h2 id="filter-title" className="flex items-center gap-2 text-lg font-semibold">
            <SlidersHorizontal className="h-5 w-5" />
            Filter transactions
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 px-5 py-5 sm:grid-cols-2">
          <label>
            <span className={labelClass}>Type</span>
            <select
              value={draft.type ?? ""}
              onChange={(e) => set({ type: (e.target.value || undefined) as TransactionFilters["type"] })}
              className={inputClass}
            >
              <option value="">All</option>
              <option value="expense">Expense</option>
              <option value="income">Income</option>
              <option value="transfer">Transfer</option>
            </select>
          </label>

          <label>
            <span className={labelClass}>Category</span>
            <select
              value={draft.category ?? ""}
              onChange={(e) => set({ category: e.target.value || undefined })}
              className={inputClass}
            >
              <option value="">All</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>

          <label className="sm:col-span-2">
            <span className={labelClass}>Show</span>
            <select
              value={draft.show ?? ""}
              onChange={(e) => set({ show: (e.target.value || undefined) as TransactionFilters["show"] })}
              className={inputClass}
            >
              <option value="">All</option>
              <option value="subscriptions">Subscriptions</option>
              <option value="split">Split with others</option>
              <option value="uncounted">Not counted in totals</option>
            </select>
          </label>

          <label>
            <span className={labelClass}>From</span>
            <span className="relative block">
              <input
                name="from"
                type="date"
                value={draft.from ?? ""}
                max={draft.to || undefined}
                onChange={(e) => set({ from: e.target.value || undefined })}
                className={inputClass}
              />
              {draft.from ? null : <span className="ios-date-hint">Any date</span>}
            </span>
            <FieldError>{errors.from}</FieldError>
          </label>
          <label>
            <span className={labelClass}>To</span>
            <span className="relative block">
              <input
                name="to"
                type="date"
                value={draft.to ?? ""}
                min={draft.from || undefined}
                onChange={(e) => set({ to: e.target.value || undefined })}
                className={inputClass}
              />
              {draft.to ? null : <span className="ios-date-hint">Any date</span>}
            </span>
            <FieldError>{errors.to}</FieldError>
          </label>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-slate-200 px-5 py-4 dark:border-slate-800">
          <button
            type="button"
            onClick={() => apply({})}
            className="rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Clear filters
          </button>
          <button
            type="submit"
            className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-700"
          >
            Apply filters
          </button>
        </div>
      </form>
    </div>
  );
}
