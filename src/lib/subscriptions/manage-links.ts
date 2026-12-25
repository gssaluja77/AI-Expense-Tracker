/**
 * Where to manage / cancel well-known subscriptions. Only official account
 * pages are listed; anything else falls back to a web search for
 * "how to cancel <merchant>". Users can also save their own link.
 */

const KNOWN: Array<{ match: RegExp; url: string | ((currency: string) => string) }> = [
  { match: /netflix/i, url: "https://www.netflix.com/account" },
  { match: /spotify/i, url: "https://www.spotify.com/account/subscription/" },
  { match: /youtube/i, url: "https://www.youtube.com/paid_memberships" },
  { match: /google ?one/i, url: "https://one.google.com/settings" },
  { match: /google ?play|google\b/i, url: "https://play.google.com/store/account/subscriptions" },
  { match: /apple|icloud|itunes/i, url: "https://apps.apple.com/account/subscriptions" },
  {
    match: /amazon ?prime|prime ?video|\bprime\b/i,
    url: (currency) =>
      currency === "INR"
        ? "https://www.amazon.in/gp/primecentral"
        : currency === "EUR"
          ? "https://www.amazon.de/gp/primecentral"
          : "https://www.amazon.com/gp/primecentral",
  },
  { match: /adobe/i, url: "https://account.adobe.com/plans" },
  { match: /microsoft|xbox|office ?365|\bm365\b/i, url: "https://account.microsoft.com/services" },
  { match: /dropbox/i, url: "https://www.dropbox.com/account/plan" },
  { match: /github/i, url: "https://github.com/settings/billing" },
  { match: /chatgpt|openai/i, url: "https://chatgpt.com/#settings/Subscription" },
  { match: /linkedin/i, url: "https://www.linkedin.com/mypreferences/d/manage-premium-subscription" },
  { match: /audible/i, url: "https://www.audible.com/account/overview" },
];

export type ManageLinkSource = "custom" | "known" | "search";

export function manageLinkFor(
  merchant: string,
  currency: string,
  custom?: string | null
): { url: string; source: ManageLinkSource } {
  if (custom) return { url: custom, source: "custom" };
  const hit = KNOWN.find((k) => k.match.test(merchant));
  if (hit) {
    return { url: typeof hit.url === "function" ? hit.url(currency) : hit.url, source: "known" };
  }
  return {
    url: `https://duckduckgo.com/?q=${encodeURIComponent(`how to cancel ${merchant} subscription`)}`,
    source: "search",
  };
}
