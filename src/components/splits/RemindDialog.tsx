"use client";

import { useEffect, useState } from "react";
import { Check, Copy, MessageCircle, Share2, X } from "lucide-react";
import { saveContactPhoneAction } from "@/actions/splits";
import { normalizePhone, whatsAppUrl } from "@/lib/splits/reminder";

interface RemindDialogProps {
  person: { key: string; name: string };
  initialText: string;
  /** Saved number: digits with country code. */
  savedPhone: string | null;
  /** Nudge to add a UPI ID in Settings. */
  suggestUpi: boolean;
  onClose: () => void;
}

/** Write a reminder and hand it to WhatsApp, the share menu or the clipboard. */
export function RemindDialog({ person, initialText, savedPhone, suggestUpi, onClose }: RemindDialogProps) {
  const [text, setText] = useState(initialText);
  const [phoneInput, setPhoneInput] = useState(savedPhone ? `+${savedPhone}` : "");
  const [canShare, setCanShare] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const phone = phoneInput.trim() ? normalizePhone(phoneInput) : null;
  const phoneInvalid = phoneInput.trim() !== "" && phone === null;

  useEffect(() => setCanShare(typeof navigator.share === "function"), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const savePhone = async () => {
    if (phoneInvalid || phone === savedPhone) return;
    const res = await saveContactPhoneAction({ key: person.key, phone: phone ?? "" });
    if (!res.ok) setError(res.error);
  };

  const share = async () => {
    try {
      await navigator.share({ text });
    } catch {
      /* the user closed the share menu */
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Could not copy. Select the text and copy it yourself.");
    }
  };

  const secondary =
    "inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800";
  const field =
    "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm shadow-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200 dark:border-slate-800 dark:bg-slate-950 dark:focus:ring-brand-900/50";
  const canSend = text.trim() !== "" && !phoneInvalid;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="remind-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="min-w-0">
            <h2 id="remind-title" className="truncate text-lg font-semibold">
              Remind {person.name}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">Nothing is sent until you press send in WhatsApp.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="shrink-0 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-5">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Message</span>
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={9} className={field} />
          </label>
          {suggestUpi ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tip: add your UPI ID in Settings and it will be included here.
            </p>
          ) : null}
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              Phone number (optional, saved for next time)
            </span>
            <input
              type="tel"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              onBlur={savePhone}
              placeholder="98765 43210 or +44 7700 900123"
              aria-invalid={phoneInvalid}
              className={field}
            />
            <span className={`mt-1 block text-xs ${phoneInvalid ? "text-rose-600 dark:text-rose-400" : "text-slate-500 dark:text-slate-400"}`}>
              {phoneInvalid
                ? "Enter a 10-digit Indian mobile number, or include the country code, like +44."
                : phone
                  ? "WhatsApp opens the chat with this number."
                  : "Leave it empty to pick the chat in WhatsApp."}
            </span>
          </label>
          {error ? <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p> : null}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-5 py-4 dark:border-slate-800">
          <button type="button" onClick={copy} disabled={!text.trim()} className={secondary}>
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copied ? "Copied" : "Copy"}
          </button>
          {canShare ? (
            <button type="button" onClick={share} disabled={!text.trim()} className={secondary}>
              <Share2 className="h-4 w-4" />
              Share
            </button>
          ) : null}
          <a
            href={canSend ? whatsAppUrl(text, phone) : undefined}
            aria-disabled={!canSend}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 ${canSend ? "" : "pointer-events-none opacity-50"}`}
          >
            <MessageCircle className="h-4 w-4" />
            Open WhatsApp
          </a>
        </div>
      </div>
    </div>
  );
}
