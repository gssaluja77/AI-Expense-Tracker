"use client";

import { useCallback, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BellRing, CheckCircle2, Circle, HandCoins, Loader2, Users } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { usePagedList } from "@/lib/hooks/usePagedList";
import { Pager } from "@/components/ui/Pager";
import { formatCurrency, formatDate } from "@/lib/utils/format";
import { settlePersonAction, settleSplitAction } from "@/actions/splits";
import { buildReminder } from "@/lib/splits/reminder";
import { RemindDialog } from "@/components/splits/RemindDialog";
import type { PersonBalance, SplitsSummary } from "@/lib/splits/queries";

interface SplitsViewProps {
  summary: SplitsSummary;
  baseCurrency: string;
  /** Saved phone numbers by person key. */
  phones: Record<string, string>;
  upiId: string | null;
}

export function SplitsView({ summary, baseCurrency, phones, upiId }: SplitsViewProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [showSettled, setShowSettled] = useState(false);
  const [reminding, setReminding] = useState<PersonBalance | null>(null);
  const closeReminder = useCallback(() => setReminding(null), []);

  const run = (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    startTransition(async () => {
      await fn();
      setBusy(null);
      router.refresh();
    });
  };

  const reminderFor = (p: PersonBalance) =>
    buildReminder({
      name: p.name,
      owed: p.owed,
      baseCurrency,
      upiId,
      items: summary.transactions.flatMap((t) =>
        t.splits
          .filter((s) => s.key === p.key && !s.settled)
          .map((s) => ({ merchant: t.merchant, date: t.date, share: s.share, currency: t.currency }))
      ),
    });

  const owing = summary.people.filter((p) => p.owed > 0);
  const visibleTx = summary.transactions.filter((t) => showSettled || t.splits.some((s) => !s.settled));
  const peoplePage = usePagedList(summary.people);
  const txPage = usePagedList(visibleTx);

  return (
    <div className="mx-auto max-w-4xl pb-8">
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight">Splits</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Expenses you paid and shared. To split one, open it in Transactions and choose{" "}
          <strong className="font-medium">Split with friends</strong>.
        </p>
      </div>

      <section className="grid grid-cols-2 gap-3 sm:gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">Friends owe you</p>
          <p className="mt-2 truncate text-[clamp(1rem,5vw,1.5rem)] font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatCurrency(summary.totalOwed, baseCurrency)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">People who owe</p>
          <p className="mt-2 text-[clamp(1rem,5vw,1.5rem)] font-bold tabular-nums">{owing.length}</p>
        </div>
      </section>

      {summary.people.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-dashed border-slate-300 p-10 text-center dark:border-slate-700">
          <Users className="mx-auto h-8 w-8 text-slate-400" />
          <p className="mt-3 font-medium">No split expenses yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-500 dark:text-slate-400">
            Paid for dinner or a trip? Open it in Transactions and tap <strong>Split</strong> to record who owes you.
          </p>
          <Link href="/dashboard/transactions?type=expense" className="mt-4 inline-flex rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">
            Go to transactions
          </Link>
        </div>
      ) : (
        <>
          <h2 className="mt-8 text-sm font-semibold text-slate-500">Balances</h2>
          <ul className="mt-3 divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white shadow-sm dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
            {peoplePage.visible.map((p) => (
              <li key={p.key} className="flex flex-wrap items-center gap-3 px-4 py-4 sm:flex-nowrap sm:px-5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-violet-100 text-sm font-bold text-violet-700 dark:bg-violet-950/50 dark:text-violet-300">
                  {p.name.charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{p.name}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {p.count} shared expense{p.count === 1 ? "" : "s"}
                  </p>
                </div>
                <div className="text-right">
                  <p className={cn("font-semibold tabular-nums", p.owed > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-slate-400")}>
                    {p.owed > 0 ? formatCurrency(p.owed, baseCurrency) : "Settled"}
                  </p>
                  {p.owed > 0 ? <p className="text-xs text-slate-500">owes you</p> : null}
                </div>
                {p.owed > 0 ? (
                  <div className="flex w-full gap-2 sm:w-auto">
                  <button
                    type="button"
                    onClick={() => setReminding(p)}
                    aria-label={`Remind ${p.name}`}
                    title={`Remind ${p.name}`}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 sm:flex-none dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    <BellRing className="h-4 w-4" />
                    Remind
                  </button>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => run(p.key, () => settlePersonAction(p.key))}
                    aria-label={`Settle up with ${p.name}`}
                    title="Settle up"
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 disabled:opacity-60 sm:flex-none dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    {busy === p.key ? <Loader2 className="h-4 w-4 animate-spin" /> : <HandCoins className="h-4 w-4" />}
                    Settle up
                  </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
          <Pager className="mt-4" {...peoplePage.pager} />

          <div className="mt-8 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-500">Shared expenses</h2>
            <label className="flex items-center gap-2 text-xs text-slate-500">
              <input type="checkbox" checked={showSettled} onChange={(e) => setShowSettled(e.target.checked)} />
              Show settled
            </label>
          </div>
          <ul className="mt-3 space-y-3">
            {txPage.visible.map((t) => (
              <li key={t.id} className="rounded-2xl border border-slate-200 bg-white px-4 py-4 dark:border-slate-800 dark:bg-slate-900 sm:px-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{t.merchant}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {formatDate(t.date)} · {t.category} · your share {formatCurrency(t.yourShare, t.currency)}
                    </p>
                  </div>
                  <p className="font-semibold tabular-nums">{formatCurrency(t.amount, t.currency)}</p>
                </div>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {t.splits.map((s) => {
                    const id = `${t.id}:${s.key}`;
                    return (
                      <li key={s.key}>
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => run(id, () => settleSplitAction({ transactionId: t.id, key: s.key, settled: !s.settled }))}
                          title={s.settled ? "Mark as not paid back" : "Mark as paid back"}
                          className={cn(
                            "inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-full border px-3 py-1 text-left text-xs sm:min-h-0 font-medium transition",
                            s.settled
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
                              : "border-slate-200 text-slate-700 hover:border-emerald-300 dark:border-slate-700 dark:text-slate-200"
                          )}
                        >
                          {busy === id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : s.settled ? (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          ) : (
                            <Circle className="h-3.5 w-3.5" />
                          )}
                          {s.name} · {formatCurrency(s.share, t.currency)}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
            {visibleTx.length === 0 ? (
              <li className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500 dark:border-slate-700">
                Everything is settled. 🎉
              </li>
            ) : null}
          </ul>
          <Pager className="mt-4" {...txPage.pager} />
        </>
      )}

      {reminding ? (
        <RemindDialog
          person={reminding}
          initialText={reminderFor(reminding)}
          savedPhone={phones[reminding.key] ?? null}
          suggestUpi={!upiId && baseCurrency === "INR"}
          onClose={closeReminder}
        />
      ) : null}
    </div>
  );
}
