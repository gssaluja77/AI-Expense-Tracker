import "server-only";

/**
 * Google OAuth 2.0 helpers for the "Connect Gmail" flow.
 *
 * This is a separate, incremental authorization from sign-in: users log in
 * with only basic profile scopes, and grant `gmail.readonly` later and only
 * if they want email import. It reuses the sign-in OAuth client by default
 * (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET); set GMAIL_CLIENT_ID /
 * GMAIL_CLIENT_SECRET to use a dedicated client instead.
 */

export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";

function clientCreds() {
  const clientId = process.env.GMAIL_CLIENT_ID || process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GMAIL_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error("Google OAuth client is not configured (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).");
  }
  return { clientId, clientSecret };
}

export function isGmailConfigured(): boolean {
  return Boolean(
    (process.env.GMAIL_CLIENT_ID || process.env.GOOGLE_CLIENT_ID) &&
      (process.env.GMAIL_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET)
  );
}

/** Public origin of the app, used to build the OAuth redirect URI. */
export function appOrigin(requestOrigin: string): string {
  const configured = process.env.APP_URL || process.env.AUTH_URL || process.env.NEXTAUTH_URL;
  if (configured) return new URL(configured).origin;
  return requestOrigin;
}

export function gmailRedirectUri(origin: string): string {
  return `${origin}/api/integrations/gmail/callback`;
}

export function buildGmailAuthUrl(params: {
  redirectUri: string;
  state: string;
  loginHint?: string;
}): string {
  const { clientId } = clientCreds();
  const url = new URL(AUTH_URL);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", GMAIL_SCOPE);
  // offline + consent guarantees Google returns a refresh token.
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("include_granted_scopes", "true");
  url.searchParams.set("state", params.state);
  if (params.loginHint) url.searchParams.set("login_hint", params.loginHint);
  return url.toString();
}

export interface GoogleTokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  scope?: string;
  token_type: string;
}

export class GoogleAuthError extends Error {
  constructor(
    message: string,
    /** True when the grant is permanently unusable (revoked / expired). */
    public readonly revoked: boolean
  ) {
    super(message);
    this.name = "GoogleAuthError";
  }
}

async function postToken(body: Record<string, string>): Promise<GoogleTokenResponse> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as Partial<GoogleTokenResponse> & {
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !json.access_token) {
    const code = json.error ?? `http_${res.status}`;
    throw new GoogleAuthError(
      `Google token request failed: ${code}${json.error_description ? ` (${json.error_description})` : ""}`,
      code === "invalid_grant"
    );
  }
  return json as GoogleTokenResponse;
}

export async function exchangeCodeForTokens(code: string, redirectUri: string) {
  const { clientId, clientSecret } = clientCreds();
  return postToken({
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });
}

export async function refreshAccessToken(refreshToken: string) {
  const { clientId, clientSecret } = clientCreds();
  return postToken({
    refresh_token: refreshToken,
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "refresh_token",
  });
}

/** Best-effort revoke; never throws. */
export async function revokeToken(token: string): Promise<void> {
  try {
    await fetch(`${REVOKE_URL}?token=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      cache: "no-store",
    });
  } catch {
    /* ignore */
  }
}
