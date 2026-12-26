"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";

/**
 * Installed apps have no pull-to-refresh and no browser reload button. A full
 * reload, so it also picks up a new version of TrackFlow, not just new data.
 */
export function RefreshButton() {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        setBusy(true);
        window.location.reload();
      }}
      disabled={busy}
      aria-label={busy ? "Refreshing" : "Refresh"}
      title="Refresh"
      className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 shadow-sm transition active:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:active:bg-slate-800"
    >
      <RefreshCw className={busy ? "h-5 w-5 animate-spin" : "h-5 w-5"} />
    </button>
  );
}
