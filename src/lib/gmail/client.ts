import "server-only";
import { hasAmount } from "@/lib/gmail/rules";

/**
 * Minimal Gmail REST client (read-only). Uses fetch directly instead of the
 * `googleapis` package to keep the serverless bundle small.
 * Docs: https://developers.google.com/gmail/api/reference/rest
 */

const API = "https://gmail.googleapis.com/gmail/v1/users/me";

export class GmailApiError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
    this.name = "GmailApiError";
  }
}

async function gmailFetch<T>(accessToken: string, path: string): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new GmailApiError(`Gmail API ${res.status}: ${text.slice(0, 200)}`, res.status);
  }
  return (await res.json()) as T;
}

export async function getProfile(accessToken: string) {
  return gmailFetch<{ emailAddress: string; messagesTotal: number; historyId: string }>(
    accessToken,
    "/profile"
  );
}

/** Lists message ids matching a Gmail search query, newest first. */
export async function listMessageIds(
  accessToken: string,
  query: string,
  max: number
): Promise<string[]> {
  const ids: string[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({ q: query, maxResults: String(Math.min(100, max - ids.length)) });
    if (pageToken) params.set("pageToken", pageToken);
    const page = await gmailFetch<{ messages?: { id: string }[]; nextPageToken?: string }>(
      accessToken,
      `/messages?${params}`
    );
    for (const m of page.messages ?? []) ids.push(m.id);
    pageToken = page.nextPageToken;
  } while (pageToken && ids.length < max);
  return ids;
}

interface GmailPart {
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { data?: string; size?: number };
  parts?: GmailPart[];
}

interface GmailMessageRaw {
  id: string;
  threadId: string;
  internalDate: string;
  snippet?: string;
  labelIds?: string[];
  payload?: GmailPart;
}

export interface ParsedEmail {
  id: string;
  threadId: string;
  receivedAt: Date;
  from: string;
  fromAddress: string;
  subject: string;
  snippet: string;
  /** Plain-text body (HTML converted), trimmed to a sane length. */
  text: string;
  labelIds: string[];
}

export async function getMessage(accessToken: string, id: string): Promise<ParsedEmail> {
  const raw = await gmailFetch<GmailMessageRaw>(accessToken, `/messages/${id}?format=full`);
  return parseMessage(raw);
}

/* -------------------------------------------------------------------------- */
/*                                 Parsing                                    */
/* -------------------------------------------------------------------------- */

const MAX_BODY_CHARS = 6000;

function parseMessage(raw: GmailMessageRaw): ParsedEmail {
  const headers = raw.payload?.headers ?? [];
  const header = (name: string) =>
    headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";

  const from = header("From");
  const fromAddress = (from.match(/<([^>]+)>/)?.[1] ?? from).trim().toLowerCase();

  const { plain, html } = collectBodies(raw.payload);
  let text = plain.trim();
  // Many bank alerts ship a near-empty text/plain part; prefer HTML then.
  if (html && text.length < 80) text = htmlToText(html);
  // Others have a full plain part that leaves the price out (e.g. Steam).
  else if (html && !hasAmount(text)) {
    const fromHtml = htmlToText(html);
    if (hasAmount(fromHtml)) text = fromHtml;
  }
  text = stripInvisible(text).replace(/[ \t\u00a0]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();

  return {
    id: raw.id,
    threadId: raw.threadId,
    receivedAt: new Date(Number(raw.internalDate)),
    from,
    fromAddress,
    subject: header("Subject"),
    snippet: stripInvisible(decodeEntities(raw.snippet ?? "")).trim(),
    text: text.slice(0, MAX_BODY_CHARS),
    labelIds: raw.labelIds ?? [],
  };
}

/** Marketing-style emails pad their preview with invisible characters. */
export function stripInvisible(s: string): string {
  return s.replace(/[\u00ad\u034f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, "");
}

function collectBodies(part?: GmailPart, acc = { plain: "", html: "" }) {
  if (!part) return acc;
  const data = part.body?.data;
  if (data && !part.filename) {
    const decoded = Buffer.from(data, "base64url").toString("utf8");
    if (part.mimeType === "text/plain") acc.plain += `${decoded}\n`;
    else if (part.mimeType === "text/html") acc.html += decoded;
  }
  for (const child of part.parts ?? []) collectBodies(child, acc);
  return acc;
}

export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style|head)[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|tr|li|h\d|table)>/gi, "\n")
      .replace(/<\/(td|th)>/gi, " ")
      .replace(/<[^>]+>/g, " ")
  );
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&rupee;|&#8377;|&#x20b9;/gi, "₹")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}
