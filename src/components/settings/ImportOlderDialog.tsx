"use client";

import { useState } from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

/** Start of the chosen period, on the user's own clock. */
function startOf(choice: string): Date {
  const now = new Date();
  if (choice === "month") return new Date(now.getFullYear(), now.getMonth(), 1);
  return new Date(now.getTime() - Number(choice) * 86_400_000);
}

/** The same choice as when connecting, without having to reconnect Gmail. */
export function ImportOlderDialog({
  options,
  pending,
  onImport,
  onClose,
}: {
  options: Array<{ value: string; label: string }>;
  pending: boolean;
  onImport: (from: string) => void;
  onClose: () => void;
}) {
  const [choice, setChoice] = useState("30");

  return (
    <ConfirmDialog
      open
      title="Import older emails"
      confirmLabel="Import"
      pending={pending}
      onConfirm={() => onImport(startOf(choice).toISOString())}
      onClose={onClose}
      description={
        <div className="space-y-3">
          <label className="block space-y-1.5">
            <span>Import emails from</span>
            <select
              value={choice}
              onChange={(e) => setChoice(e.target.value)}
              disabled={pending}
              className="w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <p className="text-xs">
            Emails already handled are left alone, so nothing is added twice. A long period can take several syncs. It
            continues by itself.
          </p>
        </div>
      }
    />
  );
}
