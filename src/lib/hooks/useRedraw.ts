"use client";

import { useEffect, useReducer } from "react";

/**
 * After a Server Action the new data arrives quickly, but Next.js can leave
 * it waiting until something else redraws the page, so old rows stay on
 * screen. Pass whatever changes when the action is done (e.g. its message):
 * the component then redraws a few times.
 */
export function useRedraw(signal: unknown) {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!signal) return;
    const timer = setInterval(redraw, 200);
    const stop = setTimeout(() => clearInterval(timer), 4_000);
    return () => {
      clearInterval(timer);
      clearTimeout(stop);
    };
  }, [signal]);
}
