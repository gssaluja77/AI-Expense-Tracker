import "server-only";
import { tool } from "ai";
import { z } from "zod";
import { Types } from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import {
  SUPPORTED_CURRENCY_CODES,
  normalizeCurrency,
  type SupportedCurrencyCode,
} from "@/lib/constants/currencies";
import { convertAmount } from "@/lib/fx/rates";
import { Transaction } from "@/models/Transaction";
import { Budget } from "@/models/Budget";
import { DraftTransactionSchema } from "@/types/draft-transaction";
import { getSubscriptions } from "@/lib/subscriptions/queries";
import { filterConditions, filterShape } from "@/lib/ai/tool-filters";
import { getSplitsSummary } from "@/lib/splits/queries";

/**
 * AI SDK tools that let the chat model query the authenticated user's
 * financial data. Each tool is bound to a single `userId` + `baseCurrency`
 * via the factory below so that the model can NEVER fabricate or target
 * another user's data — filters are always applied server-side.
 *
 * All monetary values returned to the model are in the user's base
 * currency (typically INR) to keep reasoning consistent regardless of
 * the original transaction currency.
 */

const MAX_ROWS = 50;

const dateRangeShape = {
  from: z
    .string()
    .describe("ISO-8601 start date, inclusive. Omit for no lower bound.")
    .optional(),
  to: z
    .string()
    .describe("ISO-8601 end date, inclusive. Omit for no upper bound.")
    .optional(),
};

function parseRange(from?: string, to?: string) {
  const range: { $gte?: Date; $lte?: Date } = {};
  if (from) {
    const d = new Date(from);
    if (!Number.isNaN(d.getTime())) range.$gte = d;
  }
  if (to) {
    const d = new Date(to);
    if (!Number.isNaN(d.getTime())) {
      // treat `to` as inclusive end-of-day if only a date was given
      if (/^\d{4}-\d{2}-\d{2}$/.test(to)) d.setHours(23, 59, 59, 999);
      range.$lte = d;
    }
  }
  return Object.keys(range).length ? range : undefined;
}

export interface ChatToolsContext {
  /** Mongo `_id` of the `app_users` document — used to scope every query. */
  appUserId: string;
  baseCurrency: string;
  timeZone: string;
}

/** Totals always cover both income and expenses. */
const { type: _type, onlyNotCounted: _onlyNotCounted, ...totalsFilterShape } = filterShape;

export function createChatTools({ appUserId, baseCurrency }: ChatToolsContext) {
  const userOid = new Types.ObjectId(appUserId);
  const baseFilter = { user: userOid, deleted: { $ne: true } } as const;

  return {
    /* -------------------------- queryTransactions -------------------------- */
    queryTransactions: tool({
      description:
        "Fetch individual transactions matching the given filters. Use for " +
        "questions about specific purchases, recent activity, or to inspect " +
        "a handful of rows. Do NOT use for totals, prefer `summarizeSpending` " +
        "to avoid streaming large result sets.",
      parameters: z.object({
        ...dateRangeShape,
        ...filterShape,
        minAmount: z
          .number()
          .describe("Minimum base-currency amount.")
          .optional(),
        maxAmount: z
          .number()
          .describe("Maximum base-currency amount.")
          .optional(),
        text: z
          .string()
          .describe(
            "Free-text query matched against description, merchant, notes, tags."
          )
          .optional(),
        limit: z
          .number()
          .int()
          .min(1)
          .max(MAX_ROWS)
          .describe(`Max rows to return (1-${MAX_ROWS}).`)
          .default(20),
      }),
      execute: async ({
        from,
        to,
        minAmount,
        maxAmount,
        text,
        limit,
        ...filters
      }) => {
        await connectToDatabase();

        const filter: Record<string, unknown> = { ...baseFilter };
        const date = parseRange(from, to);
        if (date) filter.date = date;
        const conditions = filterConditions(filters);
        if (conditions.length) filter.$and = conditions;
        if (minAmount != null || maxAmount != null) {
          const amt: { $gte?: number; $lte?: number } = {};
          if (minAmount != null) amt.$gte = minAmount;
          if (maxAmount != null) amt.$lte = maxAmount;
          filter.baseAmount = amt;
        }
        if (text) filter.$text = { $search: text };

        // Totals cover every match, so the answer is right even when only the
        // newest rows are listed.
        const totalsQuery = Transaction.aggregate<{ _id: string; total: number; count: number }>([
          { $match: filter },
          {
            $group: {
              _id: { $ifNull: ["$uncounted.was", "$type"] },
              total: { $sum: "$baseAmount" },
              count: { $sum: 1 },
            },
          },
        ]);
        const docsQuery = Transaction.find(filter)
          .sort({ date: -1 })
          .limit(limit)
          .select(
            "date amount currency baseAmount type uncounted category subcategory merchant description paymentMethod tags"
          )
          .lean();
        const [docs, totals] = await Promise.all([docsQuery, totalsQuery]);
        const matched = totals.reduce((n, t) => n + t.count, 0);

        return {
          baseCurrency,
          listed: docs.length,
          matched,
          truncated: matched > docs.length,
          totalsForAllMatches: totals.map((t) => ({
            type: t._id,
            total: Number(t.total.toFixed(2)),
            count: t.count,
          })),
          transactions: docs.map((d) => ({
            id: String(d._id),
            date: d.date.toISOString(),
            type: d.uncounted?.was ?? d.type,
            counted: d.type !== "transfer",
            category: d.category,
            subcategory: d.subcategory,
            merchant: d.merchant,
            description: d.description,
            amount: d.amount,
            currency: d.currency,
            baseAmount: d.baseAmount,
            paymentMethod: d.paymentMethod,
            tags: d.tags,
          })),
        };
      },
    }),

    /* -------------------------- summarizeSpending -------------------------- */
    summarizeSpending: tool({
      description:
        "Aggregate spend / income totals over a date range, grouped by " +
        "category, merchant, month, or payment method. Use this for " +
        "'how much did I spend on X', 'top merchants', 'monthly trend', etc.",
      parameters: z.object({
        ...dateRangeShape,
        groupBy: z
          .enum(["category", "merchant", "month", "paymentMethod", "type"])
          .describe("Dimension to group by.")
          .default("category"),
        ...filterShape,
        limit: z
          .number()
          .int()
          .min(1)
          .max(24)
          .describe("Max groups to return, ordered by total desc.")
          .default(10),
      }),
      execute: async ({ from, to, groupBy, limit, ...filters }) => {
        await connectToDatabase();

        const match: Record<string, unknown> = { ...baseFilter };
        const date = parseRange(from, to);
        if (date) match.date = date;
        // Never mix income or money moved between accounts into "spending".
        const conditions = filterConditions(filters, groupBy === "type" ? undefined : "expense");
        if (conditions.length) match.$and = conditions;

        const groupKey =
          groupBy === "month"
            ? { $dateToString: { format: "%Y-%m", date: "$date" } }
            : `$${groupBy}`;

        const [result] = await Transaction.aggregate<{
          rows: { _id: string | null; total: number; count: number; avg: number }[];
          all: { total: number; count: number }[];
        }>([
          { $match: match },
          {
            $facet: {
              rows: [
                {
                  $group: {
                    _id: groupKey,
                    total: { $sum: "$baseAmount" },
                    count: { $sum: 1 },
                    avg: { $avg: "$baseAmount" },
                  },
                },
                { $sort: { total: -1 } },
                { $limit: limit },
              ],
              // Over everything that matched, not just the groups listed.
              all: [{ $group: { _id: null, total: { $sum: "$baseAmount" }, count: { $sum: 1 } } }],
            },
          },
        ]);
        const rows = result?.rows ?? [];
        const grandTotal = result?.all[0]?.total ?? 0;

        return {
          baseCurrency,
          groupBy,
          type: filters.type ?? (groupBy === "type" ? "all" : "expense"),
          ...(filters.onlyNotCounted ? { note: "Money that is not counted in the user's totals." } : {}),
          range: { from: from ?? null, to: to ?? null },
          total: Number(grandTotal.toFixed(2)),
          transactions: result?.all[0]?.count ?? 0,
          groups: rows.map((r) => ({
            key: r._id ?? "Unknown",
            total: Number((r.total ?? 0).toFixed(2)),
            count: r.count ?? 0,
            average: Number((r.avg ?? 0).toFixed(2)),
          })),
        };
      },
    }),

    /* -------------------------- getBudgetStatus ---------------------------- */
    getBudgetStatus: tool({
      description:
        "List the user's active budget envelopes with their spent / limit " +
        "progress for the current period. Use when the user asks about " +
        "budgets, limits, or whether they are over-spending.",
      parameters: z.object({
        category: z
          .string()
          .describe("Only include budgets for this category.")
          .optional(),
      }),
      execute: async ({ category }) => {
        await connectToDatabase();

        const budgetFilter: Record<string, unknown> = {
          user: userOid,
          archived: { $ne: true },
        };
        if (category) budgetFilter.category = category;

        const budgets = await Budget.find(budgetFilter).lean();
        if (!budgets.length) {
          return { baseCurrency, budgets: [] };
        }

        const now = new Date();
        const results = await Promise.all(
          budgets.map(async (b) => {
            const periodStart = computePeriodStart(b.period, b.startDate, now);
            const spentAgg = await Transaction.aggregate([
              {
                $match: {
                  ...baseFilter,
                  type: "expense",
                  category: b.category,
                  date: { $gte: periodStart, $lte: now },
                },
              },
              { $group: { _id: null, total: { $sum: "$baseAmount" } } },
            ]);
            const spent = spentAgg[0]?.total ?? 0;
            const remaining = Math.max(b.limit - spent, 0);
            const percent = b.limit > 0 ? spent / b.limit : 0;
            return {
              id: String(b._id),
              name: b.name,
              category: b.category,
              period: b.period,
              periodStart: periodStart.toISOString(),
              limit: b.limit,
              spent: Number(spent.toFixed(2)),
              remaining: Number(remaining.toFixed(2)),
              percentUsed: Number((percent * 100).toFixed(1)),
              overBudget: spent > b.limit,
            };
          })
        );

        return { baseCurrency, budgets: results };
      },
    }),

    /* -------------------------- proposeTransaction ------------------------- */
    proposeTransaction: tool({
      description:
        "Draft a new transaction from what the user just described (text " +
        "NLP entry) and show it to them for review. USE THIS, and only " +
        "this, when the user asks to add / log / record / save a new " +
        "expense, income, or transfer. Extract the amount, merchant, " +
        "category, date, and any other details you can confidently infer. " +
        "NEVER claim the transaction was saved; the user must confirm the " +
        "draft in the UI and the tool result will tell you the outcome.",
      parameters: DraftTransactionSchema,
      // No `execute` — AI SDK forwards this call to the client, which
      // renders a review card and supplies the result via addToolResult().
    }),

    /* -------------------------- convertCurrency --------------------------- */
    convertCurrency: tool({
      description:
        "Convert a numeric amount from the user's base currency into INR, USD, or EUR " +
        "using the app's exchange-rate service. Use when the user asks for figures " +
        `in another currency (e.g. "show that in USD"). All other tools return ` +
        `amounts in ${baseCurrency} first. Call this after you have the base-currency ` +
        "number you want to translate.",
      parameters: z.object({
        amount: z
          .number()
          .describe(
            "Amount in the user's base currency (same units as query/summary tools)."
          ),
        toCurrency: z
          .enum(SUPPORTED_CURRENCY_CODES as [SupportedCurrencyCode, ...SupportedCurrencyCode[]])
          .describe("Target ISO currency code."),
      }),
      execute: async ({ amount, toCurrency }) => {
        const from = normalizeCurrency(baseCurrency) as SupportedCurrencyCode;
        const to = toCurrency as SupportedCurrencyCode;
        if (from === to) {
          return {
            fromCurrency: from,
            toCurrency: to,
            amount,
            convertedAmount: Math.round(amount * 100) / 100,
            rate: 1,
          };
        }
        const { amount: converted, rate } = await convertAmount(amount, from, to);
        return {
          fromCurrency: from,
          toCurrency: to,
          amount,
          convertedAmount: converted,
          rate,
          disclaimer:
            "FX is for display; canonical stored totals remain in " + from + ".",
        };
      },
    }),

    /* -------------------------- getSubscriptions -------------------------- */
    listSubscriptions: tool({
      description:
        "List the user's detected recurring charges (subscriptions, memberships, " +
        "auto-debits) with amount, billing frequency, monthly-equivalent cost, " +
        "next expected charge date, and status. Use for questions about " +
        "subscriptions, recurring bills, or upcoming charges.",
      parameters: z.object({
        includeInactive: z
          .boolean()
          .describe("Include paused / cancelled subscriptions.")
          .default(false),
      }),
      execute: async ({ includeInactive }) => {
        const summary = await getSubscriptions(appUserId);
        const items = summary.items.filter((i) => includeInactive || i.status === "active");
        return {
          baseCurrency,
          monthlyTotal: summary.monthlyTotal,
          yearlyTotal: summary.yearlyTotal,
          subscriptions: items.map((i) => ({
            merchant: i.merchant,
            amount: i.amount,
            frequency: i.frequency,
            monthlyCost: i.monthlyCost,
            nextExpected: i.nextExpected,
            lastChargedAt: i.lastChargedAt,
            status: i.status,
            possiblyCancelled: i.overdue,
          })),
        };
      },
    }),

    /* -------------------------- getSplitBalances --------------------------- */
    getSplitBalances: tool({
      description:
        "Who owes the user money from split / shared expenses (expenses the " +
        "user paid and split with friends). Returns per-person unsettled " +
        "balances and the total owed, in the base currency.",
      parameters: z.object({}),
      execute: async () => {
        const s = await getSplitsSummary(appUserId);
        return {
          baseCurrency,
          totalOwedToUser: s.totalOwed,
          people: s.people.map((p) => ({ name: p.name, owes: p.owed, sharedExpenses: p.count })),
        };
      },
    }),

    /* -------------------------- getSpendingTotals -------------------------- */
    getSpendingTotals: tool({
      description:
        "Return overall income, expense, and net savings totals for a date " +
        "range. Can leave out merchants, categories or payment methods. Great for " +
        "top-line questions like 'how did I do last month?'.",
      parameters: z.object({ ...dateRangeShape, ...totalsFilterShape }),
      execute: async ({ from, to, ...filters }) => {
        await connectToDatabase();
        const match: Record<string, unknown> = { ...baseFilter };
        const date = parseRange(from, to);
        if (date) match.date = date;
        const conditions = filterConditions(filters);
        if (conditions.length) match.$and = conditions;

        const rows = await Transaction.aggregate<{
          _id: { type: string; was?: string };
          total: number;
          count: number;
        }>([
          { $match: match },
          {
            $group: {
              _id: { type: "$type", was: "$uncounted.was" },
              total: { $sum: "$baseAmount" },
              count: { $sum: 1 },
            },
          },
        ]);
        const pick = (type: string, was?: string) => {
          const row = rows.find((r) => r._id.type === type && r._id.was === was);
          return { total: Number((row?.total ?? 0).toFixed(2)), count: row?.count ?? 0 };
        };
        const income = pick("income");
        const expense = pick("expense");

        return {
          baseCurrency,
          range: { from: from ?? null, to: to ?? null },
          income: income.total,
          expense: expense.total,
          net: Number((income.total - expense.total).toFixed(2)),
          transactions: income.count + expense.count,
          notCounted: {
            storeWalletIn: pick("transfer", "income"),
            storeWalletOut: pick("transfer", "expense"),
            transfers: pick("transfer"),
          },
        };
      },
    }),
  };
}

function computePeriodStart(
  period: "weekly" | "monthly" | "quarterly" | "yearly" | "custom",
  startDate: Date,
  now: Date
): Date {
  const d = new Date(now);
  switch (period) {
    case "weekly": {
      const day = d.getDay();
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - day);
      return d;
    }
    case "monthly":
      return new Date(d.getFullYear(), d.getMonth(), 1);
    case "quarterly": {
      const q = Math.floor(d.getMonth() / 3);
      return new Date(d.getFullYear(), q * 3, 1);
    }
    case "yearly":
      return new Date(d.getFullYear(), 0, 1);
    case "custom":
    default:
      return startDate;
  }
}
