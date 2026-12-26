"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Phone-style sheet that slides up from the bottom. Tap outside to close. */
export function BottomSheet({
  title,
  label,
  onClose,
  children,
}: {
  title: ReactNode;
  /** Read out by screen readers when the sheet opens. */
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const [mounted, setMounted] = useState(false);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
    const previous = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      previous?.focus?.({ preventScroll: true });
    };
    // Opened once per mount; `onClose` is only called, never awaited.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (mounted) panel.current?.focus({ preventScroll: true });
  }, [mounted]);

  if (!mounted) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center" role="dialog" aria-modal="true" aria-label={label}>
      <button
        type="button"
        aria-label="Close"
        tabIndex={-1}
        onClick={onClose}
        className="sheet-backdrop absolute inset-0 h-full w-full cursor-default bg-slate-900/60"
      />
      <div
        ref={panel}
        tabIndex={-1}
        className="sheet-panel relative max-h-[85dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-3xl border-t border-slate-200 bg-white pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] shadow-2xl outline-none dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="sticky top-0 z-10 bg-white pb-2 pt-2.5 dark:bg-slate-900">
          <span aria-hidden className="mx-auto block h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>
        <div className="px-5 pb-3">{title}</div>
        {children}
      </div>
    </div>,
    document.body
  );
}

/** Full-width row inside a sheet, big enough for a thumb. */
export const sheetItemClass =
  "flex min-h-[3.25rem] w-full items-center gap-3.5 px-5 text-left text-base font-medium text-slate-800 active:bg-slate-100 disabled:opacity-50 dark:text-slate-100 dark:active:bg-slate-800";
