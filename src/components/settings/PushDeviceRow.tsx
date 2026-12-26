"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { BellRing, Loader2, Share, Smartphone } from "lucide-react";
import { PushDeviceList, type PushDevice } from "@/components/settings/PushDeviceList";
import { cn } from "@/lib/utils/cn";
import {
  listPushDevicesAction,
  removePushSubscriptionAction,
  savePushSubscriptionAction,
  sendTestPushAction,
} from "@/actions/push";

type State =
  | "loading"
  | "unconfigured"
  | "unsupported"
  | "ios-install"
  | "denied"
  | "off"
  | "on";

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function isIos(): boolean {
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (ua.includes("Mac") && navigator.maxTouchPoints > 1);
}

function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function deviceLabel(): string {
  const ua = navigator.userAgent;
  const os = /iPhone|iPod/.test(ua) ? "iPhone" : /Android/.test(ua) ? "Android" : isIos() ? "iPad" : /Windows/.test(ua) ? "Windows" : /Mac/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "device";
  const browser = /Edg\//.test(ua) ? "Edge" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  return isStandalone() ? `TrackFlow app on ${os}` : `${browser} on ${os}`;
}

/** True when the browser's subscription was made with a different server key. */
function usesOtherKey(sub: PushSubscription, publicKey: string): boolean {
  const current = sub.options.applicationServerKey;
  if (!current) return false;
  const a = new Uint8Array(current);
  const b = urlBase64ToUint8Array(publicKey);
  return a.length !== b.length || a.some((byte, i) => byte !== b[i]);
}

/**
 * Register this device with the browser and our server. `fresh` throws away
 * the browser's existing subscription first.
 */
async function registerDevice(publicKey: string, fresh = false): Promise<void> {
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub && (fresh || usesOtherKey(sub, publicKey))) {
    await removePushSubscriptionAction(sub.endpoint).catch(() => undefined);
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
  });
  const res = await savePushSubscriptionAction({ ...sub.toJSON(), label: deviceLabel() });
  if (!res.ok) throw new Error(res.error);
}

/** Send a test; if this device's registration went stale, renew it once. */
async function testDevice(publicKey: string) {
  const first = await sendTestPushAction();
  if (first.ok || !first.resubscribe) return first;
  await registerDevice(publicKey, true);
  return sendTestPushAction();
}

export function PushDeviceRow({ vapidPublicKey: rawKey }: { vapidPublicKey: string | null }) {
  const vapidPublicKey = rawKey?.trim().replace(/^["']|["']$/g, "").replace(/=+$/, "") || null;
  const [state, setState] = useState<State>("loading");
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const [devices, setDevices] = useState<PushDevice[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  /** Read the list again. Failing is fine: it's extra information. */
  const refreshDevices = useCallback(async () => {
    try {
      const [list, reg] = await Promise.all([
        listPushDevicesAction(),
        "serviceWorker" in navigator ? navigator.serviceWorker.getRegistration() : undefined,
      ]);
      const sub = await reg?.pushManager?.getSubscription();
      setCurrent(sub?.endpoint ?? null);
      // Newest first, with this device on top.
      setDevices(
        list.sort((a, b) =>
          a.endpoint === sub?.endpoint ? -1 : b.endpoint === sub?.endpoint ? 1 : b.createdAt.localeCompare(a.createdAt)
        )
      );
    } catch {
      /* keep what we have */
    }
  }, []);

  useEffect(() => {
    (async () => {
      if (!vapidPublicKey) return setState("unconfigured");
      const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
      if (!supported) return setState(isIos() && !isStandalone() ? "ios-install" : "unsupported");
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (!sub) return setState("off");
      setState("on");
      // Keep the server copy fresh: browsers rotate endpoints, keys change.
      await registerDevice(vapidPublicKey).catch((err) =>
        setMessage({ tone: "error", text: err instanceof Error ? err.message : "Could not register this device." })
      );
    })()
      .catch(() => setState("unsupported"))
      .finally(() => void refreshDevices());
  }, [vapidPublicKey, refreshDevices]);

  const enable = () =>
    startTransition(async () => {
      setMessage(null);
      try {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          setState(permission === "denied" ? "denied" : "off");
          return;
        }
        await registerDevice(vapidPublicKey!);
        setState("on");
        const test = await testDevice(vapidPublicKey!);
        setMessage(test.ok ? { tone: "ok", text: "Enabled. A test notification is on its way." } : { tone: "error", text: test.error });
      } catch (err) {
        setMessage({ tone: "error", text: err instanceof Error ? err.message : "Could not enable notifications." });
      }
      await refreshDevices();
    });

  const disable = () =>
    startTransition(async () => {
      setMessage(null);
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await removePushSubscriptionAction(sub.endpoint);
        await sub.unsubscribe().catch(() => undefined);
      }
      setState("off");
      await refreshDevices();
    });

  const removeDevice = async (device: PushDevice) => {
    if (device.endpoint === current) return disable();
    setRemoving(device.endpoint);
    setMessage(null);
    try {
      const res = await removePushSubscriptionAction(device.endpoint);
      if (!res.ok) setMessage({ tone: "error", text: res.error });
      await refreshDevices();
    } catch {
      setMessage({ tone: "error", text: "Could not remove it. Please try again." });
    } finally {
      setRemoving(null);
    }
  };

  const test = () =>
    startTransition(async () => {
      setMessage(null);
      try {
        const res = await testDevice(vapidPublicKey!);
        setMessage(res.ok ? { tone: "ok", text: res.message ?? "Sent." } : { tone: "error", text: res.error });
      } catch (err) {
        setMessage({ tone: "error", text: err instanceof Error ? err.message : "Could not send a test." });
      }
      await refreshDevices();
    });

  const button =
    "inline-flex items-center justify-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition disabled:opacity-60";

  return (
    <div className="px-5 py-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-300">
            <Smartphone className="h-4 w-4 shrink-0" />
            Push notifications on this device
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {state === "on" && "On. You'll get the alerts you switch on below."}
            {state === "off" && "Get alerts on your phone or computer, even when TrackFlow is closed."}
            {state === "denied" && "Blocked in your browser. Allow notifications for this site in browser settings, then reload."}
            {state === "unsupported" && "This browser doesn't support push notifications."}
            {state === "unconfigured" && "Notifications aren't available yet."}
            {state === "loading" && "Checking…"}
          </p>
        </div>
        <div className="flex items-center gap-2 [&>button]:flex-1 sm:[&>button]:flex-none">
          {state === "off" ? (
            <button type="button" onClick={enable} disabled={pending} className={cn(button, "bg-brand-600 text-white hover:bg-brand-700")}>
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <BellRing className="h-4 w-4" />}
              Enable
            </button>
          ) : null}
          {state === "on" ? (
            <>
              <button type="button" onClick={test} disabled={pending} className={cn(button, "border border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800")}>
                {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Send test
              </button>
              <button type="button" onClick={disable} disabled={pending} className={cn(button, "border border-transparent bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 sm:bg-transparent sm:text-slate-500 sm:dark:bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800")}>
                Turn off
              </button>
            </>
          ) : null}
        </div>
      </div>

      {state === "ios-install" ? (
        <p className="mt-3 flex items-start gap-2 rounded-xl bg-sky-50 px-3 py-2.5 text-xs text-sky-800 dark:bg-sky-950/40 dark:text-sky-200">
          <Share className="mt-0.5 h-4 w-4 shrink-0" />
          On iPhone, notifications need the app on your Home Screen: tap <strong>Share</strong> →{" "}
          <strong>Add to Home Screen</strong>, open TrackFlow from there, and come back to this page.
        </p>
      ) : null}

      {message ? (
        <p className={cn("mt-3 text-xs", message.tone === "ok" ? "text-emerald-700 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>
          {message.text}
        </p>
      ) : null}

      <PushDeviceList
        devices={devices}
        currentEndpoint={current}
        busyEndpoint={removing ?? (pending ? current : null)}
        onRemove={removeDevice}
      />
    </div>
  );
}
