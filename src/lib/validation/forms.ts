import { UPI_ID_RE } from "@/lib/splits/reminder";

/**
 * One set of rules for every form. Checked in the browser before anything is
 * sent, so mistakes show up at once. Server Actions still validate on their
 * own (using the same LIMITS): these rules are for people, not security.
 *
 * Each function returns messages by field name; an empty object means valid.
 */
export type FieldErrors = Record<string, string>;
export type FormValues = Record<string, string | undefined>;

export const LIMITS = {
  amount: 1_000_000_000,
  category: 60,
  merchant: 120,
  description: 280,
  notes: 1000,
  tags: 10,
  budgetName: 80,
  personName: 60,
  people: 20,
  link: 500,
  quickAdd: 500,
} as const;

/** What `useFormErrors` reports when a number or date box holds something unusable. */
export const BAD_INPUT = "\u0000bad";

const text = (v?: string) => (v ?? "").trim();

export function amountError(value: string | undefined, what = "amount"): string | null {
  if (value === BAD_INPUT) return "Use numbers only, like 450 or 99.50.";
  const v = text(value);
  if (!v) return `Enter the ${what}.`;
  const n = Number(v);
  if (!Number.isFinite(n)) return "Use numbers only, like 450 or 99.50.";
  if (n <= 0) return `The ${what} must be more than 0.`;
  if (n > LIMITS.amount) return `That ${what} is too large.`;
  if (Math.abs(n * 100 - Math.round(n * 100)) > 1e-6 * Math.max(1, n)) return "Use at most 2 decimal places.";
  return null;
}

export function dateError(value: string | undefined, opts: { required?: boolean } = {}): string | null {
  if (value === BAD_INPUT) return "Enter a complete date.";
  const v = text(value);
  if (!v) return opts.required ? "Pick a date." : null;
  if (!/^\d{4,6}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) return "Enter a complete date.";
  const year = Number(v.split("-")[0]);
  if (year < 2000 || year > new Date().getFullYear() + 10) return "Check the year.";
  return null;
}

function tooLong(value: string | undefined, max: number): string | null {
  const extra = text(value).length - max;
  return extra > 0 ? `Too long by ${extra} character${extra === 1 ? "" : "s"} (the limit is ${max}).` : null;
}

function collect(entries: Record<string, string | null>): FieldErrors {
  return Object.fromEntries(Object.entries(entries).filter((e): e is [string, string] => Boolean(e[1])));
}

export function validateTransaction(v: FormValues): FieldErrors {
  const tags = text(v.tags).split(",").filter((t) => t.trim());
  return collect({
    amount: amountError(v.amount),
    category: text(v.category) ? tooLong(v.category, LIMITS.category) : "Pick or type a category.",
    merchant: tooLong(v.merchant, LIMITS.merchant),
    date: dateError(v.date),
    description: tooLong(v.description, LIMITS.description),
    tags: tags.length > LIMITS.tags ? `Use up to ${LIMITS.tags} tags. You have ${tags.length}.` : null,
    notes: tooLong(v.notes, LIMITS.notes),
  });
}

export function validateBudget(v: FormValues): FieldErrors {
  const custom = v.period === "custom";
  const start = dateError(v.startDate, { required: true });
  const end = custom ? dateError(v.endDate, { required: true }) : null;
  const percent = v.alertPercent === BAD_INPUT ? NaN : Number(text(v.alertPercent) || NaN);
  return collect({
    name: text(v.name) ? tooLong(v.name, LIMITS.budgetName) : "Give this budget a name.",
    category: text(v.category) ? tooLong(v.category, LIMITS.category) : "Pick or type a category.",
    limit: amountError(v.limit, "limit"),
    startDate: start,
    endDate: end ?? (custom && !start && v.endDate! <= v.startDate! ? "The end date must be after the start date." : null),
    alertPercent: percent >= 1 && percent <= 100 ? null : "Enter a percentage from 1 to 100.",
  });
}

export function validateDateRange(v: FormValues): FieldErrors {
  const from = dateError(v.from);
  const to = dateError(v.to);
  return collect({
    from,
    to: to ?? (!from && text(v.from) && text(v.to) && v.to! < v.from! ? "This is before the From date." : null),
  });
}

export function validateSettings(v: FormValues): FieldErrors {
  const upi = text(v.upiId);
  return collect({
    upiId: !upi || UPI_ID_RE.test(upi) ? null : "This should look like name@bank, for example asha@okaxis.",
  });
}

/** People may leave out "https://", so add it instead of complaining. */
export function normalizeLink(value: string): string {
  const v = value.trim();
  return v && !/^[a-z][a-z0-9+.-]*:/i.test(v) ? `https://${v}` : v;
}

export function linkError(value: string): string | null {
  const link = normalizeLink(value);
  if (!link) return "Paste the link first.";
  if (link.length > LIMITS.link) return "That link is too long.";
  try {
    const url = new URL(link);
    if (/^https?:$/.test(url.protocol) && /^[^\s.]+(\.[^\s.]+)+$/.test(url.hostname) && !/\s/.test(link)) return null;
  } catch {
    /* fall through */
  }
  return "Enter a web address, like netflix.com/account.";
}

export interface SplitRowErrors {
  name?: string;
  share?: string;
}

/** Rows left completely empty are ignored, unless there is nothing else. */
export function validateSplitRows(rows: { name: string; share: string }[]): SplitRowErrors[] {
  const key = (name: string) => name.trim().toLowerCase().replace(/\s+/g, " ");
  const isBlank = (r: { name: string; share: string }) => !r.name.trim() && !r.share.trim();
  const allBlank = rows.every(isBlank);
  return rows.map((r, i) => {
    if (isBlank(r) && !(allBlank && i === 0)) return {};
    const errors: SplitRowErrors = {};
    if (!r.name.trim()) errors.name = "Who is this?";
    else if (r.name.trim().length > LIMITS.personName) errors.name = "That name is too long.";
    else if (rows.findIndex((o) => key(o.name) === key(r.name)) < i) errors.name = "Already in the list.";
    const share = amountError(r.share);
    if (share) errors.share = r.share.trim() ? share : "How much?";
    return errors;
  });
}

/** Things we can tell without asking the AI. */
export function quickAddError(value: string): string | null {
  const v = value.trim();
  if (!v) return "Type what you spent first.";
  if (v.length > LIMITS.quickAdd) return "That's a bit long. Try one or two short sentences.";
  if (!/\p{L}/u.test(v)) return "Add what it was for too, like “450 dinner”.";
  return null;
}
