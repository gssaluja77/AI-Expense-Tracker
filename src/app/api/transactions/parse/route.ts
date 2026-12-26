import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import {
  NotATransactionError,
  parseTransactionFromImage,
  parseTransactionFromText,
} from "@/lib/ai/parse-transaction";
import {
  PARSE_RATE_LIMIT_BUCKETS,
  checkRateLimit,
  rateLimitHeaders,
  rateLimitMessage,
} from "@/lib/cache/rate-limit";
import { isAiConfigured } from "@/lib/ai/model";
import { AI_SETUP_ERROR, describeAiError } from "@/lib/ai/errors";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

/**
 * `POST /api/transactions/parse`
 *
 * Converts either:
 *   • a natural-language note ("spent 450 on dinner at Olive yesterday"), or
 *   • a receipt / invoice photo (JPEG / PNG / WebP / PDF upload)
 *
 * into a draft transaction the client can render for the user to review
 * and confirm. The transaction is NOT persisted here — that's the job of
 * `createTransactionFromDraftAction`.
 *
 * Request bodies supported:
 *   • multipart/form-data with an `image` File (and optional `hint` text)
 *   • application/json with `{ text: "..." }`
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!isAiConfigured()) {
    return NextResponse.json(
      { ...AI_SETUP_ERROR, error: "This needs AI, which isn't set up yet. You can add it yourself with Add transaction." },
      { status: 503 }
    );
  }

  const gate = await checkRateLimit(user.appUserId, PARSE_RATE_LIMIT_BUCKETS);
  if (!gate.ok) {
    return NextResponse.json(
      { error: rateLimitMessage(gate) },
      { status: 429, headers: rateLimitHeaders(gate) }
    );
  }

  const contentType = req.headers.get("content-type") ?? "";
  const baseCurrency = user.baseCurrency || "INR";

  try {
    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("image");
      const hint = asString(form.get("hint"));

      if (!(file instanceof File)) {
        return NextResponse.json(
          { error: "No image attached." },
          { status: 400 }
        );
      }
      if (!file.type.startsWith("image/") && file.type !== "application/pdf") {
        return NextResponse.json(
          {
            error:
              "Unsupported file type. Upload a JPEG, PNG, WebP, HEIC, or PDF.",
          },
          { status: 415 }
        );
      }
      const MAX = 8 * 1024 * 1024; // 8 MB
      if (file.size > MAX) {
        return NextResponse.json(
          { error: "File is too large (max 8 MB)." },
          { status: 413 }
        );
      }

      const bytes = new Uint8Array(await file.arrayBuffer());
      const { draft } = await parseTransactionFromImage({
        bytes,
        mimeType: file.type,
        baseCurrency,
        hint: hint || undefined,
      });

      return NextResponse.json({ draft }, { headers: rateLimitHeaders(gate) });
    }

    if (contentType.includes("application/json")) {
      const body = (await req.json()) as { text?: string };
      const text = body.text?.trim();
      if (!text) {
        return NextResponse.json(
          { error: "Field `text` is required." },
          { status: 400 }
        );
      }
      const result = await parseTransactionFromText(text, baseCurrency);
      return NextResponse.json(result, { headers: rateLimitHeaders(gate) });
    }

    return NextResponse.json(
      { error: `Unsupported content-type: ${contentType}` },
      { status: 415 }
    );
  } catch (err) {
    if (err instanceof NotATransactionError) {
      const error = contentType.includes("multipart/form-data")
        ? "That doesn't look like a receipt. Try a clear photo of a bill or payment confirmation."
        : err.intent === "question"
          ? "That looks like a question. Chat can answer it for you."
          : "That doesn't look like a transaction. Try something like “Spent 450 on dinner yesterday”.";
      return NextResponse.json({ error, isQuestion: err.intent === "question" }, { status: 422 });
    }
    // eslint-disable-next-line no-console
    console.error("[api/transactions/parse] failed", err);
    const info = describeAiError(err);
    if (info.kind === "down") {
      return NextResponse.json(
        { ...info, error: "We couldn't read that this time. Try again, or add it yourself with Add transaction." },
        { status: 502 }
      );
    }
    return NextResponse.json(
      { ...info, error: `${info.error} You can still add it yourself with Add transaction.` },
      { status: 429 }
    );
  }
}

function asString(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}
