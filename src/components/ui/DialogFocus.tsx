"use client";

import { useEffect } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]):not([tabindex="-1"]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]';

/**
 * Keyboard behaviour for every dialog in the app, in one place. While an
 * element with aria-modal="true" is open:
 *   - focus starts inside it, and Tab stays inside it;
 *   - the page behind doesn't scroll;
 *   - focus returns to where it was when the last one closes.
 */
export function DialogFocus() {
  useEffect(() => {
    let returnTo: HTMLElement | null = null;
    let lastOutside: HTMLElement | null = null;
    let open = false;

    const top = () => [...document.querySelectorAll<HTMLElement>('[aria-modal="true"]')].at(-1) ?? null;
    const inside = (dialog: HTMLElement) =>
      [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el.getClientRects().length > 0);

    const sync = () => {
      const dialog = top();
      if (dialog) {
        if (!open) {
          open = true;
          returnTo = lastOutside;
          document.documentElement.style.overflow = "hidden";
        }
        if (!dialog.contains(document.activeElement)) inside(dialog)[0]?.focus({ preventScroll: true });
      } else if (open) {
        open = false;
        document.documentElement.style.overflow = "";
        if (returnTo?.isConnected && (document.activeElement === document.body || !document.activeElement)) {
          returnTo.focus({ preventScroll: true });
        }
        returnTo = null;
      }
    };

    const onFocusIn = (e: FocusEvent) => {
      const el = e.target as HTMLElement;
      if (!el.closest('[aria-modal="true"]')) lastOutside = el;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const dialog = e.key === "Tab" ? top() : null;
      if (!dialog) return;
      const items = inside(dialog);
      if (!items.length) return;
      const [first, last] = [items[0], items[items.length - 1]];
      const at = document.activeElement;
      if (!dialog.contains(at) || (e.shiftKey ? at === first : at === last)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };

    const observer = new MutationObserver(sync);
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      observer.disconnect();
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("keydown", onKeyDown);
      document.documentElement.style.overflow = "";
    };
  }, []);
  return null;
}
