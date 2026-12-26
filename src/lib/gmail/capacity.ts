import "server-only";
import { createHash } from "node:crypto";
import { Types } from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import { GmailGrant } from "@/models/GmailGrant";

/**
 * Until Google verifies the app, only 100 people can ever connect Gmail. The
 * 101st gets an error on Google's own page and never comes back to us, so we
 * stop a little earlier and explain it here instead.
 *
 * GMAIL_USER_LIMIT changes the number; 0 removes the limit (once verified).
 */
const DEFAULT_LIMIT = 95;

export function gmailUserLimit(): number {
  const raw = process.env.GMAIL_USER_LIMIT?.trim();
  if (!raw) return DEFAULT_LIMIT;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : DEFAULT_LIMIT;
}

/** True when this user can't be connected any more. Earlier users always can. */
export async function isGmailFull(appUserId: string): Promise<boolean> {
  const limit = gmailUserLimit();
  if (limit === 0) return false;
  await connectToDatabase();
  if ((await GmailGrant.countDocuments()) < limit) return false;
  return !(await GmailGrant.exists({ user: new Types.ObjectId(appUserId) }));
}

export async function recordGmailGrant(appUserId: string, email: string): Promise<void> {
  const accountHash = createHash("sha256").update(`trackflow-gmail:${email.trim().toLowerCase()}`).digest("hex");
  await GmailGrant.updateOne(
    { accountHash },
    { $setOnInsert: { user: new Types.ObjectId(appUserId) } },
    { upsert: true }
  );
}
