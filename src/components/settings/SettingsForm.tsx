"use client";

import { useActionState, useEffect, useRef, useState, startTransition } from "react";
import { useFormErrors } from "@/lib/hooks/useFormErrors";
import { FieldError } from "@/components/ui/FieldError";
import { validateSettings } from "@/lib/validation/forms";
import Image from "next/image";
import {
  User as UserIcon,
  Globe,
  Bell,
  LogOut,
  Check,
  AlertCircle,
  Download,
  Palette,
  Smartphone,
  HandCoins,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { InstallRow } from "@/components/pwa/InstallApp";
import { ThemePicker } from "@/components/ThemeToggle";
import { SUPPORTED_CURRENCIES } from "@/lib/constants/currencies";
import { saveSettingsAction, type SettingsActionState } from "@/actions/settings";
import { signOutAction } from "@/actions/auth";
import type { CachedUserProfile } from "@/lib/auth/user-profile";

/* ── small reusable layout pieces ────────────────────────────── */

function SectionCard({
  icon: Icon,
  title,
  children,
}: {
  icon: React.ElementType;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-900/30 dark:text-brand-400">
          <Icon className="h-4 w-4" />
        </span>
        <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-200">{title}</h2>
      </div>
      <div className="divide-y divide-slate-100 dark:divide-slate-800">{children}</div>
    </div>
  );
}

function Row({
  children,
  className,
  stack,
}: {
  children: React.ReactNode;
  className?: string;
  /** Put a wide control under its label on phones. */
  stack?: boolean;
}) {
  return (
    <div
      className={cn(
        "px-5 py-4",
        stack
          ? "flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
          : "flex items-center justify-between gap-4",
        className
      )}
    >
      {children}
    </div>
  );
}

function Label({ children, sub }: { children: React.ReactNode; sub?: string }) {
  return (
    <div className="min-w-0 flex-1">
      <p className="text-sm font-medium text-slate-700 dark:text-slate-300">{children}</p>
      {sub && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{sub}</p>}
    </div>
  );
}

function Toggle({
  name,
  label,
  checked,
  onChange,
}: {
  name: string;
  label: string;
  checked: boolean;
  onChange: (val: boolean) => void;
}) {
  return (
    <>
      <input type="hidden" name={name} value={checked ? "true" : "false"} />
      <button
        type="button"
        role="switch"
        aria-label={label}
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn(
          "tap-target relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors duration-200",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 dark:ring-offset-slate-900",
          checked ? "bg-brand-600" : "bg-slate-200 dark:bg-slate-700"
        )}
      >
        <span
          className={cn(
            "pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow-sm ring-0 transition-transform duration-200",
            checked ? "translate-x-5" : "translate-x-0"
          )}
        />
      </button>
    </>
  );
}

function SelectField({
  name,
  label,
  defaultValue,
  options,
}: {
  name: string;
  label: string;
  defaultValue: string;
  options: { value: string; label: string }[];
}) {
  return (
    <select
      name={name}
      aria-label={label}
      defaultValue={defaultValue}
      className="w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 sm:w-auto sm:max-w-[60%]"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/* ── constants ────────────────────────────────────────────────── */

const LOCALES = [
  { value: "en-IN", label: "English (India)" },
  { value: "en-US", label: "English (US)" },
];

const TIMEZONES = [
  { value: "Asia/Kolkata", label: "Asia/Kolkata (IST, UTC+5:30)" },
  { value: "America/New_York", label: "America/New_York (EST, UTC-5)" },
  { value: "America/Los_Angeles", label: "America/Los_Angeles (PST, UTC-8)" },
  { value: "America/Chicago", label: "America/Chicago (CST, UTC-6)" },
  { value: "Europe/London", label: "Europe/London (GMT, UTC+0)" },
  { value: "Europe/Paris", label: "Europe/Paris (CET, UTC+1)" },
  { value: "Asia/Singapore", label: "Asia/Singapore (SGT, UTC+8)" },
  { value: "Asia/Tokyo", label: "Asia/Tokyo (JST, UTC+9)" },
  { value: "Australia/Sydney", label: "Australia/Sydney (AEDT, UTC+11)" },
];

/* ── main form ────────────────────────────────────────────────── */

export function SettingsForm({
  user,
  extraSections,
  pushRow,
}: {
  user: CachedUserProfile;
  /** Rendered between the preferences form and the account section. */
  extraSections?: React.ReactNode;
  /** "Enable push on this device" row, shown at the top of Notifications. */
  pushRow?: React.ReactNode;
}) {
  const [state, formAction, pending] = useActionState<SettingsActionState, FormData>(
    saveSettingsAction,
    {}
  );

  const [notifBudget, setNotifBudget] = useState(user.preferences.notifyOnBudgetExceeded);
  const [notifSubscription, setNotifSubscription] = useState(
    user.preferences.notifyOnSubscriptionDetected
  );
  const [notifBill, setNotifBill] = useState(user.preferences.notifyOnPredictedBill);
  const [notifEmail, setNotifEmail] = useState(user.preferences.notifyOnEmailImport ?? true);

  const { errors, check, formProps } = useFormErrors(validateSettings);
  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!check(e.currentTarget)) return;
    const data = new FormData(e.currentTarget);
    startTransition(() => formAction(data));
  };

  const feedbackRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.success || state.error) {
      feedbackRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [state]);

  return (
    <div className="space-y-5 sm:space-y-8">
    <form {...formProps} onSubmit={handleSubmit} className="space-y-5 sm:space-y-8">
      {/* Feedback banner */}
      {(state.success || state.error) && (
        <div
          ref={feedbackRef}
          className={cn(
            "flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium",
            state.success
              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400"
              : "bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-400"
          )}
        >
          {state.success ? (
            <Check className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          {state.success ? "Settings saved successfully." : state.error}
        </div>
      )}

      {/* ── Profile ── */}
      <SectionCard icon={UserIcon} title="Profile">
        <Row>
          <div className="flex min-w-0 items-center gap-3">
            {user.image ? (
              <Image
                src={user.image}
                alt={user.name ?? "Avatar"}
                width={44}
                height={44}
                className="h-11 w-11 shrink-0 rounded-full object-cover"
              />
            ) : (
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-100 text-lg font-semibold text-brand-700 dark:bg-brand-900/40 dark:text-brand-300">
                {(user.name ?? user.email)[0].toUpperCase()}
              </span>
            )}
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">
                {user.name ?? "No name"}
              </p>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">{user.email}</p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 sm:hidden">Managed by Google / Facebook</p>
            </div>
          </div>
          <p className="hidden shrink-0 text-xs text-slate-500 dark:text-slate-400 sm:block">
            Managed by Google / Facebook
          </p>
        </Row>
      </SectionCard>

      {/* ── Appearance (saved on this device, applies immediately) ── */}
      <SectionCard icon={Palette} title="Appearance">
        <Row stack>
          <Label sub="System follows your device setting. Saved on this device.">Theme</Label>
          <ThemePicker />
        </Row>
      </SectionCard>

      {/* ── Install on this device ── */}
      <SectionCard icon={Smartphone} title="App">
        <InstallRow />
      </SectionCard>

      {/* ── Currency & Locale ── */}
      <SectionCard icon={Globe} title="Currency & Locale">
        <Row stack>
          <Label sub="All transactions are converted to this currency for reporting">
            Base currency
          </Label>
          <SelectField
            name="baseCurrency"
            label="Base currency"
            defaultValue={user.baseCurrency}
            options={SUPPORTED_CURRENCIES.map((c) => ({ value: c.code, label: c.label }))}
          />
        </Row>
        <Row stack>
          <Label sub="Affects date and number formatting throughout the app">
            Language and format
          </Label>
          <SelectField label="Language and format" name="locale" defaultValue={user.locale} options={LOCALES} />
        </Row>
        <Row stack>
          <Label sub="Used for relative date display and bill-due calculations">
            Time zone
          </Label>
          <SelectField label="Time zone" name="timeZone" defaultValue={user.timeZone} options={TIMEZONES} />
        </Row>
      </SectionCard>

      {/* ── Getting paid back ── */}
      <SectionCard icon={HandCoins} title="Splits">
        <Row stack>
          <Label sub="Added to the reminders you send friends, so they know where to pay">Your UPI ID</Label>
          <div className="w-full sm:w-56">
          <input
            name="upiId"
            aria-label="Your UPI ID"
            defaultValue={user.upiId ?? ""}
            placeholder="name@bank"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          />
          <FieldError>{errors.upiId}</FieldError>
          </div>
        </Row>
      </SectionCard>

      {/* ── Notifications ── */}
      <SectionCard icon={Bell} title="Notifications">
        {pushRow}
        <Row>
          <Label sub="Alert when you get close to a budget limit or go over it">
            Budget exceeded
          </Label>
          <Toggle label="Budget exceeded" name="notifyOnBudgetExceeded" checked={notifBudget} onChange={setNotifBudget} />
        </Row>
        <Row>
          <Label sub="Alert when a new recurring charge is detected">
            Subscription detected
          </Label>
          <Toggle
            name="notifyOnSubscriptionDetected"
            label="Subscription detected"
            checked={notifSubscription}
            onChange={setNotifSubscription}
          />
        </Row>
        <Row>
          <Label sub="Reminder 3 days before a subscription or bill renews">
            Predicted bill alert
          </Label>
          <Toggle label="Predicted bill alert" name="notifyOnPredictedBill" checked={notifBill} onChange={setNotifBill} />
        </Row>
        <Row>
          <Label sub="Summary when new expenses are imported from Gmail">
            Gmail imports
          </Label>
          <Toggle label="Gmail imports" name="notifyOnEmailImport" checked={notifEmail} onChange={setNotifEmail} />
        </Row>
      </SectionCard>

      {/* ── Save ── */}
      <div className="flex justify-end !mt-4">
        <button
          type="submit"
          disabled={pending}
          className="w-full rounded-xl bg-brand-600 px-6 py-3 sm:w-auto sm:py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {pending ? "Saving…" : "Save changes"}
        </button>
      </div>
    </form>

    {extraSections}

    {/* ── Data export ── */}
    <SectionCard icon={Download} title="Your data">
      <Row stack>
        <Label sub="Download every transaction to open in Excel, Google Sheets, or another app">
          Export transactions
        </Label>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <a
            href="/api/export?format=csv"
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-center text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            CSV
          </a>
          <a
            href="/api/export?format=json"
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-center text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            JSON
          </a>
        </div>
      </Row>
    </SectionCard>

    {/* ── Account / sign-out — must be OUTSIDE the settings <form> ── */}
    <SectionCard icon={LogOut} title="Account">
      <Row>
        <Label sub="You will be signed out and redirected to the home page">Sign out</Label>
        <form action={signOutAction}>
          <button
            type="submit"
            className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 transition hover:bg-red-100 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-400 dark:hover:bg-red-950/50"
          >
            Sign out
          </button>
        </form>
      </Row>
    </SectionCard>
    </div>
  );
}
