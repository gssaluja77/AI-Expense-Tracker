"use client";

import { useEffect } from "react";

/** Registers /sw.js once per page load (needed for install + push). */
export function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((err) => {
      console.warn("[pwa] service worker registration failed", err);
    });
  }, []);
  return null;
}
