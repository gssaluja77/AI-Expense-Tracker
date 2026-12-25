import { formatCurrency } from "@/lib/utils/format";

/**
 * "You owe me" messages the USER sends from their own WhatsApp / share menu.
 * TrackFlow never contacts anyone itself. Pure helpers, safe on both sides.
 */

const MAX_LINES = 10;

export interface ReminderItem {
  merchant: string;
  /** ISO date. */
  date: string;
  share: number;
  currency: string;
}

export function buildReminder(input: {
  name: string;
  /** Unsettled shares, newest first. */
  items: ReminderItem[];
  /** Total in the user's base currency. */
  owed: number;
  baseCurrency: string;
  upiId?: string | null;
}): string {
  const { name, items, owed, baseCurrency, upiId } = input;
  const total = formatCurrency(owed, baseCurrency);
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

  const lines = items
    .slice(0, MAX_LINES)
    .map((i) => `• ${i.merchant}, ${day(i.date)}: ${formatCurrency(i.share, i.currency)}`);
  if (items.length > MAX_LINES) lines.push(`• and ${items.length - MAX_LINES} more`);

  const parts = [`Hi ${name}! A quick reminder that you owe me ${total} for:`, lines.join("\n")];
  // UPI only moves rupees.
  if (upiId && baseCurrency === "INR") parts.push(`You can pay me by UPI: ${upiId}`);
  parts.push("Thanks!");
  return parts.join("\n\n");
}

/** Opens a chat with this number, or WhatsApp's contact picker without one. */
export function whatsAppUrl(text: string, phone?: string | null): string {
  return `https://wa.me/${phone ?? ""}?text=${encodeURIComponent(text)}`;
}

/**
 * Digits with country code, as wa.me wants them ("919876543210"), or null if
 * it isn't a usable number. A bare 10-digit Indian mobile number gets 91.
 */
export function normalizePhone(input: string): string | null {
  const trimmed = input.trim();
  if (/[^\d\s()+.-]/.test(trimmed)) return null;
  const digits = trimmed.replace(/\D/g, "");
  const international = trimmed.startsWith("+") ? digits : digits.startsWith("00") ? digits.slice(2) : null;
  if (international !== null) return /^[1-9]\d{7,14}$/.test(international) ? international : null;
  if (/^0?[6-9]\d{9}$/.test(digits)) return `91${digits.slice(-10)}`;
  if (/^91[6-9]\d{9}$/.test(digits)) return digits;
  return null;
}

/** e.g. "name@bank". */
export const UPI_ID_RE = /^[a-z0-9._-]{2,256}@[a-z][a-z0-9]{1,63}$/i;
