"use client";

import { useEffect, useState, useTransition } from "react";
import { BellRing, Loader2, Share, Smartphone } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import {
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
  const os = /Android/.test(ua) ? "Android" : isIos() ? "iPhone/iPad" : /Windows/.test(ua) ? "Windows" : /Mac/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "device";
  const browser = /Edg\//.test(ua) ? "Edge" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  return `${browser} on ${os}`;
}

export function PushDeviceRow({ vapidPublicKey }: { vapidPublicKey: string | null }) {
  const [state, setState] = useState<State>("loading");
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    (async () => {
      if (!vapidPublicKey) return setState("unconfigured");
      const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
      if (!supported) return setState(isIos() && !isStandalone() ? "ios-install" : "unsupported");
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      setState(sub ? "on" : "off");
      // Keep the server copy fresh (browsers can rotate endpoints).
      if (sub) await savePushSubscriptionAction({ ...sub.toJSON(), label: deviceLabel() });
    })().catch(() => setState("unsupported"));
  }, [vapidPublicKey]);

  const enable = () =>
    startTransition(async () => {
      setMessage(null);
      try {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          setState(permission === "denied" ? "denied" : "off");
          return;
        }
        const reg = await navigator.serviceWorker.ready;
        const sub =
          (await reg.pushManager.getSubscription()) ??
          (await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(vapidPublicKey!) as BufferSource,
          }));
        const res = await savePushSubscriptionAction({ ...sub.toJSON(), label: deviceLabel() });
        if (!res.ok) throw new Error(res.error);
        setState("on");
        const test = await sendTestPushAction();
        setMessage(test.ok ? { tone: "ok", text: "Enabled — a test notification is on its way." } : { tone: "error", text: test.error });
      } catch (err) {
        setMessage({ tone: "error", text: err instanceof Error ? err.message : "Could not enable notifications." });
      }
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
    });

  const test = () =>
    startTransition(async () => {
      const res = await sendTestPushAction();
      setMessage(res.ok ? { tone: "ok", text: res.message ?? "Sent." } : { tone: "error", text: res.error });
    });

  const button =
    "inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition disabled:opacity-60";

  return (
    <div className="px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-300">
            <Smartphone className="h-4 w-4" />
            Push notifications on this device
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {state === "on" && "On — you'll get the alerts you switch on below."}
            {state === "off" && "Get alerts on your phone or computer, even when TrackFlow is closed."}
            {state === "denied" && "Blocked in your browser. Allow notifications for this site in browser settings, then reload."}
            {state === "unsupported" && "This browser doesn't support push notifications."}
            {state === "unconfigured" && "Push isn't configured on the server yet (VAPID keys — see README)."}
            {state === "loading" && "Checking…"}
          </p>
        </div>
        <div className="flex items-center gap-2">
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
              <button type="button" onClick={disable} disabled={pending} className={cn(button, "text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800")}>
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
        <p className={cn("mt-3 text-xs", message.tone === "ok" ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>
          {message.text}
        </p>
      ) : null}
    </div>
  );
}
