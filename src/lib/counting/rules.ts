import type { PaymentMethod, TransactionType } from "@/types/transaction";
import { senderOrg } from "@/lib/gmail/duplicate-rules";

/**
 * Does this money count as real income / spending?
 *
 * Some money never becomes cash: Steam Wallet credit, gift-card balances,
 * reward points. Selling an item for ₹100 of store credit isn't income, and
 * spending that credit isn't an expense. What counts is the real money you
 * put IN (a top-up).
 *
 * Decided in this order:
 *   1. the user's own rules ("don't count money from X", or "do count it");
 *   2. sources we know (KNOWN_WALLETS);
 *   3. the AI's hint, which only ever makes us ASK (see `ask`).
 *
 * Uncounted entries are stored with type "transfer" plus `uncounted.was`, so
 * every total leaves them out without having to know about this file.
 */

export type CountedType = Exclude<TransactionType, "transfer">;

export interface CountingRuleLike {
  type: CountedType;
  /** Normalised merchant, see `sourceKey`. */
  key?: string | null;
  /** Set only when the sender is the merchant itself, never a bank. */
  senderOrg?: string | null;
  count: boolean;
}

export interface CountingInput {
  type: TransactionType;
  merchant?: string | null;
  paymentMethod?: PaymentMethod | null;
  from?: string | null;
  subject?: string | null;
  /** AI: this money stays in a balance that can't be withdrawn. */
  insideWallet?: boolean | null;
}

export interface CountingPlan {
  /** What the entry really is, before "not counted" turns it into a transfer. */
  type: TransactionType;
  counted: boolean;
  /** Unfamiliar source: let the user decide once, then remember. */
  ask: boolean;
}

const KNOWN_WALLETS: Array<{ org: string; earned: RegExp; spent: RegExp; topUp: RegExp }> = [
  {
    org: "steampowered.com",
    earned: /\b(you have )?sold an item\b/i,
    spent: /\bcommunity market purchase\b/i,
    topUp: /\badded funds\b/i,
  },
];

export function knownWalletEvent(from?: string | null, subject?: string | null): "earned" | "spent" | "topUp" | null {
  if (!from || !subject) return null;
  const wallet = KNOWN_WALLETS.find((w) => w.org === senderOrg(from));
  if (!wallet) return null;
  if (wallet.earned.test(subject)) return "earned";
  if (wallet.spent.test(subject)) return "spent";
  return wallet.topUp.test(subject) ? "topUp" : null;
}

/** "Steam Community Market" → "steam community market". */
export function sourceKey(name?: string | null): string {
  return (name ?? "")
    .toLowerCase()
    .replace(/\.(com|in|net|io|co|org)\b/g, " ")
    .replace(/\b(pvt|private|ltd|limited|inc|llc|llp|the)\b/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** What a rule made from this entry should match on. Null if nothing usable. */
export function ruleTarget(source: { merchant?: string | null; from?: string | null }): {
  key: string | null;
  senderOrg: string | null;
} | null {
  const key = sourceKey(source.merchant) || null;
  const org = source.from ? senderOrg(source.from) : "";
  // steampowered.com belongs to "Steam"; kotak.bank.in doesn't belong to "Midtown Foods".
  const first = key?.split(" ")[0] ?? "";
  const ownMail = Boolean(org) && first.length >= 3 && org.includes(first);
  return key ? { key, senderOrg: ownMail ? org : null } : null;
}

export function ruleMatches(
  rule: CountingRuleLike,
  source: { type: TransactionType; merchant?: string | null; from?: string | null }
): boolean {
  if (rule.type !== source.type) return false;
  if (rule.senderOrg && source.from && senderOrg(source.from) === rule.senderOrg) return true;
  const key = sourceKey(source.merchant);
  return Boolean(rule.key && key && (key === rule.key || key.startsWith(`${rule.key} `)));
}

export function planCounting(input: CountingInput, rules: CountingRuleLike[]): CountingPlan {
  if (input.paymentMethod === "self_transfer") return { type: "transfer", counted: false, ask: false };

  const event = knownWalletEvent(input.from, input.subject);
  const type: TransactionType = event === "earned" ? "income" : event ? "expense" : input.type;
  if (type === "transfer") return { type, counted: false, ask: false };

  const rule = rules.find((r) => ruleMatches(r, { type, merchant: input.merchant, from: input.from }));
  if (rule) return { type, counted: rule.count, ask: false };
  if (event) return { type, counted: event === "topUp", ask: false };
  if (input.insideWallet) return { type, counted: false, ask: true };
  return { type, counted: true, ask: false };
}

/** The stored form of a plan. */
export function countingFields(plan: CountingPlan): {
  type: TransactionType;
  uncounted?: { was: CountedType };
} {
  if (plan.counted || plan.type === "transfer") return { type: plan.type };
  return { type: "transfer", uncounted: { was: plan.type } };
}
