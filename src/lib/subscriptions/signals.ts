/**
 * Signs that ONE charge is a subscription, before there is any history to
 * find a rhythm in. Pure rules: no AI, no database.
 *
 * Shops that also sell other things (Amazon, Apple, Google, Microsoft) only
 * match on the name of the actual subscription product.
 */

export interface SignalInput {
  merchant?: string | null;
  description?: string | null;
  category?: string | null;
  tags?: string[] | null;
  recurrence?: { frequency?: string; interval?: number } | null;
}

export type SignalFrequency = "weekly" | "monthly" | "quarterly" | "yearly";

export interface SubscriptionSignal {
  frequency: SignalFrequency;
  /** False when the billing cycle is only our default guess. */
  frequencyKnown: boolean;
}

const SERVICES: Array<[name: string, match: RegExp]> = [
  // Video and music
  ["Netflix", /\bnetflix\b/i],
  ["Spotify", /\bspotify\b/i],
  ["YouTube Premium", /\byoutube ?(premium|music|tv|member)/i],
  ["Amazon Prime", /\b(amazon ?prime|prime ?(video|membership))\b/i],
  ["JioHotstar", /\b(jio ?hotstar|hotstar|disney ?(\+|plus))/i],
  ["SonyLIV", /\bsony ?liv\b/i],
  ["ZEE5", /\bzee ?5\b/i],
  ["Hulu", /\bhulu\b/i],
  ["Max", /\bhbo ?max\b/i],
  ["Crunchyroll", /\bcrunchyroll\b/i],
  ["Apple Music", /\bapple ?(music|tv|one|arcade)\b/i],
  ["Audible", /\baudible\b/i],
  ["Kindle Unlimited", /\bkindle ?unlimited\b/i],
  // Cloud storage and software
  ["iCloud", /\bicloud\b/i],
  ["Google One", /\bgoogle ?(one|workspace)\b/i],
  ["Microsoft 365", /\b(microsoft|office|m) ?365\b/i],
  ["Dropbox", /\bdropbox\b/i],
  ["Adobe", /\badobe\b/i],
  ["Canva", /\bcanva\b/i],
  ["Figma", /\bfigma\b/i],
  ["Notion", /\bnotion( labs)?\b/i],
  ["Grammarly", /\bgrammarly\b/i],
  ["GitHub", /\bgithub\b/i],
  ["LinkedIn Premium", /\blinkedin\b/i],
  ["1Password", /\b1password\b/i],
  ["NordVPN", /\bnord ?vpn\b/i],
  // AI
  ["ChatGPT", /\b(chatgpt|openai)\b/i],
  ["Claude", /\b(claude\.ai|claude (pro|max)|anthropic)\b/i],
  ["Gemini", /\bgemini (advanced|pro)\b|\bgoogle ai (pro|ultra|plus)\b/i],
  ["Cursor", /\bcursor (pro|ai)\b/i],
  // Games, fitness, memberships
  ["Xbox Game Pass", /\b(xbox )?game ?pass\b/i],
  ["PlayStation Plus", /\b(playstation|ps) ?plus\b/i],
  ["cult.fit", /\bcult\.?fit\b/i],
  ["Swiggy One", /\bswiggy ?one\b/i],
  ["Zomato Gold", /\bzomato ?gold\b/i],
  ["Uber One", /\buber ?one\b/i],
  ["Patreon", /\bpatreon\b/i],
];

/**
 * Shops and payment services that sell many things. Their charge description
 * may name a subscription, but a shop can only be selling its own.
 */
const SELLERS: Array<[merchant: RegExp, sells: RegExp]> = [
  [/\bamazon\b/i, /^(Amazon|Audible|Kindle)/],
  [/\bapple\b/i, /^(Apple|iCloud)/],
  [/\bgoogle\b/i, /^(Google|YouTube|Gemini)/],
  [/\bmicrosoft\b/i, /^(Microsoft|Xbox|LinkedIn|GitHub)/],
  [/\b(sony|playstation)\b/i, /^PlayStation/],
  [/\bswiggy\b/i, /^Swiggy/],
  [/\bzomato\b/i, /^Zomato/],
  [/\buber\b/i, /^Uber/],
  [/\b(paypal|razorpay|paytm)\b/i, /./],
];

const KEYWORDS = /\b(subscription|membership|renewal|auto-?renew(al|ed|s)?)\b/i;

/** Canonical name of a well-known subscription service, if this is one. */
export function knownService(tx: Pick<SignalInput, "merchant" | "description">): string | undefined {
  const find = (text?: string | null) => (text ? SERVICES.find(([, re]) => re.test(text))?.[0] : undefined);
  const direct = find(tx.merchant);
  if (direct) return direct;
  if (!tx.merchant) return find(tx.description);
  // "Amazon" + "Prime membership": the product is in the description.
  const seller = SELLERS.find(([merchant]) => merchant.test(tx.merchant!));
  if (!seller) return undefined;
  const name = find(`${tx.merchant} ${tx.description ?? ""}`);
  return name && seller[1].test(name) ? name : undefined;
}

function frequencyFrom(tx: SignalInput): SignalFrequency | undefined {
  const r = tx.recurrence;
  if (r?.frequency === "weekly" || r?.frequency === "yearly") return r.frequency;
  if (r?.frequency === "monthly") return (r.interval ?? 1) === 3 ? "quarterly" : "monthly";
  const text = `${tx.merchant ?? ""} ${tx.description ?? ""}`;
  if (/\b(annual(ly)?|yearly|per year|1 year|12 months?)\b/i.test(text)) return "yearly";
  if (/\b(quarterly|3 months?)\b/i.test(text)) return "quarterly";
  if (/\bweekly\b/i.test(text)) return "weekly";
  if (/\b(monthly|per month|1 month)\b/i.test(text)) return "monthly";
  return undefined;
}

/** Null when nothing about this single charge suggests a subscription. */
export function subscriptionSignal(tx: SignalInput): SubscriptionSignal | null {
  const isSubscription =
    Boolean(tx.recurrence?.frequency) ||
    /^subscriptions?$/i.test(tx.category?.trim() ?? "") ||
    (tx.tags ?? []).some((t) => /^subscriptions?$/i.test(t)) ||
    KEYWORDS.test(`${tx.merchant ?? ""} ${tx.description ?? ""}`) ||
    knownService(tx) !== undefined;
  if (!isSubscription) return null;
  const frequency = frequencyFrom(tx);
  return { frequency: frequency ?? "monthly", frequencyKnown: frequency !== undefined };
}
