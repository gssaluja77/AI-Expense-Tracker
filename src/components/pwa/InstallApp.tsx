"use client";

import { Download, Share, Smartphone, X } from "lucide-react";
import { dismissInstallCard, promptInstall, useInstallState, useShowInstallCard } from "@/lib/pwa/install";

function InstallButton() {
  return (
    <button
      type="button"
      onClick={() => void promptInstall()}
      className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-700 sm:w-auto"
    >
      <Download className="h-4 w-4" />
      Install
    </button>
  );
}

function IosSteps() {
  return (
    <ol className="list-decimal space-y-1 pl-4 text-sm text-slate-700 dark:text-slate-300">
      <li>
        Tap <Share aria-hidden className="mx-0.5 inline h-4 w-4 align-text-bottom" /> <strong>Share</strong> in your
        browser. If you don&apos;t see it, look in the <strong>⋯</strong> menu.
      </li>
      <li>
        Choose <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.
      </li>
    </ol>
  );
}

/** Overview card, only on phones that don't have the app yet. */
export function InstallCard() {
  const show = useShowInstallCard();
  const state = useInstallState();
  if (!show) return null;

  return (
    <section
      aria-labelledby="install-card-title"
      className="mt-4 rounded-2xl border border-brand-200 bg-brand-50 p-4 dark:border-brand-900/50 dark:bg-brand-950/30"
    >
      <div className="flex items-start gap-3">
        <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-brand-600 dark:text-brand-300" />
        <div className="min-w-0 flex-1">
          <h2 id="install-card-title" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Add TrackFlow to your phone
          </h2>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
            Open it in one tap, full screen, and get notifications.
          </p>
        </div>
        <button
          type="button"
          onClick={dismissInstallCard}
          aria-label="Close"
          className="tap-target rounded-md p-1 text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-3">{state === "ios" ? <IosSteps /> : <InstallButton />}</div>
    </section>
  );
}

/** Settings row, always there for anyone who closed the card. */
export function InstallRow() {
  const state = useInstallState();
  return (
    <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-slate-700 dark:text-slate-300">Install app</p>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          {state === "installed"
            ? "TrackFlow is installed on this device."
            : state === "manual"
              ? "Open your browser's menu and choose Install app or Add to Home screen. If you don't see it, TrackFlow may already be installed, or this browser can't install it."
              : "Get TrackFlow as an app with its own icon, full screen."}
        </p>
        {state === "ios" ? (
          <div className="mt-3">
            <IosSteps />
          </div>
        ) : null}
      </div>
      {state === "prompt" ? <InstallButton /> : null}
    </div>
  );
}
