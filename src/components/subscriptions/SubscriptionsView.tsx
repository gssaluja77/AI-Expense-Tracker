"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AlertTriangle, CalendarClock, ExternalLink, ListFilter, Loader2, MoreHorizontal, Repeat, ScanSearch } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { usePagedList } from "@/lib/hooks/usePagedList";
import { Pager } from "@/components/ui/Pager";
import { FieldError } from "@/components/ui/FieldError";
import { linkError, normalizeLink } from "@/lib/validation/forms";
import { formatCurrency, formatDate } from "@/lib/utils/format";
import { rescanSubscriptionsAction, updateSubscriptionAction } from "@/actions/subscriptions";
import type { SubscriptionItem, SubscriptionsSummary } from "@/lib/subscriptions/queries";

const FREQ_LABEL: Record<SubscriptionItem["frequency"], string> = {
  weekly: "Weekly",
  monthly: "Monthly",
  quarterly: "Quarterly",
  yearly: "Yearly",
  custom: "Custom",
};

export function SubscriptionsView({ summary, baseCurrency }: { summary: SubscriptionsSummary; baseCurrency: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  const rescan = () =>
    startTransition(async () => {
      const res = await rescanSubscriptionsAction();
      setMessage(res.ok ? res.message ?? null : res.error);
      router.refresh();
    });

  const active = summary.items.filter((i) => i.status === "active");
  const inactive = summary.items.filter((i) => i.status !== "active");
  const activePage = usePagedList(active);
  const inactivePage = usePagedList(inactive);

  return (
    <div className="mx-auto max-w-4xl pb-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Subscriptions</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Recurring charges detected from your transactions and renewal emails.
          </p>
        </div>
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
        <Link
          href="/dashboard/transactions?show=subscriptions"
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium shadow-sm hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
        >
          <ListFilter className="h-4 w-4" />
          <span className="sm:hidden">All charges</span>
          <span className="hidden sm:inline">All subscription charges</span>
        </Link>
        <button
          type="button"
          onClick={rescan}
          disabled={pending}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium shadow-sm hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
        >
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanSearch className="h-4 w-4" />}
          <span className="sm:hidden">Scan</span>
          <span className="hidden sm:inline">Scan for subscriptions</span>
        </button>
        </div>
      </div>

      {message ? (
        <p className="mb-4 rounded-xl bg-slate-100 px-4 py-2.5 text-sm text-slate-700 dark:bg-slate-800 dark:text-slate-200">{message}</p>
      ) : null}

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 [&>:last-child]:col-span-2 sm:[&>:last-child]:col-span-1">
        <Tile label="Per month" value={formatCurrency(summary.monthlyTotal, baseCurrency)} />
        <Tile label="Per year" value={formatCurrency(summary.yearlyTotal, baseCurrency)} />
        <Tile label="Active" value={String(summary.activeCount)} />
      </section>

      {summary.items.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-dashed border-slate-300 p-10 text-center dark:border-slate-700">
          <Repeat className="mx-auto h-8 w-8 text-slate-400" />
          <p className="mt-3 font-medium">No subscriptions found yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-500 dark:text-slate-400">
            Every expense you add or import is checked. Known services like Netflix or Spotify and renewal emails show
            up after one charge, others after two regular ones. Missing one? Set its category to Subscriptions.
          </p>
        </div>
      ) : (
        <>
          <ul className="mt-6 divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white shadow-sm dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
            {activePage.visible.map((s) => (
              <Row key={s.id} sub={s} baseCurrency={baseCurrency} />
            ))}
          </ul>
          <Pager className="mt-4" {...activePage.pager} />
          {inactive.length > 0 ? (
            <>
              <h2 className="mt-8 text-sm font-semibold text-slate-500">Paused &amp; cancelled</h2>
              <ul className="mt-3 divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white opacity-80 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                {inactivePage.visible.map((s) => (
                  <Row key={s.id} sub={s} baseCurrency={baseCurrency} />
                ))}
              </ul>
              <Pager className="mt-4" {...inactivePage.pager} />
            </>
          ) : null}
        </>
      )}
    </div>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</p>
      <p className="mt-1.5 truncate text-[clamp(0.95rem,4.8vw,1.5rem)] font-bold tabular-nums sm:mt-2">{value}</p>
    </div>
  );
}

function Row({ sub, baseCurrency }: { sub: SubscriptionItem; baseCurrency: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [menu, setMenu] = useState(false);
  const [editingLink, setEditingLink] = useState(false);
  const [linkProblem, setLinkProblem] = useState<string | null>(null);
  const [linkDraft, setLinkDraft] = useState(sub.manageUrlSource === "custom" ? sub.manageUrl : "");
  const [error, setError] = useState<string | null>(null);

  const update = (changes: Parameters<typeof updateSubscriptionAction>[0], after?: () => void) =>
    startTransition(async () => {
      setMenu(false);
      setError(null);
      const res = await updateSubscriptionAction(changes);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      after?.();
      router.refresh();
    });

  const chargesHref = `/dashboard/transactions?show=subscriptions&q=${encodeURIComponent(sub.merchant)}`;

  return (
    <li className="px-4 py-3.5 sm:px-5 sm:py-4">
    <div className="flex items-center gap-3">
      <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl min-[360px]:flex bg-brand-50 text-sm font-bold text-brand-700 dark:bg-brand-950/50 dark:text-brand-300">
        {sub.merchant.charAt(0).toUpperCase()}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 truncate font-medium">
          <span className="truncate">{sub.merchant}</span>
          {!sub.userConfirmed && sub.confidence < 0.7 ? (
            <span title="Based on few charges: check the billing cycle in the ⋯ menu" className="rounded-full bg-slate-100 px-1.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800">Possible</span>
          ) : null}
          {sub.status !== "active" ? (
            <span className="rounded-full bg-slate-100 px-1.5 text-[10px] font-medium capitalize text-slate-500 dark:bg-slate-800">{sub.status}</span>
          ) : null}
        </p>
        <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          {sub.overdue && sub.status === "active" ? (
            <>
              <AlertTriangle className="mr-1 inline h-3 w-3 text-amber-500" />
              No charge since {sub.lastChargedAt ? formatDate(sub.lastChargedAt) : "a while"}. Cancelled?
            </>
          ) : (
            <>
              <CalendarClock className="mr-1 hidden h-3 w-3 sm:inline" />
              {FREQ_LABEL[sub.frequency]}
              {sub.status === "active" && sub.nextExpected ? ` · next ~${formatDate(sub.nextExpected)}` : ""}
              {` · `}
              <Link href={chargesHref} className="hover:text-brand-600 hover:underline dark:hover:text-brand-300">
                {sub.occurrences} charge{sub.occurrences === 1 ? "" : "s"}
              </Link>
            </>
          )}
        </p>
      </div>
      <a
        href={sub.manageUrl}
        target="_blank"
        rel="noopener noreferrer"
        title={
          sub.manageUrlSource === "search"
            ? `Search how to cancel ${sub.merchant}`
            : `Manage your ${sub.merchant} subscription`
        }
        className="hidden shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:border-brand-300 hover:text-brand-700 dark:border-slate-700 dark:text-slate-300 dark:hover:text-brand-300 sm:inline-flex"
      >
        <ExternalLink className="h-3.5 w-3.5" />
        {sub.manageUrlSource === "search" ? "How to cancel" : "Manage"}
      </a>
      <div className="shrink-0 text-right">
        <p className="text-sm font-semibold tabular-nums sm:text-base">{formatCurrency(sub.amount, sub.currency || baseCurrency)}</p>
        {sub.frequency !== "monthly" ? (
          <p className="text-xs text-slate-500 tabular-nums">{formatCurrency(sub.monthlyCost, sub.currency || baseCurrency)}/mo</p>
        ) : null}
      </div>
      <div className="relative">
        <button
          type="button"
          aria-label={`Options for ${sub.merchant}`}
          onClick={() => setMenu((m) => !m)}
          disabled={pending}
          className="-mr-2 inline-flex w-10 items-center justify-center rounded-lg p-2 text-slate-400 sm:mr-0 sm:w-auto hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
        >
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <MoreHorizontal className="h-4 w-4" />}
        </button>
        {menu ? (
          <>
          <button type="button" aria-label="Close menu" className="fixed inset-0 z-40 cursor-default bg-slate-900/60 sm:bg-transparent" onClick={() => setMenu(false)} />
          <div className="fixed inset-x-0 bottom-0 z-50 max-h-[80dvh] overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-2 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] text-base shadow-lg dark:border-slate-700 dark:bg-slate-900 sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:mt-1 sm:max-h-none sm:w-52 sm:rounded-xl sm:p-1 sm:text-sm">
            <p className="truncate px-3 pb-1 pt-2 text-lg font-semibold sm:hidden">{sub.merchant}</p>
            {sub.status !== "active" ? (
              <MenuItem onClick={() => update({ id: sub.id, status: "active" })}>Mark active</MenuItem>
            ) : (
              <>
                {!sub.userConfirmed ? <MenuItem onClick={() => update({ id: sub.id, status: "active" })}>Confirm subscription</MenuItem> : null}
                <MenuItem onClick={() => update({ id: sub.id, status: "cancelled" })}>I cancelled this</MenuItem>
                <MenuItem onClick={() => update({ id: sub.id, status: "paused" })}>Pause</MenuItem>
              </>
            )}
            <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
            {(["weekly", "monthly", "quarterly", "yearly"] as const)
              .filter((f) => f !== sub.frequency)
              .map((f) => (
                <MenuItem key={f} onClick={() => update({ id: sub.id, frequency: f })}>
                  Billed {FREQ_LABEL[f].toLowerCase()}
                </MenuItem>
              ))}
            <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
            <a
              href={sub.manageUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="block w-full rounded-lg px-3 py-3 text-left hover:bg-slate-100 dark:hover:bg-slate-800 sm:hidden"
            >
              {sub.manageUrlSource === "search" ? "How to cancel ↗" : "Manage subscription ↗"}
            </a>
            <Link href={chargesHref} className="block w-full rounded-lg px-3 py-3 text-left hover:bg-slate-100 dark:hover:bg-slate-800 sm:py-2">
              View charges
            </Link>
            <MenuItem onClick={() => { setMenu(false); setEditingLink(true); }}>
              {sub.manageUrlSource === "custom" ? "Edit manage link" : "Set manage link"}
            </MenuItem>
            <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
            <MenuItem danger onClick={() => update({ id: sub.id, status: "ignored" })}>
              Not a subscription
            </MenuItem>
          </div>
          </>
        ) : null}
      </div>
    </div>
    {editingLink ? (
      <form
        className="mt-3 flex flex-wrap items-center gap-2 sm:pl-[3.25rem]"
        onSubmit={(e) => {
          e.preventDefault();
          const problem = linkError(linkDraft);
          setLinkProblem(problem);
          if (problem) return;
          update({ id: sub.id, manageUrl: normalizeLink(linkDraft) }, () => setEditingLink(false));
        }}
      >
        <input
          type="text"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-label="Link to manage this subscription"
          aria-invalid={Boolean(linkProblem)}
          value={linkDraft}
          onChange={(e) => {
            setLinkDraft(e.target.value);
            if (linkProblem) setLinkProblem(linkError(e.target.value));
          }}
          placeholder="netflix.com/account"
          className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
          autoFocus
        />
        <button type="submit" disabled={pending} className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">
          Save
        </button>
        {sub.manageUrlSource === "custom" ? (
          <button type="button" disabled={pending} onClick={() => update({ id: sub.id, manageUrl: "" }, () => setEditingLink(false))} className="rounded-lg px-3 py-1.5 text-sm text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
            Reset
          </button>
        ) : null}
        <button type="button" onClick={() => {
            setLinkProblem(null);
            setEditingLink(false);
          }} className="rounded-lg px-3 py-1.5 text-sm text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
          Cancel
        </button>
        {linkProblem ? (
          <div className="w-full">
            <FieldError>{linkProblem}</FieldError>
          </div>
        ) : null}
      </form>
    ) : null}
    {error ? <p className="mt-2 pl-[3.25rem] text-xs text-rose-600 dark:text-rose-400">{error}</p> : null}
    </li>
  );
}

function MenuItem({ children, onClick, danger }: { children: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "block w-full rounded-lg px-3 py-3 text-left sm:py-2 hover:bg-slate-100 dark:hover:bg-slate-800",
        danger && "text-rose-600 dark:text-rose-400"
      )}
    >
      {children}
    </button>
  );
}
