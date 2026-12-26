import { NextResponse, type NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { getCurrentUser } from "@/lib/auth/session";
import { signPayload } from "@/lib/crypto/secrets";
import { isGmailFull } from "@/lib/gmail/capacity";
import { appOrigin, buildGmailAuthUrl, gmailRedirectUri, isGmailConfigured } from "@/lib/gmail/oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GMAIL_STATE_COOKIE = "tf_gmail_oauth";
const ALLOWED_BACKFILL = [7, 30, 90, 180];

/** UTC instant of 00:00 on the 1st of the current month in `timeZone`. */
function startOfMonthIn(timeZone: string): Date {
  const now = new Date();
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric", timeZoneName: "longOffset" })
      .formatToParts(now)
      .map((p) => [p.type, p.value])
  );
  const offset = /GMT([+-])(\d{2}):(\d{2})/.exec(parts.timeZoneName ?? "");
  const offsetMin = offset ? (offset[1] === "-" ? -1 : 1) * (Number(offset[2]) * 60 + Number(offset[3])) : 0;
  return new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, 1) - offsetMin * 60_000);
}

/**
 * `GET /api/integrations/gmail/connect?since=month | ?days=30`
 *
 * Starts the Gmail read-only consent flow. The `state` param is signed and
 * bound to this browser via a short-lived cookie (CSRF protection), and
 * carries where the first sync should start: the 1st of the current month
 * (default) or N days back.
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  const origin = appOrigin(req.nextUrl.origin);
  if (!user) {
    return NextResponse.redirect(new URL("/login?callbackUrl=/dashboard/settings", origin));
  }
  if (!isGmailConfigured()) {
    return NextResponse.redirect(new URL("/dashboard/settings?gmail=not_configured", origin));
  }

  if (await isGmailFull(user.appUserId)) {
    return NextResponse.redirect(new URL("/dashboard/settings?gmail=full", origin));
  }

  const requested = Number(req.nextUrl.searchParams.get("days"));
  const since = ALLOWED_BACKFILL.includes(requested)
    ? new Date(Date.now() - requested * 86_400_000)
    : startOfMonthIn(user.timeZone || "Asia/Kolkata");
  const nonce = randomBytes(16).toString("base64url");
  const state = signPayload({ u: user.appUserId, s: since.getTime(), n: nonce }, 600);

  const res = NextResponse.redirect(
    buildGmailAuthUrl({ redirectUri: gmailRedirectUri(origin), state, loginHint: user.email })
  );
  res.cookies.set(GMAIL_STATE_COOKIE, nonce, {
    httpOnly: true,
    secure: origin.startsWith("https://"),
    sameSite: "lax",
    path: "/api/integrations/gmail",
    maxAge: 600,
  });
  return res;
}
