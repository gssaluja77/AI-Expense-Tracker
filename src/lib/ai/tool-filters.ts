import { z } from "zod";
import { PAYMENT_METHODS } from "@/lib/constants/payment-methods";

/**
 * Filters shared by the chat's read tools. Exclusions are applied by the
 * database, so the model never has to subtract (and get it wrong).
 */
export const filterShape = {
  type: z
    .enum(["expense", "income", "transfer"])
    .describe("Transaction type. 'expense' is spending.")
    .optional(),
  categories: z.array(z.string()).max(20).describe("Only these categories (exact names).").optional(),
  merchants: z.array(z.string()).max(20).describe("Only merchants containing any of these, case-insensitive.").optional(),
  paymentMethods: z.array(z.enum(PAYMENT_METHODS)).describe("Only these payment methods.").optional(),
  excludeCategories: z.array(z.string()).max(20).describe("Leave out these categories.").optional(),
  excludeMerchants: z
    .array(z.string())
    .max(20)
    .describe("Leave out merchants containing any of these, e.g. ['Steam'].")
    .optional(),
  excludePaymentMethods: z.array(z.enum(PAYMENT_METHODS)).describe("Leave out these payment methods.").optional(),
  onlyNotCounted: z
    .boolean()
    .describe(
      "True to look ONLY at money that is deliberately not counted, such as Steam Wallet sales or purchases. Leave out for normal questions."
    )
    .optional(),
};

export type ToolFilters = { [K in keyof typeof filterShape]?: z.infer<(typeof filterShape)[K]> };

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const contains = (names: string[]) => new RegExp(names.map((n) => escapeRegex(n.trim())).join("|"), "i");
const exactly = (names: string[]) => new RegExp(`^(${names.map((n) => escapeRegex(n.trim())).join("|")})$`, "i");
const given = (names?: string[]) => (names ?? []).filter((n) => n.trim());

/** Mongo conditions for the filters. Combine with the user filter via $and. */
export function filterConditions(f: ToolFilters, defaultType?: "expense"): Record<string, unknown>[] {
  const and: Record<string, unknown>[] = [];

  if (f.onlyNotCounted) {
    // Stored as transfers that remember what they were.
    and.push({ type: "transfer", uncounted: { $exists: true } });
    if (f.type && f.type !== "transfer") and.push({ "uncounted.was": f.type });
  } else {
    const type = f.type ?? defaultType;
    if (type) and.push({ type });
  }

  const only = (field: string, re: RegExp) => and.push({ [field]: { $regex: re } });
  const without = (field: string, re: RegExp) => and.push({ [field]: { $not: re } });
  if (given(f.categories).length) only("category", exactly(given(f.categories)));
  if (given(f.merchants).length) only("merchant", contains(given(f.merchants)));
  if (f.paymentMethods?.length) and.push({ paymentMethod: { $in: f.paymentMethods } });
  if (given(f.excludeCategories).length) without("category", exactly(given(f.excludeCategories)));
  if (given(f.excludeMerchants).length) {
    // Entries without a merchant are named by their description.
    const re = contains(given(f.excludeMerchants));
    without("merchant", re);
    and.push({ $or: [{ merchant: { $nin: [null, ""] } }, { description: { $not: re } }] });
  }
  if (f.excludePaymentMethods?.length) and.push({ paymentMethod: { $nin: f.excludePaymentMethods } });
  return and;
}
