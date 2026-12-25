import Link from "next/link";
import { Mail } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { getGmailStatus, listImportedEmails, type InboxTab } from "@/lib/gmail/queries";
import { InboxView } from "@/components/inbox/InboxView";

export const metadata = { title: "Email inbox" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const TABS: InboxTab[] = ["review", "imported", "skipped"];

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ tab?: string; page?: string }> }) {
  const [user, params] = await Promise.all([requireUser(), searchParams]);
  const tab: InboxTab = TABS.includes(params.tab as InboxTab) ? (params.tab as InboxTab) : "review";
  const [status, list] = await Promise.all([
    getGmailStatus(user.appUserId),
    listImportedEmails(user.appUserId, tab, Number(params.page) || 1),
  ]);

  return (
    <div className="mx-auto max-w-4xl pb-8">
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight">Email inbox</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Expenses found in your Gmail. Confident ones are added automatically; the rest wait here for a quick check.
        </p>
      </div>

      {!status.connection ? (
        <div className="rounded-2xl border border-dashed border-slate-300 p-10 text-center dark:border-slate-700">
          <Mail className="mx-auto h-8 w-8 text-slate-400" />
          <p className="mt-3 font-medium">Gmail isn&apos;t connected yet</p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Connect it to import card alerts, receipts and subscription renewals automatically.
          </p>
          <Link
            href="/dashboard/settings"
            className="mt-4 inline-flex rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
          >
            Connect Gmail in Settings
          </Link>
        </div>
      ) : (
        <InboxView tab={tab} list={list} counts={status.counts} baseCurrency={user.baseCurrency} />
      )}
    </div>
  );
}
