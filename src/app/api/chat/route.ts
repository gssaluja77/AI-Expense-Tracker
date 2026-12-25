import { NextResponse } from "next/server";
import { streamText, convertToCoreMessages, type Message } from "ai";
import { AI_NOT_CONFIGURED_MESSAGE, getModel, isAiConfigured, isQuotaError } from "@/lib/ai/model";
import { getCurrentUser } from "@/lib/auth/session";
import { createChatTools } from "@/lib/ai/tools";
import {
  CHAT_RATE_LIMIT_BUCKETS,
  checkRateLimit,
  rateLimitHeaders,
  rateLimitMessage,
} from "@/lib/cache/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";


/**
 * `POST /api/chat` — streams a Gemini 2.0 Flash response grounded in the
 * authenticated user's transaction history via tool calling (RAG-by-tools).
 *
 * The model never sees raw DB documents unless it actively decides a tool
 * is needed — which keeps the prompt small and lets users ask open-ended
 * questions ("any trends in my food spend?") or pointed ones ("show me
 * last week's Swiggy orders") with the same endpoint.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!isAiConfigured()) {
    return NextResponse.json(
      { error: AI_NOT_CONFIGURED_MESSAGE },
      { status: 503 }
    );
  }

  // Throttle BEFORE reading the body so spammers pay the minimum cost.
  const gate = await checkRateLimit(user.appUserId, CHAT_RATE_LIMIT_BUCKETS);
  if (!gate.ok) {
    return NextResponse.json(
      { error: rateLimitMessage(gate) },
      { status: 429, headers: rateLimitHeaders(gate) }
    );
  }

  const { messages } = (await req.json()) as { messages: Message[] };

  const tools = createChatTools({
    appUserId: user.appUserId,
    baseCurrency: user.baseCurrency,
    timeZone: user.timeZone,
  });

  const today = new Date().toISOString().slice(0, 10);
  const system = [
    `You are a helpful assistant embedded in the TrackFlow expense tracker.`,
    `You help ${user.name ?? user.email} understand and manage their own finances.`,
    `Today is ${today}. The user's base currency is ${user.baseCurrency}; all monetary values you receive from tools are already in that currency.`,
    ``,
    `TOOLS`,
    `- Read tools: "queryTransactions", "summarizeSpending", "getBudgetStatus", "getSpendingTotals", "listSubscriptions", "getSplitBalances", "convertCurrency".`,
    `- Write tool:  "proposeTransaction" — drafts a NEW transaction that the user must confirm in the UI.`,
    ``,
    `GUIDELINES`,
    `- Always ground numeric claims in data returned by tools. If a question needs data, call a tool; never guess amounts.`,
    `- All transaction and budget tools return monetary values in the user's base currency (${user.baseCurrency}). When the user asks for another currency (INR, USD or EUR), call "convertCurrency" with the base-currency amount you already have — do not invent exchange rates.`,
    `- Prefer "summarizeSpending" / "getSpendingTotals" for aggregates; use "queryTransactions" only when the user wants specific rows.`,
    `- To leave something out ("without rent", "excluding Steam"), pass excludeMerchants / excludeCategories / excludePaymentMethods to the tool. NEVER subtract or add up amounts yourself: call the tool again with other filters, and quote its totals.`,
    `- Self transfers and money inside store wallets (e.g. Steam Community Market sales, which never become cash) are not income or spending; tools already leave them out. To answer questions about them, use "summarizeSpending" or "queryTransactions" with onlyNotCounted: true AND the source in merchants (e.g. merchants: ["Steam"]), and say that this money is not counted in the totals.`,
    `- Say which filters and dates an answer is based on when the user asked to include or exclude something.`,
    `- Infer date ranges from phrases like "last month", "this week", "in 2025" and pass explicit ISO dates to tools.`,
    `- When the user asks to add / log / record / save a new expense, income, or transfer — ALWAYS call "proposeTransaction" with your best extraction, and then STOP. Do not announce success; the user must review the draft card the UI will render, and the tool result will tell you whether they confirmed or cancelled.`,
    `- After a confirmed save, reply with a brief one-line confirmation. After a cancelled save, acknowledge and offer to tweak it.`,
    `- Present money with the correct symbol for the currency you are showing (base ${user.baseCurrency}, or INR/USD/EUR after convertCurrency) and sensible thousands separators.`,
    `- Be concise. Use short paragraphs and Markdown bullets / tables when helpful. Bold key numbers.`,
    `- If the user has no matching data, say so plainly and suggest what they could log to get answers next time.`,
    `- Never invent transactions, budgets, or categories in read-only answers. Never claim to have emailed / exported anything — you only have the listed tools.`,
  ].join("\n");

  const result = streamText({
    model: getModel(),
    system,
    messages: convertToCoreMessages(messages),
    tools,
    maxSteps: 5,
    temperature: 0.2,
  });

  const response = result.toDataStreamResponse({
    getErrorMessage: (error) => {
      // eslint-disable-next-line no-console
      console.error("[api/chat] stream error", error);
      const message = error instanceof Error ? error.message : String(error);
      if (isQuotaError(error)) {
        return (
          "All free AI models are busy or out of quota right now. Try again in a " +
          "minute — or add another free key (GOOGLE_GENERATIVE_AI_API_KEY / " +
          "OPENROUTER_API_KEY) for more fallbacks."
        );
      }
      return message || "Something went wrong while generating a response.";
    },
  });

  for (const [k, v] of Object.entries(rateLimitHeaders(gate))) {
    response.headers.set(k, v);
  }
  return response;
}
