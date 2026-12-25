import type { PaymentMethod, TransactionType } from "@/types/transaction";

/**
 * Single list of payment methods for validation and forms.
 *
 * "self_transfer" is money moved between the user's own accounts. It stays in
 * the history but is never spending or income, so it always has the type
 * "transfer", which every total, budget and chart leaves out.
 */
export const PAYMENT_METHODS = ["cash", "card", "upi", "bank", "wallet", "self_transfer", "other"] as const satisfies readonly PaymentMethod[];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: "Cash",
  card: "Card",
  upi: "UPI",
  bank: "Bank transfer",
  wallet: "Wallet",
  self_transfer: "Self transfer (own accounts)",
  other: "Other",
};

/** Shown under the field when it is picked. */
export const SELF_TRANSFER_HINT = "Kept in your history, but not counted as spending or income.";

/** Category given to a self transfer that doesn't have a real one yet. */
export const TRANSFER_CATEGORY = "Transfers";

export function needsTransferCategory(category: string): boolean {
  return /^(uncategorized)?$/i.test(category.trim());
}

/** Enforced on every write, whatever the form or the AI sent. */
export function applySelfTransfer<T extends { type: TransactionType; category: string; paymentMethod?: PaymentMethod }>(
  input: T
): T {
  if (input.paymentMethod !== "self_transfer") return input;
  return {
    ...input,
    type: "transfer",
    category: needsTransferCategory(input.category) ? TRANSFER_CATEGORY : input.category,
  };
}
