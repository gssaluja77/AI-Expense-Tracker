import type { ParsedEmail } from "@/lib/gmail/client";
import type { ExtractedEmail } from "@/lib/gmail/extract";

/**
 * Deterministic, zero-cost helpers that run before (or instead of) the LLM:
 *
 *   • `buildGmailQuery`   — server-side Gmail search so we only download
 *                           mail that plausibly describes money moving.
 *   • `prefilter`         — cheap local check that drops OTPs, promos and
 *                           anything without an amount, saving AI quota.
 *   • `extractWithRules`  — regex parser for common bank / card / UPI
 *                           alerts. Used when no AI key is configured or the
 *                           AI quota is exhausted.
 *   • `guessCategory`     — merchant → category keyword map.
 */

const KEYWORDS = [
  "debited", "spent", "charged", "paid", "payment", "purchase", "transaction",
  "txn", "receipt", "invoice", "order", "subscription", "renewal", "renewed",
  "billed", "refund", "credited", "withdrawn", "upi", "\"thank you for your order\"",
];

export function buildGmailQuery(after: Date): string {
  const epoch = Math.floor(after.getTime() / 1000);
  return [
    `after:${epoch}`,
    "-in:spam",
    "-in:trash",
    "-in:chats",
    "-category:social",
    "-category:forums",
    "-category:promotions",
    `{${KEYWORDS.join(" ")}}`,
  ].join(" ");
}

const MONEY_RE =
  /(?:₹|rs\.?|inr|usd|us\$|\$|€|eur)\s?\d[\d,.]*|\d[\d,.]*\s?(?:₹|rs\.?|inr|usd|€|eur)\b/i;
/** Does this text mention a money amount at all? */
export function hasAmount(text: string): boolean {
  return MONEY_RE.test(text);
}
const OTP_RE = /\b(otp|one[- ]time password|verification code|login code|security code)\b/i;
const OTP_BODY_RE = /\b(is your (otp|one[- ]time password|verification code)|otp (is|for))\b/i;
const NEWSLETTER_RE = /\b(newsletter|webinar|% off|flat \d+%|sale ends|limited time offer|pre-approved|you('ve| have) won|apply now)\b/i;

/** "Get 2 Months of Premium for ₹69": an offer, unless it is about an order. */
const OFFER_SUBJECT_RE = /^\W*(get|enjoy|grab|try|save|unlock|claim|win|come back)\b.*(₹|\brs\b|\binr\b|\$|€|%|\bfree\b|\boff\b)/i;
const ABOUT_A_PAYMENT_RE = /\b(receipt|invoice|order|refund(ed)?|paid|payment|credited|debited|reversed)\b/i;
const FAILED_RE =
  /\b(payment|transaction|txn|purchase|order|transfer|charge|auto-?pay|mandate|renewal)\b[^.\n]{0,40}\b(failed|declined|unsuccessful|not successful|(could not|couldn't|was not|wasn't) (be )?(processed|completed))\b|\b(failed|declined|unsuccessful) (payment|transaction|txn|purchase|transfer|charge)\b/i;
const MONEY_BACK_RE = /\b(refund(ed)?|reversed|reversal|credited)\b/i;

/** The subject says no money was taken. Money coming back still counts. */
function saysPaymentFailed(subject: string): boolean {
  return FAILED_RE.test(subject) && !MONEY_BACK_RE.test(subject);
}

function isOffer(subject: string): boolean {
  return NEWSLETTER_RE.test(subject) || (OFFER_SUBJECT_RE.test(subject) && !ABOUT_A_PAYMENT_RE.test(subject));
}

export type PrefilterResult = { keep: true } | { keep: false; reason: string };

export function prefilter(email: ParsedEmail, ignoredSenders: string[]): PrefilterResult {
  const from = email.fromAddress;
  const domain = from.split("@")[1] ?? "";
  if (ignoredSenders.some((s) => s === from || s === domain || domain.endsWith(`.${s}`))) {
    return { keep: false, reason: "Sender is on your ignore list" };
  }
  const head = `${email.subject}\n${email.text.slice(0, 600)}`;
  if (OTP_RE.test(email.subject) || OTP_BODY_RE.test(head)) {
    return { keep: false, reason: "Looks like an OTP / verification email" };
  }
  if (isOffer(email.subject)) {
    return { keep: false, reason: "Looks like a promotion" };
  }
  if (saysPaymentFailed(email.subject)) {
    return { keep: false, reason: "The payment failed" };
  }
  if (!hasAmount(`${email.subject}\n${email.text}`)) {
    return { keep: false, reason: "No amount found" };
  }
  return { keep: true };
}

/* -------------------------------------------------------------------------- */
/*                               Rule extractor                               */
/* -------------------------------------------------------------------------- */

/**
 * Below the "Balanced" auto-import threshold (0.75) on purpose: a regex match
 * can't tell a receipt from a marketing email, so a person should confirm it.
 */
const RULES_MAX_CONFIDENCE = 0.7;

const AMOUNT_RE = /(₹|rs\.?|inr|usd|us\$|\$|€|eur)\s?(\d[\d,.]*\d|\d)/i;
const AMOUNT_SUFFIX_RE = /(\d[\d,.]*\d|\d)\s?(₹|rs\.?|inr|usd|€|eur)\b/i;
const DEBIT_RE = /\b(debited|spent|charged|paid|purchase|payment of|withdrawn|sent|billed|deducted|used for|charge of|transaction (?:of|for|at|with))\b/i;
const CREDIT_RE = /\b(credited|received|refund(ed)?|reversed|cashback|deposit(ed)?)\b/i;
const STATEMENT_RE = /\b(statement (is )?(ready|generated)|minimum (amount )?due|payment due|bill (is )?generated|total amount due)\b/i;
const CARD_RE = /(?:card|a\/c|account|acct)[^.\n]{0,30}?(?:ending(?: with| in)?|no\.?|xx+|\*+|x{2,})\s*[x*]*(\d{4})\b/i;
const MERCHANT_RE =
  /\b(?:at|to|towards|with)\s+(?:vpa\s+)?([A-Za-z0-9@][A-Za-z0-9@ &.'*_/-]{1,40}?)(?=\s+(?:on|via|using|for|ref|txn|dated|at|from|is|was)\b|[,;\n(]|\.\s|$)/i;
const DATE_RE = /\b(\d{1,2})[-/ ]([a-z]{3}|\d{1,2})[a-z]*,?[-/ ](\d{4}|\d{2})\b/i;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function parseDate(text: string, fallback: Date): Date {
  const m = text.match(DATE_RE);
  if (!m) return fallback;
  const day = Number(m[1]);
  const month = /\d/.test(m[2]) ? Number(m[2]) - 1 : MONTHS.indexOf(m[2].toLowerCase());
  let year = Number(m[3]);
  if (year < 100) year += 2000;
  const d = new Date(Date.UTC(year, month, day, 12));
  // Reject nonsense and anything that disagrees wildly with the send date.
  if (month < 0 || Number.isNaN(d.getTime())) return fallback;
  if (Math.abs(d.getTime() - fallback.getTime()) > 10 * 86_400_000) return fallback;
  return d;
}

function toCurrency(token: string): string {
  if (/€|eur/i.test(token)) return "EUR";
  return /usd|\$/i.test(token) ? "USD" : "INR";
}

/**
 * Parse "1,249.00" (INR/USD style) or "1.249,00" / "12,99" (EUR style).
 * A comma or dot followed by exactly two digits at the end is the decimal.
 */
function parseAmount(raw: string): number {
  const m = raw.match(/^(.*?)[.,](\d{2})$/);
  const whole = (m ? m[1] : raw).replace(/[.,]/g, "");
  return Number(m ? `${whole}.${m[2]}` : whole);
}

const CARD_ALERT_RE =
  /(₹|\brs\.?|\binr)\s?(\d[\d,.]*\d|\d)\s+(?:(?:has been|was)\s+)?(?:debited|spent|charged)\s+(?:from|on|using|via)\s+(?:your\s+)?[^.;]{0,50}?\bcard\b[^.;]{0,30}?(\d{4})\s+(?:towards|at|to)\s+([A-Za-z0-9][A-Za-z0-9 &.'*_/-]{1,40}?)\s+on\s+\d/i;

/**
 * A bank's own "Rs X was debited from your card ending 1234 towards Y on Z".
 * It states everything, so it needs neither the AI nor a person.
 */
export function readCardAlert(email: ParsedEmail): ExtractedEmail | null {
  const text = `${email.subject}\n${email.text}`.slice(0, 1500).replace(/\s+/g, " ");
  // Anything that could mean "but not really" is left for the AI.
  if (/\b(failed|declined|unsuccessful|reversed|reversal|refund(ed)?|will be)\b/i.test(text)) return null;
  const m = text.match(CARD_ALERT_RE);
  if (!m) return null;
  const amount = parseAmount(m[2]);
  const merchant = cleanMerchant(m[4]);
  if (!(amount > 0) || !merchant) return null;
  return {
    id: email.id,
    isTransaction: true,
    kind: "card_alert",
    type: "expense",
    amount,
    currency: "INR",
    merchant,
    category: guessCategory(merchant),
    date: parseDate(text.slice(m.index), email.receivedAt).toISOString().slice(0, 10),
    paymentMethod: "card",
    cardLast4: m[3],
    description: `Card payment to ${merchant}`,
    confidence: 0.95,
  };
}

export function extractWithRules(email: ParsedEmail): ExtractedEmail {
  const text = `${email.subject}\n${email.text}`.slice(0, 3000);

  if (STATEMENT_RE.test(text)) {
    return { id: email.id, isTransaction: false, kind: "bill", reason: "Statement / payment reminder, not a charge" };
  }

  const opening = email.text.slice(0, 400);
  const failed = FAILED_RE.test(opening) || /\b(was|is|has been) (declined|unsuccessful)\b/i.test(opening);
  if (saysPaymentFailed(email.subject) || (failed && !MONEY_BACK_RE.test(email.subject))) {
    return { id: email.id, isTransaction: false, kind: "other", reason: "The payment failed" };
  }
  if (isOffer(email.subject)) {
    return { id: email.id, isTransaction: false, kind: "other", reason: "Looks like a promotion" };
  }

  let amount: number | undefined;
  let currency = "INR";
  const pre = text.match(AMOUNT_RE);
  const post = text.match(AMOUNT_SUFFIX_RE);
  if (pre && (!post || (pre.index ?? 0) <= (post.index ?? 0))) {
    amount = parseAmount(pre[2]);
    currency = toCurrency(pre[1]);
  } else if (post) {
    amount = parseAmount(post[1]);
    currency = toCurrency(post[2]);
  }

  const isDebit = DEBIT_RE.test(text);
  const isCredit = CREDIT_RE.test(text) && !isDebit;
  if (!amount || amount <= 0 || (!isDebit && !isCredit)) {
    return { id: email.id, isTransaction: false, kind: "other", reason: "No clear debit or credit found" };
  }

  // Take the first "at/to/towards X" that isn't "your card", "account"… .
  const merchantRe = new RegExp(MERCHANT_RE.source, "gi");
  const rawMerchant = [...text.matchAll(merchantRe)]
    .map((m) => m[1]?.trim())
    .find(
      (c) =>
        c &&
        !/^(your|you|the|a\/c|account|acct|card|rs|inr|usd|us\$|eur|visa|master ?card|rupay|amex|american express|debit|credit)\b/i.test(c) &&
        // "to inform you that Rs…" is a sentence, not a shop.
        !/\b(ending|you|that)\b/i.test(c)
    );
  const merchant = rawMerchant ? cleanMerchant(rawMerchant) : senderName(email);
  const card = text.match(CARD_RE)?.[1];
  const paymentMethod = /\bupi\b|\bvpa\b/i.test(text)
    ? "upi"
    : /\b(card|visa|master ?card|rupay|amex)\b/i.test(text)
      ? "card"
      : /\b(a\/c|account|neft|imps|rtgs)\b/i.test(text)
        ? "bank"
        : undefined;
  const isRefund = /\brefund|reversed|cashback\b/i.test(text);
  const isSubscription = /\b(subscription|renew(al|ed)?|membership)\b/i.test(text);

  let confidence = 0.5;
  if (rawMerchant) confidence += 0.15;
  if (card || paymentMethod) confidence += 0.1;
  if (isSubscription) confidence -= 0.05;

  return {
    id: email.id,
    isTransaction: true,
    kind: isRefund ? "refund" : paymentMethod === "upi" ? "upi_alert" : card ? "card_alert" : isSubscription ? "subscription" : "receipt",
    type: isCredit ? "income" : "expense",
    amount,
    currency,
    merchant,
    category: isRefund ? "Refunds" : guessCategory(merchant, text),
    date: parseDate(text, email.receivedAt).toISOString().slice(0, 10),
    paymentMethod,
    cardLast4: card,
    description: email.subject.slice(0, 120),
    isSubscription,
    frequency: isSubscription ? (/\b(annual|yearly|year)\b/i.test(text) ? "yearly" : "monthly") : undefined,
    confidence: Math.round(Math.min(RULES_MAX_CONFIDENCE, confidence) * 100) / 100,
  };
}

function cleanMerchant(raw: string): string {
  let m = raw.replace(/[*_]+/g, " ").replace(/\s{2,}/g, " ").trim();
  if (m.includes("@")) m = m.split("@")[0].replace(/[._-]+/g, " "); // UPI VPA
  m = m.replace(/\b(pvt|private|ltd|limited|llc|inc|india)\b\.?/gi, "").trim();
  return m
    .toLowerCase()
    .replace(/\b[a-z]/g, (c) => c.toUpperCase())
    .slice(0, 60);
}

function senderName(email: ParsedEmail): string | undefined {
  const name = email.from.replace(/<[^>]+>/, "").replace(/"/g, "").trim();
  return name || email.fromAddress.split("@")[1]?.split(".")[0];
}

/* -------------------------------------------------------------------------- */
/*                              Category guessing                             */
/* -------------------------------------------------------------------------- */

const CATEGORY_KEYWORDS: Array<[string, RegExp]> = [
  ["Subscriptions", /netflix|spotify|prime video|hotstar|youtube premium|apple\.com|icloud|google one|chatgpt|openai|adobe|notion|github|jiocinema|zee5|sonyliv|audible|dropbox/i],
  ["Food", /swiggy|zomato|domino|pizza|mcdonald|kfc|starbucks|cafe|restaurant|eatsure|burger|dunzo daily/i],
  ["Groceries", /blinkit|zepto|bigbasket|instamart|grofers|dmart|jiomart|grocery|supermarket|nature'?s basket/i],
  ["Transport", /\buber|\bola\b|rapido|\bbolt\b|\blyft|\bmetro\b|irctc|redbus|fuel|petrol|indian oil|hpcl|bpcl|shell|fastag/i],
  ["Travel", /makemytrip|goibibo|indigo|air india|vistara|akasa|airbnb|booking\.com|oyo|cleartrip|ixigo|agoda/i],
  ["Electronics", /croma|reliance digital|vijay sales|mediamarkt|best buy|apple store/i],
  ["Shopping", /amazon|flipkart|myntra|ajio|meesho|nykaa|tata cliq|ikea|decathlon/i],
  ["Utilities", /electricity|bescom|tata power|adani|water bill|gas|broadband|jio|airtel|vodafone|\bvi\b|bsnl|act fibernet/i],
  ["Entertainment", /bookmyshow|pvr|inox|steam|playstation|xbox|district/i],
  ["Health", /pharmacy|apollo|1mg|pharmeasy|netmeds|hospital|clinic|practo|cult\.?fit/i],
  ["Investments", /zerodha|groww|upstox|kuvera|coin|mutual fund|sip\b/i],
  ["Rent", /\brent\b|nobroker|housing/i],
];

export function guessCategory(merchant?: string, context = ""): string {
  const hay = `${merchant ?? ""} ${context.slice(0, 400)}`;
  for (const [category, re] of CATEGORY_KEYWORDS) {
    if (re.test(merchant ?? "")) return category;
  }
  for (const [category, re] of CATEGORY_KEYWORDS) {
    if (re.test(hay)) return category;
  }
  return "Uncategorized";
}
