import { NextResponse, type NextRequest } from "next/server";
import { Types } from "mongoose";
import { getCurrentUser } from "@/lib/auth/session";
import { connectToDatabase } from "@/lib/db/mongodb";
import { EmailConnection } from "@/models/EmailConnection";
import { encryptSecret, verifyPayload } from "@/lib/crypto/secrets";
import { GMAIL_SCOPE, appOrigin, exchangeCodeForTokens, gmailRedirectUri, revokeToken } from "@/lib/gmail/oauth";
import { recordGmailGrant } from "@/lib/gmail/capacity";
import { getProfile } from "@/lib/gmail/client";
import { startBackgroundSync } from "@/lib/gmail/background";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const STATE_COOKIE = "tf_gmail_oauth";

/**
 * `GET /api/integrations/gmail/callback` — Google redirects here after
 * consent. Stores the (encrypted) refresh token and kicks off the first
 * sync in the background.
 */
export async function GET(req: NextRequest) {
  const origin = appOrigin(req.nextUrl.origin);
  const done = (status: string) => {
    const res = NextResponse.redirect(new URL(`/dashboard/settings?gmail=${status}`, origin));
    res.cookies.delete({ name: STATE_COOKIE, path: "/api/integrations/gmail" });
    return res;
  };

  const params = req.nextUrl.searchParams;
  if (params.get("error")) return done(params.get("error") === "access_denied" ? "denied" : "error");

  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/login?callbackUrl=/dashboard/settings", origin));

  const state = verifyPayload<{ u: string; s: number; n: string }>(params.get("state") ?? "");
  const cookieNonce = req.cookies.get(STATE_COOKIE)?.value;
  if (!state || state.u !== user.appUserId || !cookieNonce || cookieNonce !== state.n) {
    return done("invalid_state");
  }

  const code = params.get("code");
  if (!code) return done("error");

  try {
    const tokens = await exchangeCodeForTokens(code, gmailRedirectUri(origin));
    if (!tokens.scope?.split(" ").includes(GMAIL_SCOPE)) {
      // User unticked the Gmail permission on the consent screen.
      await revokeToken(tokens.access_token);
      return done("missing_scope");
    }

    await connectToDatabase();
    const userOid = new Types.ObjectId(user.appUserId);
    const existing = await EmailConnection.findOne({ user: userOid, provider: "gmail" }).select(
      "encryptedRefreshToken syncCursor"
    );
    const refreshToken = tokens.refresh_token
      ? encryptSecret(tokens.refresh_token)
      : existing?.encryptedRefreshToken;
    if (!refreshToken) return done("no_refresh_token");

    const profile = await getProfile(tokens.access_token);
    const since = new Date(Number.isFinite(state.s) ? state.s : Date.now() - 30 * 86_400_000);

    const conn = await EmailConnection.findOneAndUpdate(
      { user: userOid, provider: "gmail" },
      {
        $set: {
          email: profile.emailAddress,
          encryptedRefreshToken: refreshToken,
          encryptedAccessToken: encryptSecret(tokens.access_token),
          accessTokenExpiresAt: new Date(Date.now() + tokens.expires_in * 1000),
          scope: tokens.scope,
          status: "active",
          // Reconnecting resumes from where the last sync stopped.
          syncCursor: existing?.syncCursor ?? since,
          ...(existing ? {} : { backfillFrom: since }),
        },
        $unset: { lastError: 1, syncLockedUntil: 1 },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    await recordGmailGrant(user.appUserId, profile.emailAddress).catch((err) =>
      console.warn("[gmail/callback] could not record the grant", err)
    );
    await startBackgroundSync(conn._id.toString());

    return done("connected");
  } catch (err) {
    console.error("[gmail/callback] failed", err);
    return done("error");
  }
}
