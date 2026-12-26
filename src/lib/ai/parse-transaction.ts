import "server-only";
import { generateObject, jsonSchema, zodSchema } from "ai";
import { getModel } from "@/lib/ai/model";
import { DraftTransactionSchema, type ParsedDraft } from "@/types/draft-transaction";
import { SUPPORTED_CURRENCY_CODES } from "@/lib/constants/currencies";
import { PAYMENT_METHODS } from "@/lib/constants/payment-methods";
import { z } from "zod";

const { shape } = DraftTransactionSchema;

/**
 * What the AI fills in. Every field is required but may be null: models skip
 * optional fields, including amounts that are plainly there. `intent` lets it
 * say "this isn't a transaction" instead of making one up.
 */
const ReadingSchema = z.object({
  intent: z
    .enum(["transaction", "question", "unclear"])
    .describe(
      "'transaction': money spent, received or moved, even if the amount is missing. " +
        "'question': asks about something. 'unclear': anything else, such as gibberish or small talk."
    ),
  type: z.enum(["expense", "income", "transfer"]).nullable(),
  amount: z.number().nullable().describe("Total amount as a number. null ONLY if no amount is stated."),
  currency: z.string().nullable().describe("ISO-4217 code, e.g. 'INR'."),
  category: z.string().nullable().describe("Best-guess category, e.g. 'Food', 'Transport', 'Salary'."),
  merchant: z.string().nullable().describe("Shop, company or person, if named."),
  description: z.string().nullable().describe("Short human-readable description."),
  notes: z.string().nullable(),
  date: z.string().nullable().describe("YYYY-MM-DD."),
  paymentMethod: z.enum(PAYMENT_METHODS).nullable().describe("Only if stated or visible."),
  items: shape.items.unwrap().nullable().describe("Line items from a receipt, if any."),
  confidence: z.number().nullable().describe("0 to 1."),
  remaining: z
    .string()
    .nullable()
    .describe("If there is more than one transaction, the text of all the OTHERS in the user's own words. Otherwise null."),
});

type Reading = z.infer<typeof ReadingSchema>;
const BLANK = Object.fromEntries(Object.keys(ReadingSchema.shape).map((k) => [k, null]));

/** Ask for every field, but accept answers from models that drop the nulls. */
const readingRequest = jsonSchema<Reading>(zodSchema(ReadingSchema).jsonSchema, {
  validate: (value) => {
    const res = ReadingSchema.safeParse({ ...BLANK, ...(value as object) });
    return res.success ? { success: true, value: res.data } : { success: false, error: res.error };
  },
});

export interface ParseResult {
  draft: ParsedDraft;
  /** Other transactions in the same note, still to be added. */
  remaining?: string;
}

/** The input was read fine, but it isn't a transaction. */
export class NotATransactionError extends Error {
  constructor(public readonly intent: "question" | "unclear") {
    super(`Not a transaction (${intent})`);
    this.name = "NotATransactionError";
  }
}

function toResult(r: Reading, baseCurrency: string, today: string): ParseResult {
  if (r.intent !== "transaction") throw new NotATransactionError(r.intent);
  const currency = r.currency?.trim().toUpperCase();
  return {
    draft: {
      type: r.type ?? "expense",
      amount: r.amount && r.amount > 0 ? r.amount : undefined,
      currency: currency && /^[A-Z]{3}$/.test(currency) ? currency : baseCurrency,
      category: r.category?.trim() || "Uncategorized",
      merchant: r.merchant?.trim() || undefined,
      description: r.description?.trim() || undefined,
      notes: r.notes?.trim() || undefined,
      date: r.date && !Number.isNaN(Date.parse(r.date)) ? r.date : today,
      paymentMethod: r.paymentMethod ?? undefined,
      items: r.items?.length ? r.items : undefined,
      confidence: r.confidence == null ? undefined : Math.min(1, Math.max(0, r.confidence)),
    },
    remaining: r.remaining?.trim() || undefined,
  };
}

/**
 * Gemini-backed parsers that turn free-form user input (natural-language
 * text or a receipt photo) into a structured {@link DraftTransaction}.
 *
 * Used by both the /api/transactions/parse route and any Server Actions
 * that want to propose a draft without involving the chat model.
 */


function systemPrompt(baseCurrency: string, today: string) {
  const allowed = SUPPORTED_CURRENCY_CODES.join(" or ");
  return [
    `You extract structured transaction data for the TrackFlow expense tracker.`,
    `Today is ${today}. The user's base currency is ${baseCurrency}; when a receipt does not state a currency, assume ${baseCurrency}.`,
    ``,
    `Rules:`,
    `- First decide "intent". For "transaction", fill in every field you can. Otherwise set the rest to null.`,
    `- If no amount is stated, set amount to null. NEVER invent an amount.`,
    `- If there are several separate transactions, extract ONLY the first one and copy the others into "remaining". Never add their amounts together.`,
    `- Populate type, currency, category, and date. Choose "expense" unless the input clearly describes income or an account transfer.`,
    `- Use the receipt's GRAND TOTAL (after taxes / tips) as "amount", not a per-item price.`,
    `- The "currency" field MUST be exactly one of: ${allowed}. If the source shows any other currency, pick the closest of these and note the original in "notes".`,
    `- Pick a concise, conventional category (Food, Groceries, Transport, Rent, Utilities, Shopping, Electronics, Entertainment, Health, Travel, Subscriptions, Salary, Investments, Transfers, Uncategorized).`,
    `- Convert dates to ISO-8601 (YYYY-MM-DD). Use today if the input omits a date.`,
    `- If a payment method is visible (UPI, card last 4, cash…), fill paymentMethod. Use "self_transfer" (with type "transfer") only when the user moved money between their own accounts.`,
    `- Put individual line items in "items" (name + total). Put reference numbers, transaction IDs, or anything unusual in "notes".`,
    `- Report a 0-1 "confidence" score. Use < 0.6 when the input is ambiguous so the user knows to double-check.`,
  ].join("\n");
}

export async function parseTransactionFromText(
  text: string,
  baseCurrency: string
): Promise<ParseResult> {
  const today = new Date().toISOString().slice(0, 10);

  const { object } = await generateObject({
    model: getModel(),
    schema: readingRequest,
    system: systemPrompt(baseCurrency, today),
    prompt: `Read this note from the user:\n\n"""${text}"""`,
    temperature: 0.1,
  });

  return toResult(object, baseCurrency, today);
}

export async function parseTransactionFromImage(params: {
  bytes: Uint8Array;
  mimeType: string;
  baseCurrency: string;
  hint?: string;
}): Promise<ParseResult> {
  const today = new Date().toISOString().slice(0, 10);

  const { object } = await generateObject({
    model: getModel(),
    schema: readingRequest,
    system: systemPrompt(params.baseCurrency, today),
    temperature: 0.1,
    messages: [
      {
        role: "user",
        content: [
          {
            type: "text",
            text:
              "This should be a photo of ONE receipt, invoice, or payment " +
              "confirmation. If it is something else, set intent to 'unclear'. Read every visible field and extract a single " +
              "transaction." +
              (params.hint ? `\n\nAdditional context from the user: ${params.hint}` : ""),
          },
          {
            type: "image",
            image: params.bytes,
            mimeType: params.mimeType,
          },
        ],
      },
    ],
  });

  return toResult(object, params.baseCurrency, today);
}
