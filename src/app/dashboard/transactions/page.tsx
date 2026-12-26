import Link from "next/link";
import {
  ArrowDownRight,
  ArrowUpRight,
  EyeOff,
  ReceiptText,
  Wallet,
} from "lucide-react";

import { requireUser } from "@/lib/auth/session";
import { Pager } from "@/components/ui/Pager";
import { PAGE_SIZE } from "@/lib/utils/paging";
import {
  listTransactions,
  listUserCategories,
  getTransactionStats,
} from "@/lib/transactions/queries";
import { formatCurrency } from "@/lib/utils/format";
import { TransactionsView } from "@/components/transactions/TransactionsView";
import { DashboardNlpEntry } from "@/components/dashboard/DashboardNlpEntry";
import type { TransactionType } from "@/types/transaction";
import { listSplitContacts } from "@/lib/splits/queries";

export const metadata = { title: "Transactions" };

type SearchParams = Record<string, string | string[] | undefined>;

interface TransactionsPageProps {
  // Next.js 15: searchParams is a Promise.
  searchParams: Promise<SearchParams>;
}

function getStr(params: SearchParams, key: string): string | undefined {
  const raw = params[key];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseType(value: string | undefined): TransactionType | undefined {
  if (value === "expense" || value === "income" || value === "transfer") {
    return value;
  }
  return undefined;
}

function parseDate(value: string | undefined, endOfDay = false): Date | undefined {
  if (!value) return undefined;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return undefined;
  if (endOfDay) d.setHours(23, 59, 59, 999);
  else d.setHours(0, 0, 0, 0);
  return d;
}

function parseShow(value: string | undefined): "subscriptions" | "split" | "uncounted" | undefined {
  return value === "subscriptions" || value === "split" || value === "uncounted" ? value : undefined;
}

function parsePage(value: string | undefined): number {
  const n = value ? Number.parseInt(value, 10) : 1;
  return Number.isFinite(n) && n > 0 ? n : 1;
}

function buildHref(base: string, params: Record<string, string | undefined>) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") qs.set(k, v);
  }
  const query = qs.toString();
  return query ? `${base}?${query}` : base;
}

export default async function TransactionsPage({
  searchParams,
}: TransactionsPageProps) {
  const user = await requireUser();
  const params = await searchParams;

  const filters = {
    search: getStr(params, "q"),
    type: parseType(getStr(params, "type")),
    category: getStr(params, "category"),
    show: parseShow(getStr(params, "show")),
    from: getStr(params, "from"),
    to: getStr(params, "to"),
  };

  const page = parsePage(getStr(params, "page"));

  const queryInput = {
    userId: user.appUserId,
    search: filters.search,
    type: filters.type,
    category: filters.category,
    show: filters.show,
    from: parseDate(filters.from),
    to: parseDate(filters.to, true),
  };

  const [result, categories, stats, splitContacts] = await Promise.all([
    listTransactions({ ...queryInput, page, pageSize: PAGE_SIZE }),
    listUserCategories(user.appUserId),
    getTransactionStats({ ...queryInput, baseCurrency: user.baseCurrency }),
    listSplitContacts(user.appUserId).catch(() => [] as string[]),
  ]);

  const hasActiveFilters = Boolean(
    filters.search ||
      filters.type ||
      filters.category ||
      filters.show ||
      filters.from ||
      filters.to
  );

  // If the filtered stats show zero entries but the user has categories,
  // they likely have data somewhere — disambiguate empty states.
  const hasAnyTransactions = categories.length > 0 || result.total > 0;

  const baseCurrency = user.baseCurrency || "INR";
  const net = stats.incomeTotal - stats.expenseTotal;

  const hrefForPage = (p: number) =>
    buildHref("/dashboard/transactions", {
      q: filters.search,
      type: filters.type,
      category: filters.category,
      show: filters.show,
      from: filters.from,
      to: filters.to,
      page: p > 1 ? String(p) : undefined,
    });

  return (
    <div className="mx-auto max-w-6xl space-y-4 sm:space-y-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight md:text-3xl">
          Transactions
        </h1>
        <p className="hidden text-sm text-slate-600 dark:text-slate-400 sm:block">
          Search, filter, and manage every expense, income, and transfer. Anything you type, scan
          or import from Gmail shows up here.
        </p>
      </header>

      <DashboardNlpEntry baseCurrency={baseCurrency} />

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard
          icon={ReceiptText}
          label="Entries"
          value={stats.count.toLocaleString()}
          sub={hasActiveFilters ? "In filtered view" : "All time"}
          tone="neutral"
        />
        <StatCard
          icon={ArrowDownRight}
          label="Income"
          value={formatCurrency(stats.incomeTotal, baseCurrency)}
          sub={hasActiveFilters ? "In filtered view" : "All time"}
          tone="positive"
        />
        <StatCard
          icon={ArrowUpRight}
          label="Expenses"
          value={formatCurrency(stats.expenseTotal, baseCurrency)}
          sub={hasActiveFilters ? "In filtered view" : "All time"}
          tone="negative"
        />
        <StatCard
          icon={Wallet}
          label="Net"
          value={formatCurrency(net, baseCurrency)}
          sub={net >= 0 ? "Positive flow" : "Spent more than earned"}
          tone={net >= 0 ? "positive" : "negative"}
        />
      </section>

      {stats.notCounted.count > 0 && filters.show !== "uncounted" ? (
        <p className="!mt-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          <EyeOff className="mr-1.5 inline h-3.5 w-3.5 align-text-bottom" />
          {stats.notCounted.count} {stats.notCounted.count === 1 ? "entry" : "entries"} worth{" "}
          {formatCurrency(stats.notCounted.total, baseCurrency)} left out of these totals (transfers and store-wallet money).{" "}
          <Link href="/dashboard/transactions?show=uncounted" className="font-medium text-brand-600 hover:underline dark:text-brand-300">
            Show them
          </Link>
        </p>
      ) : null}

      <TransactionsView
        items={result.items}
        baseCurrency={baseCurrency}
        categorySuggestions={categories}
        hasAnyTransactions={hasAnyTransactions}
        splitContacts={splitContacts}
        filters={filters}
        total={result.total}
        firstIndex={(result.page - 1) * result.pageSize + 1}
      />

      <Pager
        page={result.page}
        pageCount={result.pageCount}
        total={result.total}
        hrefFor={hrefForPage}
      />
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  sub,
  tone,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  sub: string;
  tone: "positive" | "negative" | "neutral";
}) {
  const toneClass =
    tone === "positive"
      ? "text-emerald-700 dark:text-emerald-400"
      : tone === "negative"
        ? "text-rose-600 dark:text-rose-400"
        : "text-slate-500 dark:text-slate-400";
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
          {label}
        </span>
        <span className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg min-[360px]:flex bg-brand-50 text-brand-600 dark:bg-brand-950/50 dark:text-brand-300">
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <p className="mt-2 truncate text-[clamp(0.95rem,4.8vw,1.5rem)] font-bold tracking-tight tabular-nums sm:mt-3">
        {value}
      </p>
      <p className={`mt-1 truncate text-xs font-medium ${toneClass}`}>{sub}</p>
    </div>
  );
}
