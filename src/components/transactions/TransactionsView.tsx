"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useReducer, useState, useTransition } from "react";
import {
  ArrowDownRight,
  ArrowLeftRight,
  ArrowUpRight,
  Plus,
  Pencil,
  Trash2,
  Loader2,
  ScanText,
  Sparkles,
  Mail,
  Users,
  Eye,
  EyeOff,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { formatCurrency, formatDate } from "@/lib/utils/format";
import { deleteTransactionAction } from "@/actions/transactions";
import type { TransactionListItem } from "@/lib/transactions/queries";
import { TransactionFormDialog } from "./TransactionFormDialog";
import { ReceiptScannerDialog } from "./ReceiptScannerDialog";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { SplitDialog } from "./SplitDialog";
import { CountingDialog } from "./CountingDialog";
import { MergeDialog } from "./MergeDialog";
import { BottomSheet, sheetItemClass } from "@/components/ui/BottomSheet";
import { PAYMENT_METHOD_LABELS } from "@/lib/constants/payment-methods";
import { ActiveFilterChips, TransactionsSearchBar, type TransactionFilters } from "./TransactionsFilter";

interface TransactionsViewProps {
  items: TransactionListItem[];
  baseCurrency: string;
  categorySuggestions: string[];
  /** True when *any* transaction exists for this user (not just this page). */
  hasAnyTransactions: boolean;
  /** Friend names used in earlier splits (autocomplete). */
  splitContacts?: string[];
  /** Filters currently applied through the URL. */
  filters: TransactionFilters;
  /** Matching transactions across all pages. */
  total: number;
  /** 1-based position of the first row on this page. */
  firstIndex: number;
}

type DialogState =
  | { mode: "create" }
  | { mode: "edit"; transaction: TransactionListItem }
  | null;

export function TransactionsView({
  items,
  baseCurrency,
  categorySuggestions,
  hasAnyTransactions,
  splitContacts = [],
  filters,
  total,
  firstIndex,
}: TransactionsViewProps) {
  const router = useRouter();
  const [dialog, setDialog] = useState<DialogState>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [splitTarget, setSplitTarget] = useState<TransactionListItem | null>(null);
  /** Phones: the row whose actions are open. */
  const [actionTarget, setActionTarget] = useState<TransactionListItem | null>(null);
  const [countingTarget, setCountingTarget] = useState<TransactionListItem | null>(null);
  const [mergeTarget, setMergeTarget] = useState<TransactionListItem | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<TransactionListItem | null>(
    null
  );
  const [pendingDelete, startDelete] = useTransition();
  const [feedback, setFeedback] = useState<string | null>(null);

  // After a change the new list arrives quickly, but Next.js can leave it
  // waiting until something else redraws the page: the old rows stayed until
  // the message below went away. So redraw a few times while it is showing.
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!feedback) return;
    const timer = setInterval(redraw, 200);
    return () => clearInterval(timer);
  }, [feedback]);

  const onSaved = () => {
    setDialog(null);
    setFeedback("Saved.");
    router.refresh();
    setTimeout(() => setFeedback(null), 2000);
  };

  const onScanSaved = () => {
    setScannerOpen(false);
    setFeedback("Transaction added from receipt.");
    router.refresh();
    setTimeout(() => setFeedback(null), 2500);
  };

  const requestDelete = (tx: TransactionListItem) => {
    setConfirmTarget(tx);
  };

  const confirmDelete = () => {
    const tx = confirmTarget;
    if (!tx) return;
    setDeletingId(tx.id);
    startDelete(async () => {
      const fd = new FormData();
      fd.set("id", tx.id);
      const res = await deleteTransactionAction(fd);
      setDeletingId(null);
      setConfirmTarget(null);
      if (!res.ok) {
        setFeedback(res.error);
        setTimeout(() => setFeedback(null), 3000);
        return;
      }
      setFeedback("Transaction deleted.");
      router.refresh();
      setTimeout(() => setFeedback(null), 2000);
    });
  };

  const isEmpty = items.length === 0;

  const dialogTransaction = useMemo(
    () => (dialog?.mode === "edit" ? dialog.transaction : null),
    [dialog]
  );

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800 sm:px-5">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">
            {items.length > 0
              ? total > items.length
                ? `Showing ${firstIndex}-${firstIndex + items.length - 1} of ${total} entries`
                : `Showing ${total} ${total === 1 ? "entry" : "entries"}`
              : "No entries"}
          </h2>
          {feedback ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {feedback}
            </p>
          ) : null}
        </div>
        {/* Own row on small screens, between title and buttons on wide ones. */}
        <div className="order-last w-full lg:order-none lg:mx-4 lg:w-auto lg:max-w-xl lg:flex-1">
          <TransactionsSearchBar filters={filters} categories={categorySuggestions} />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium leading-none text-slate-700 shadow-sm transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-brand-700 dark:hover:bg-brand-950/40 dark:hover:text-brand-300"
          >
            <ScanText className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">Scan receipt</span>
            <span className="sm:hidden">Scan</span>
          </button>
          <button
            type="button"
            onClick={() => setDialog({ mode: "create" })}
            className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-brand-600 px-3 py-2 text-sm font-semibold leading-none text-white shadow-sm hover:bg-brand-700"
          >
            <Plus className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">Add transaction</span>
            <span className="sm:hidden">Add</span>
          </button>
        </div>
      </div>

      <ActiveFilterChips filters={filters} />

      {isEmpty ? (
        <EmptyState
          hasAnyTransactions={hasAnyTransactions}
          onCreate={() => setDialog({ mode: "create" })}
          onScan={() => setScannerOpen(true)}
        />
      ) : (
        <>
          {/* Mobile: cards */}
          <ul className="divide-y divide-slate-100 sm:hidden dark:divide-slate-800">
            {items.map((t) => (
              <li key={t.id}>
                <MobileRow tx={t} onOpen={() => setActionTarget(t)} disabled={pendingDelete && deletingId === t.id} />
              </li>
            ))}
          </ul>

          {/* Desktop: table */}
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs font-medium uppercase tracking-wide text-slate-500 dark:bg-slate-900/60 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-2.5 text-left">Date</th>
                  <th className="px-3 py-2.5 text-left">Description</th>
                  <th className="px-3 py-2.5 text-left">Category</th>
                  <th className="px-3 py-2.5 text-left">Type</th>
                  <th className="px-3 py-2.5 text-right">Amount</th>
                  <th className="px-5 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((t) => (
                  <DesktopRow
                    key={t.id}
                    tx={t}
                    onEdit={() => setDialog({ mode: "edit", transaction: t })}
                    onDelete={() => requestDelete(t)}
                    onSplit={() => setSplitTarget(t)}
                  onCounting={() => setCountingTarget(t)}
                    disabled={pendingDelete && deletingId === t.id}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {actionTarget ? (
        <TransactionSheet
          tx={actionTarget}
          onClose={() => setActionTarget(null)}
          onEdit={() => setDialog({ mode: "edit", transaction: actionTarget })}
          onDelete={() => requestDelete(actionTarget)}
          onSplit={() => setSplitTarget(actionTarget)}
          onCounting={() => setCountingTarget(actionTarget)}
        />
      ) : null}

      {countingTarget ? (
        <CountingDialog
          transaction={countingTarget}
          onClose={() => setCountingTarget(null)}
          onDone={(message) => {
            setCountingTarget(null);
            setFeedback(message);
            router.refresh();
            setTimeout(() => setFeedback(null), 3000);
          }}
        />
      ) : null}

      {mergeTarget ? (
        <MergeDialog
          transaction={mergeTarget}
          onClose={() => setMergeTarget(null)}
          onMerged={() => {
            setMergeTarget(null);
            setFeedback("Merged into one entry.");
            router.refresh();
            setTimeout(() => setFeedback(null), 3000);
          }}
        />
      ) : null}

      {splitTarget ? (
        <SplitDialog
          transaction={splitTarget}
          contacts={splitContacts}
          onClose={() => setSplitTarget(null)}
          onSaved={() => {
            setSplitTarget(null);
            setFeedback("Split saved.");
            router.refresh();
            setTimeout(() => setFeedback(null), 2000);
          }}
        />
      ) : null}

      <TransactionFormDialog
        open={dialog !== null}
        onClose={() => setDialog(null)}
        onSaved={onSaved}
        onMerge={(t) => {
          setDialog(null);
          setMergeTarget(t);
        }}
        transaction={dialogTransaction}
        baseCurrency={baseCurrency}
        categorySuggestions={categorySuggestions}
      />

      <ReceiptScannerDialog
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onSaved={onScanSaved}
        baseCurrency={baseCurrency}
      />

      <ConfirmDialog
        open={confirmTarget !== null}
        title="Delete this transaction?"
        description={
          confirmTarget ? (
            <>
              <span className="font-medium text-slate-700 dark:text-slate-200">
                {confirmTarget.merchant ||
                  confirmTarget.description ||
                  confirmTarget.category}
              </span>{" "}
              ({formatCurrency(confirmTarget.amount, confirmTarget.currency)}{" "}
              on {formatDate(confirmTarget.date)}). This can&apos;t be undone.
            </>
          ) : null
        }
        confirmLabel="Delete"
        cancelLabel="Cancel"
        tone="danger"
        pending={pendingDelete}
        onConfirm={confirmDelete}
        onClose={() => {
          if (!pendingDelete) setConfirmTarget(null);
        }}
      />
    </div>
  );
}

function DesktopRow({
  tx,
  onEdit,
  onDelete,
  onSplit,
  onCounting,
  disabled,
}: {
  tx: TransactionListItem;
  onEdit: () => void;
  onDelete: () => void;
  onSplit: () => void;
  onCounting: () => void;
  disabled: boolean;
}) {
  return (
    <tr className="transition hover:bg-slate-50 dark:hover:bg-slate-900/60">
      <td className="whitespace-nowrap px-5 py-3 text-slate-500 dark:text-slate-400">
        {formatDate(tx.date)}
      </td>
      <td className="max-w-xs px-3 py-3">
        <div className="flex flex-col">
          <span className="flex items-center gap-1.5 truncate font-medium">
            <span className="truncate">{tx.merchant || tx.description || tx.category}</span>
            {tx.source === "email" ? <EmailBadge /> : null}
            {tx.shared.isShared ? <SplitBadge owed={tx.shared.totalOwed} currency={tx.currency} /> : null}
          </span>
          {tx.merchant && tx.description ? (
            <span className="truncate text-xs text-slate-500 dark:text-slate-400">
              {tx.description}
            </span>
          ) : null}
        </div>
      </td>
      <td className="px-3 py-3">
        <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200">
          {tx.category}
        </span>
      </td>
      <td className="px-3 py-3">
        <TypeBadge type={tx.type} was={tx.uncounted?.was} isSelf={tx.paymentMethod === "self_transfer"} />
      </td>
      <td
        className={cn(
          "whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums",
          tx.type === "income"
            ? "text-emerald-700 dark:text-emerald-400"
            : tx.type === "expense"
              ? "text-slate-900 dark:text-slate-200"
              : "text-slate-500 dark:text-slate-400"
        )}
      >
        <div className="flex flex-col items-end">
          <span>
            {signOf(tx)}
            {formatCurrency(tx.amount, tx.currency)}
          </span>
          <BaseAmountHint tx={tx} />
          <NotCountedHint tx={tx} />
        </div>
      </td>
      <td className="whitespace-nowrap px-5 py-3 text-right">
        <div className="inline-flex items-center gap-1">
          {tx.type === "expense" ? (
            <IconButton label={tx.shared.isShared ? "Edit split" : "Split with friends"} onClick={onSplit} disabled={disabled}>
              <Users className={cn("h-4 w-4", tx.shared.isShared && "text-brand-600 dark:text-brand-300")} />
            </IconButton>
          ) : null}
          {canToggleCounting(tx) ? (
            <IconButton label={tx.uncounted ? "Count this again" : "Don't count this"} onClick={onCounting} disabled={disabled}>
              {tx.uncounted ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            </IconButton>
          ) : null}
          <IconButton label="Edit" onClick={onEdit} disabled={disabled}>
            <Pencil className="h-4 w-4" />
          </IconButton>
          <IconButton
            label="Delete"
            onClick={onDelete}
            disabled={disabled}
            tone="danger"
          >
            {disabled ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Trash2 className="h-4 w-4" />
            )}
          </IconButton>
        </div>
      </td>
    </tr>
  );
}

/** Store-wallet entries keep the direction of the money; plain transfers have none. */
function signOf(tx: TransactionListItem): string {
  const type = tx.uncounted?.was ?? tx.type;
  return type === "income" ? "+" : type === "expense" ? "−" : "";
}

/** Transfers are changed by editing; a split has to be removed first. */
function canToggleCounting(tx: TransactionListItem): boolean {
  return Boolean(tx.uncounted) || (tx.type !== "transfer" && !tx.shared.isShared);
}

/** Everything of type "transfer" is in neither total. Say so on the row. */
function NotCountedHint({ tx }: { tx: TransactionListItem }) {
  if (tx.type !== "transfer") return null;
  const why = tx.uncounted
    ? "Kept in your history, but left out of totals, budgets and charts"
    : "Moving your own money isn't spending or income, so it's left out of totals";
  return (
    <span title={why} className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
      <EyeOff className="h-3 w-3" />
      Not counted
    </span>
  );
}

function SplitBadge({ owed, currency }: { owed: number; currency: string }) {
  return (
    <span
      title={owed > 0 ? `${formatCurrency(owed, currency)} still owed to you` : "Split, all settled"}
      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-violet-50 px-1.5 py-0.5 text-[10px] font-medium text-violet-700 dark:bg-violet-950/50 dark:text-violet-300"
    >
      <Users className="h-3 w-3" />
      {owed > 0 ? "Split" : "Settled"}
    </span>
  );
}

function EmailBadge() {
  return (
    <span
      title="Imported automatically from Gmail"
      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-700 dark:bg-sky-950/50 dark:text-sky-300"
    >
      <Mail className="h-3 w-3" />
      Email
    </span>
  );
}

/** Everything you can do with a transaction, one tap away from its row. */
function TransactionSheet({
  tx,
  onClose,
  onEdit,
  onDelete,
  onSplit,
  onCounting,
}: {
  tx: TransactionListItem;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onSplit: () => void;
  onCounting: () => void;
}) {
  const pick = (action: () => void) => () => {
    onClose();
    action();
  };
  return (
    <BottomSheet label={`Options for ${tx.merchant || tx.description || tx.category}`}
      onClose={onClose}
      title={
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="break-words text-lg font-semibold leading-snug">{tx.merchant || tx.description || tx.category}</h2>
            {tx.merchant && tx.description ? (
              <p className="mt-0.5 break-words text-sm text-slate-500 dark:text-slate-400">{tx.description}</p>
            ) : null}
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              {formatDate(tx.date)} · {tx.category}
              {tx.paymentMethod ? ` · ${PAYMENT_METHOD_LABELS[tx.paymentMethod]}` : ""}
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-end">
            <p className="whitespace-nowrap text-lg font-bold tabular-nums">
              {signOf(tx)}
              {formatCurrency(tx.amount, tx.currency)}
            </p>
            <BaseAmountHint tx={tx} />
            <NotCountedHint tx={tx} />
          </div>
        </div>
      }
    >
      <div className="border-t border-slate-100 dark:border-slate-800">
        <button type="button" className={sheetItemClass} onClick={pick(onEdit)}>
          <Pencil className="h-5 w-5 shrink-0 text-slate-500" /> Edit
        </button>
        {tx.type === "expense" ? (
          <button type="button" className={sheetItemClass} onClick={pick(onSplit)}>
            <Users className="h-5 w-5 shrink-0 text-slate-500" />
            {tx.shared.isShared ? "Edit split" : "Split with friends"}
          </button>
        ) : null}
        {canToggleCounting(tx) ? (
          <button type="button" className={sheetItemClass} onClick={pick(onCounting)}>
            {tx.uncounted ? (
              <Eye className="h-5 w-5 shrink-0 text-slate-500" />
            ) : (
              <EyeOff className="h-5 w-5 shrink-0 text-slate-500" />
            )}
            {tx.uncounted ? "Count this again" : "Don't count this"}
          </button>
        ) : null}
        <button type="button" className={cn(sheetItemClass, "text-rose-600 dark:text-rose-400")} onClick={pick(onDelete)}>
          <Trash2 className="h-5 w-5 shrink-0" /> Delete
        </button>
      </div>
    </BottomSheet>
  );
}

function MobileRow({ tx, onOpen, disabled }: { tx: TransactionListItem; onOpen: () => void; disabled: boolean }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={disabled}
      aria-haspopup="dialog"
      className="flex w-full items-start gap-3 px-4 py-3.5 text-left transition active:bg-slate-50 disabled:opacity-50 dark:active:bg-slate-800/60"
    >
      <span className="block mt-0.5">
        <TypeIcon type={tx.type} />
      </span>
      <span className="block min-w-0 flex-1">
        <span className="flex items-start justify-between gap-2">
          <span className="block min-w-0">
            <span className="block truncate text-sm font-medium">
              {tx.merchant || tx.description || tx.category}
            </span>
            <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
              {formatDate(tx.date)} · {tx.category}
              {tx.paymentMethod === "self_transfer" ? " · self transfer" : ""}
              {tx.source === "email" ? " · via email" : ""}
              {tx.shared.isShared
                ? tx.shared.totalOwed > 0
                  ? ` · ${formatCurrency(tx.shared.totalOwed, tx.currency)} owed to you`
                  : " · split, settled"
                : ""}
            </span>
          </span>
          <span className="flex flex-col items-end">
            <span
              className={cn(
                "block whitespace-nowrap text-sm font-semibold tabular-nums",
                tx.type === "income"
                  ? "text-emerald-700 dark:text-emerald-400"
                  : tx.type === "transfer"
                    ? "text-slate-500 dark:text-slate-400"
                    : "text-slate-900 dark:text-slate-200"
              )}
            >
              {signOf(tx)}
              {formatCurrency(tx.amount, tx.currency)}
            </span>
            <BaseAmountHint tx={tx} />
            <NotCountedHint tx={tx} />
          </span>
        </span>
      </span>
    </button>
  );
}

function TypeBadge({
  type,
  was,
  isSelf,
}: {
  type: TransactionListItem["type"];
  was?: "expense" | "income";
  isSelf?: boolean;
}) {
  const map = {
    expense: {
      label: "Expense",
      cls: "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300",
    },
    income: {
      label: "Income",
      cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
    },
    transfer: {
      label: "Transfer",
      cls: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
    },
  } as const;
  const meta = map[type];
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium",
        meta.cls
      )}
    >
      {isSelf ? "Self transfer" : was ? map[was].label : meta.label}
    </span>
  );
}

function BaseAmountHint({ tx }: { tx: TransactionListItem }) {
  if (!tx.baseCurrency || tx.currency === tx.baseCurrency) return null;
  if (!Number.isFinite(tx.baseAmount) || tx.baseAmount <= 0) return null;
  return (
    <span className="text-[11px] font-normal text-slate-500 tabular-nums dark:text-slate-400">
      ≈ {formatCurrency(tx.baseAmount, tx.baseCurrency)}
    </span>
  );
}

function TypeIcon({ type }: { type: TransactionListItem["type"] }) {
  const common = "h-5 w-5";
  if (type === "income") {
    return (
      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400">
        <ArrowDownRight className={common} />
      </span>
    );
  }
  if (type === "transfer") {
    return (
      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
        <ArrowLeftRight className={common} />
      </span>
    );
  }
  return (
    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400">
      <ArrowUpRight className={common} />
    </span>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  tone = "default",
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  tone?: "default" | "danger";
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex h-8 w-8 items-center justify-center rounded-lg border transition disabled:opacity-50",
        tone === "danger"
          ? "border-rose-200 text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300 dark:hover:bg-rose-950/50"
          : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
      )}
    >
      {children}
    </button>
  );
}

function EmptyState({
  hasAnyTransactions,
  onCreate,
  onScan,
}: {
  hasAnyTransactions: boolean;
  onCreate: () => void;
  onScan: () => void;
}) {
  return (
    <div className="px-6 py-14 text-center">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-600 dark:bg-brand-950/50 dark:text-brand-300">
        <Sparkles className="h-6 w-6" />
      </div>
      <p className="mt-4 text-base font-semibold">
        {hasAnyTransactions ? "No matching transactions" : "No transactions yet"}
      </p>
      <p className="mx-auto mt-1 max-w-md text-sm text-slate-600 dark:text-slate-400">
        {hasAnyTransactions
          ? "Try another search, clear a filter or widen the date range."
          : "Start by adding your first expense, income, or transfer. You can also snap a receipt and we'll fill in the details for you."}
      </p>
      {!hasAnyTransactions ? (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={onCreate}
            className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold leading-none text-white shadow-sm hover:bg-brand-700"
          >
            <Plus className="h-4 w-4 shrink-0" />
            Add transaction
          </button>
          <button
            type="button"
            onClick={onScan}
            className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold leading-none text-slate-700 shadow-sm transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-brand-700 dark:hover:bg-brand-950/40 dark:hover:text-brand-300"
          >
            <ScanText className="h-4 w-4 shrink-0" />
            Scan receipt
          </button>
        </div>
      ) : null}
    </div>
  );
}
