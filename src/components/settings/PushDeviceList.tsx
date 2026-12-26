"use client";

import { Loader2, Monitor, Smartphone } from "lucide-react";
import { formatDate } from "@/lib/utils/format";

export interface PushDevice {
  endpoint: string;
  label?: string;
  createdAt: string;
}

/** Every device that gets this account's notifications, with a way to drop old ones. */
export function PushDeviceList({
  devices,
  currentEndpoint,
  busyEndpoint,
  onRemove,
}: {
  devices: PushDevice[];
  currentEndpoint: string | null;
  busyEndpoint: string | null;
  onRemove: (device: PushDevice) => void;
}) {
  if (!devices.length) return null;
  return (
    <div className="mt-4">
      <p className="text-xs font-medium text-slate-600 dark:text-slate-400">Devices that get notifications</p>
      <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
        {devices.map((d) => {
          const isThis = d.endpoint === currentEndpoint;
          const label = d.label || "Unknown device";
          const Icon = /iPhone|iPad|Android/.test(label) ? Smartphone : Monitor;
          const added = formatDate(d.createdAt);
          return (
            <li key={d.endpoint} className="flex items-center gap-3 px-3 py-2">
              <Icon className="h-4 w-4 shrink-0 text-slate-500" />
              <div className="min-w-0 flex-1 text-sm">
                <p className="truncate text-slate-800 dark:text-slate-100">{label}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isThis ? <strong className="font-semibold text-emerald-700 dark:text-emerald-400">This device · </strong> : null}
                  added {added}
                </p>
              </div>
              <button
                type="button"
                disabled={busyEndpoint !== null}
                onClick={() => onRemove(d)}
                aria-label={`Remove ${label}, added ${added}`}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-slate-600 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-60 dark:text-slate-300 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
              >
                {busyEndpoint === d.endpoint ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Remove
              </button>
            </li>
          );
        })}
      </ul>
      {devices.length > 1 ? (
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          Seeing an old one? Adding TrackFlow to your home screen again counts as a new device, so you can remove the
          earlier entry.
        </p>
      ) : null}
    </div>
  );
}
