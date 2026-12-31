import type { PaymentMethod } from "@/types/transaction";

/**
 * Is this email about a payment we already have? Pure rules, no database.
 *
 * The main idea: a bank or shop sends ONE email per transaction. So two
 * similar emails from the same sender are two transactions, even for the same
 * amount at the same place on the same day. A duplicate is one payment
 * reported by DIFFERENT sources, e.g. a bank alert plus the shop's receipt.
 *
 * Callers only compare transactions with the same type and currency, and an
 * amount that passes compareAmounts().
 */

export type DuplicateVerdict = "duplicate" | "unsure" | "distinct";

export interface EmailEvidence {
  from: string;
  subject: string;
  kind?: string;
  /** Reference / order numbers found in the email. */
  refs: string[];
}

export interface PaymentEvidence {
  /** Calendar day, YYYY-MM-DD, in the user's time zone. */
  day: string;
  merchant?: string;
  paymentMethod?: PaymentMethod;
}

/* -------------------------------- Amounts -------------------------------- */

/** How far apart two amounts of one payment can be when one was rounded. */
export const ROUNDING_GAP = 1;

/**
 * "rounded": 604.80 at the shop, 605 at the bank. Only when one side is a
 * whole number and the gap is tiny, so it's worth asking but never certain.
 */
export function compareAmounts(a: number, b: number): "same" | "rounded" | "different" {
  const gap = Math.abs(a - b);
  if (gap < 0.011) return "same";
  const whole = Number.isInteger(a) !== Number.isInteger(b);
  return whole && gap < ROUNDING_GAP && gap <= Math.max(a, b) * 0.02 ? "rounded" : "different";
}

/* ------------------------------- Evidence -------------------------------- */

const REF_RE =
  /\b(?:(?:upi|imps|neft|rtgs|bank)\s+)?(?:transaction|txn|order|payment|reference|ref|rrn|utr)\b[.\s]*(?:reference|ref|id|no|number|num)?\b[.\s]*(?:id|no|number)?[.\s]*(?:is|[:#-])?\s*[:#]?\s*([A-Z0-9][A-Z0-9-]{7,29})\b/gi;

/** Reference numbers that identify one payment, normalised. */
export function extractRefs(text: string): string[] {
  const refs = new Set<string>();
  for (const m of text.matchAll(REF_RE)) {
    const ref = m[1].toUpperCase().replace(/-/g, "");
    // Real references are mostly digits; this drops words and dates.
    if ((ref.match(/\d/g)?.length ?? 0) >= 8 && !/^(19|20)\d{6}$/.test(ref)) refs.add(ref);
  }
  return [...refs].slice(0, 5);
}

/** "alerts@mail.kotak.bank.in" → "kotak.bank.in", "x@steampowered.com" → "steampowered.com". */
export function senderOrg(from: string): string {
  const address = from.match(/<([^>]+)>/)?.[1] ?? from;
  const parts = (address.split("@")[1] ?? address).trim().toLowerCase().split(".");
  const secondLevel = parts.length > 2 && /^(co|com|bank|net|org|ac|gov|fin)$/.test(parts[parts.length - 2]);
  return parts.slice(secondLevel ? -3 : -2).join(".");
}

/** The subject without the parts that change: numbers and amounts. */
function template(subject: string): string {
  return subject.toLowerCase().replace(/[\d.,]*\d/g, "#").replace(/[^\p{L}#]+/gu, " ").trim();
}

/**
 * Calendar day of a transaction date. Values at exactly 00:00 or 12:00 UTC
 * come from a plain date ("2026-12-15"), so they must not shift by time zone.
 */
export function calendarDay(date: Date, timeZone: string): string {
  const dateOnly = date.getTime() % 43_200_000 === 0;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: dateOnly ? "UTC" : timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function daysApart(a: string, b: string): number {
  return Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
}

/** Names that say who moved the money, not who was paid. */
const NOT_A_SHOP = /^(razorpay|paytm|phone ?pe|google ?pay|gpay|cashfree|billdesk|payu|ccavenue|cred|upi|unknown|merchant|bank)\b|\bbank\b/i;

function compareShops(a?: string, b?: string): "same" | "different" | "unclear" {
  if (!a || !b || NOT_A_SHOP.test(a) || NOT_A_SHOP.test(b)) return "unclear";
  const clean = (s: string) =>
    s
      .toLowerCase()
      .replace(/\.(com|in|co|net|org)\b/g, " ")
      .replace(/\b(pvt|private|ltd|limited|llp|llc|inc|india|the)\b/g, " ")
      .replace(/[^\p{L}\p{N}]+/gu, "");
  const [x, y] = [clean(a), clean(b)];
  if (x.length < 3 || y.length < 3) return x === y && x ? "same" : "unclear";
  return x.includes(y) || y.includes(x) ? "same" : "different";
}

/** Payment apps repeat what the bank already said, so they count as receipts. */
const PAYMENT_APP = /phonepe|paytm|cred\.|google|amazon|mobikwik|freecharge/i;

function isBankAlert(e: EmailEvidence): boolean {
  return ["card_alert", "upi_alert", "bank_alert"].includes(e.kind ?? "") && !PAYMENT_APP.test(senderOrg(e.from));
}

const isUpiRef = (ref: string) => /^\d{12}$/.test(ref);

/* -------------------------------- Verdict -------------------------------- */

export function compareForDuplicate(
  incoming: PaymentEvidence & { email: EmailEvidence },
  /** `emails`: every email already tied to it. Empty when typed in by hand. */
  existing: PaymentEvidence & { emails: EmailEvidence[] }
): DuplicateVerdict {
  const days = daysApart(incoming.day, existing.day);
  if (days > 1) return "distinct";

  // 1. Reference numbers settle it, when both sides have one.
  const known = existing.emails.flatMap((e) => e.refs);
  if (incoming.email.refs.some((r) => known.includes(r))) return days === 0 ? "duplicate" : "unsure";
  if (incoming.email.refs.some(isUpiRef) && known.some(isUpiRef)) return "distinct";

  // 2. The same kind of email from the same sender is another transaction.
  const org = senderOrg(incoming.email.from);
  const sameSender = existing.emails.filter((e) => senderOrg(e.from) === org);
  if (sameSender.some((e) => template(e.subject) === template(incoming.email.subject))) return "distinct";

  // 3. Alerts from two different banks are two payments.
  if (isBankAlert(incoming.email) && existing.emails.some((e) => isBankAlert(e) && senderOrg(e.from) !== org)) {
    return "distinct";
  }

  const shops = compareShops(incoming.merchant, existing.merchant);

  // 4. Typed in by hand: could be this one, or another visit. Ask.
  if (existing.emails.length === 0) return days === 0 && shops !== "different" ? "unsure" : "distinct";

  // 5. A day apart: only a late receipt from another source is worth asking about.
  if (days === 1) return shops === "same" && sameSender.length === 0 ? "unsure" : "distinct";

  // 6. Same day, different source.
  const methodsDiffer =
    incoming.paymentMethod && existing.paymentMethod && incoming.paymentMethod !== existing.paymentMethod;
  if (shops === "same") return methodsDiffer ? "unsure" : "duplicate";
  if (shops === "unclear") return "unsure";
  // Banks often show a legal name ("Eternal Ltd" for Zomato), so a bank alert
  // and a receipt with different names may still be one payment.
  const oneIsBank = isBankAlert(incoming.email) !== existing.emails.some(isBankAlert);
  return oneIsBank ? "unsure" : "distinct";
}
