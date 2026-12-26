"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowRight, Inbox } from "lucide-react";
import { announcePendingReviews } from "@/components/layout/usePendingReviews";
import type { InboxPulse } from "@/lib/gmail/queries";
import { SYNC_STARTED_EVENT } from "@/lib/gmail/sync-event";

const POLL_MS = 3_000;

function isTyping(): boolean {
  return Boolean(document.activeElement?.matches("input, textarea, select"));
}

/**
 * Shown on every dashboard page while imported emails need a decision,
 * except on the inbox itself, which is where the link goes.
 *
 * It lives in the layout, which doesn't re-render on client navigation, so
 * it re-reads the count when the page changes or the tab regains focus. It
 * also follows a running Gmail sync and refreshes whatever page is open once
 * the sync is done or data changed elsewhere (another device, a scheduled
 * import), which also clears the pages the browser kept. It waits if that
 * would pull a form from under someone typing.
 */
export function PendingReviewBanner({ initial }: { initial: InboxPulse }) {
  const { count: initialCount, syncing: initialSyncing, version: initialVersion } = initial;
  const pathname = usePathname();
  const router = useRouter();
  const [count, setCount] = useState(initialCount);
  const [syncing, setSyncing] = useState(initialSyncing);
  const [refreshDue, setRefreshDue] = useState(false);

  // What the pages kept in the browser were built from. A new layout render
  // means that cache was just cleared, so its version is the new baseline.
  const version = useRef(initialVersion);
  useEffect(() => {
    version.current = initialVersion;
  }, [initialVersion]);

  // Server Actions (approve, dismiss, sync) revalidate the layout.
  useEffect(() => setCount(initialCount), [initialCount]);
  useEffect(() => setSyncing(initialSyncing), [initialSyncing]);
  useEffect(() => announcePendingReviews(count), [count]);

  useEffect(() => {
    const onStart = () => setSyncing(true);
    window.addEventListener(SYNC_STARTED_EVENT, onStart);
    return () => window.removeEventListener(SYNC_STARTED_EVENT, onStart);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch("/api/inbox/pending", { signal: controller.signal });
        if (!res.ok) return;
        const data = (await res.json()) as InboxPulse;
        setCount(data.count);
        setSyncing(data.syncing);
        const changed = version.current !== "" && data.version !== version.current;
        version.current = data.version;
        if (changed || (syncing && !data.syncing)) setRefreshDue(true);
      } catch {
        /* offline or navigating away: keep the last known state */
      }
    };
    void check();
    const timer = syncing ? setInterval(check, POLL_MS) : undefined;
    document.addEventListener("visibilitychange", check);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [pathname, syncing]);

  useEffect(() => {
    if (!refreshDue) return;
    const tryRefresh = () => {
      if (isTyping()) return;
      setRefreshDue(false);
      router.refresh();
    };
    tryRefresh();
    const timer = setInterval(tryRefresh, 1_000);
    return () => clearInterval(timer);
  }, [refreshDue, router]);

  if (count <= 0 || pathname.startsWith("/dashboard/inbox")) return null;

  // Height + margin must match --review-banner in globals.css.
  return (
    <Link
      href="/dashboard/inbox"
      data-review-banner
      className="mx-auto mb-4 flex h-12 max-w-6xl items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 text-sm text-amber-900 transition hover:bg-amber-100 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200 dark:hover:bg-amber-950/50"
    >
      <span className="flex min-w-0 items-center gap-2">
        <Inbox className="h-4 w-4 shrink-0" />
        <span className="truncate">
          {count} expense email{count === 1 ? "" : "s"} waiting for a quick review
        </span>
      </span>
      <ArrowRight className="h-4 w-4 shrink-0" />
    </Link>
  );
}
