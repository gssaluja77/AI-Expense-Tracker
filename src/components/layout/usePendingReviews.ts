"use client";

import { useEffect, useState } from "react";

const EVENT = "trackflow:pending-reviews";

/** PendingReviewBanner keeps the count fresh and tells everyone else. */
export function announcePendingReviews(count: number) {
  window.dispatchEvent(new CustomEvent<number>(EVENT, { detail: count }));
}

/** Emails waiting for review, for badges in the navigation. */
export function usePendingReviews(initial: number): number {
  const [count, setCount] = useState(initial);
  useEffect(() => setCount(initial), [initial]);
  useEffect(() => {
    const onCount = (e: Event) => setCount((e as CustomEvent<number>).detail);
    window.addEventListener(EVENT, onCount);
    return () => window.removeEventListener(EVENT, onCount);
  }, []);
  return count;
}
