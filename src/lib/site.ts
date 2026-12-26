/** Public address of the site, for links search engines and social apps read. */
function resolveSiteUrl(): string {
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const raw = process.env.AUTH_URL || process.env.NEXTAUTH_URL || (vercel ? `https://${vercel}` : "http://localhost:3000");
  return raw.replace(/\/+$/, "");
}

export const SITE_URL = resolveSiteUrl();
/** Shown on public pages and in messages. Set SUPPORT_EMAIL to change it. */
export const SUPPORT_EMAIL = process.env.SUPPORT_EMAIL?.trim() || "mytrackflow.support@gmail.com";

export const SITE_NAME = "TrackFlow";
export const SITE_TITLE = "TrackFlow: expense tracker that adds expenses for you";
export const SITE_DESCRIPTION =
  "TrackFlow keeps track of your spending, bills and subscriptions, so you always know where your money goes.";
