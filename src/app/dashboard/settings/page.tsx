import { requireUser } from "@/lib/auth/session";
import { SettingsForm } from "@/components/settings/SettingsForm";
import { GmailConnectionCard } from "@/components/settings/GmailConnectionCard";
import { CountingRulesCard } from "@/components/settings/CountingRulesCard";
import { listCountingRules } from "@/lib/counting/store";
import { getGmailStatus } from "@/lib/gmail/queries";
import { PushDeviceRow } from "@/components/settings/PushDeviceRow";

export const metadata = { title: "Settings" };
export const dynamic = "force-dynamic";
// "Sync now" runs as a Server Action on this page.
export const maxDuration = 60;

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ gmail?: string }>;
}) {
  const [user, params] = await Promise.all([requireUser(), searchParams]);
  const [gmail, countingRules] = await Promise.all([
    getGmailStatus(user.appUserId),
    listCountingRules(user.appUserId),
  ]);

  return (
    <div className="mx-auto max-w-2xl space-y-6 pb-8">
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Settings
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Manage your profile, currency, connected Gmail, and notification preferences.
        </p>
      </div>

      <SettingsForm
        user={user}
        extraSections={
          <>
            <GmailConnectionCard status={gmail} flash={params.gmail ?? null} />
            <CountingRulesCard rules={countingRules} />
          </>
        }
        pushRow={
          <PushDeviceRow
            vapidPublicKey={
              process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY
                ? process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
                : null
            }
          />
        }
      />
    </div>
  );
}
