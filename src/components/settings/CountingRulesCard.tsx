"use client";

import { useTransition } from "react";
import { EyeOff, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { deleteCountingRuleAction } from "@/actions/counting";
import type { CountingRuleItem } from "@/lib/counting/store";

/** The remembered answers to "should money like this count?". */
export function CountingRulesCard({ rules }: { rules: CountingRuleItem[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const remove = (id: string) =>
    startTransition(async () => {
      await deleteCountingRuleAction(id);
      router.refresh();
    });

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-900/30 dark:text-brand-400">
          <EyeOff className="h-4 w-4" />
        </span>
        <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Not counted in totals</h2>
      </div>
      <div className="space-y-3 px-5 py-4 text-sm text-slate-600 dark:text-slate-400">
        <p>
          Self transfers, and store credit that can never become cash, like a Google Play balance or gift cards, stay in
          your history but are left out of totals. If we&apos;re not sure about something, we ask you once and remember.
          To leave out anything else, open a transaction and choose “Don&apos;t count this”.
        </p>
        {rules.length ? (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {rules.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <span className="min-w-0 truncate">
                  <span className="font-medium text-slate-800 dark:text-slate-100">{r.label}</span>{" "}
                  {r.type === "income" ? "income" : "spending"}: {r.count ? "always counted" : "not counted"}
                </span>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => remove(r.id)}
                  aria-label={`Forget the rule for ${r.label}`}
                  title="Forget this rule"
                  className="tap-target shrink-0 rounded p-1 text-slate-400 hover:text-rose-500 disabled:opacity-50"
                >
                  <X className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
