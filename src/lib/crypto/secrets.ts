import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Symmetric encryption for secrets we must store (OAuth refresh tokens).
 *
 * AES-256-GCM with a random 12-byte IV per value. The key is derived from
 * `TOKEN_ENCRYPTION_KEY`, falling back to `AUTH_SECRET`, so a leaked DB
 * dump alone never exposes a usable Gmail token.
 *
 * Stored format: `v1:<iv b64url>:<tag b64url>:<ciphertext b64url>`
 */

function key(): Buffer {
  const secret = process.env.TOKEN_ENCRYPTION_KEY || process.env.AUTH_SECRET;
  if (!secret) {
    throw new Error("Set TOKEN_ENCRYPTION_KEY (or AUTH_SECRET) to store OAuth tokens.");
  }
  return createHash("sha256").update(`trackflow:tokens:${secret}`).digest();
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), enc.toString("base64url")].join(":");
}

export function decryptSecret(stored: string): string {
  const [version, iv, tag, data] = stored.split(":");
  if (version !== "v1" || !iv || !tag || !data) {
    throw new Error("Unrecognised encrypted secret format.");
  }
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(data, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

/* -------------------------------------------------------------------------- */
/*                Signed, expiring tokens (OAuth `state` param)               */
/* -------------------------------------------------------------------------- */

function hmac(payload: string): string {
  return createHmac("sha256", key()).update(payload).digest("base64url");
}

export function signPayload(data: Record<string, unknown>, ttlSec: number): string {
  const body = Buffer.from(
    JSON.stringify({ ...data, exp: Math.floor(Date.now() / 1000) + ttlSec })
  ).toString("base64url");
  return `${body}.${hmac(body)}`;
}

export function verifyPayload<T extends Record<string, unknown>>(token: string): T | null {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = Buffer.from(hmac(body));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T & { exp?: number };
    if (typeof data.exp !== "number" || data.exp < Date.now() / 1000) return null;
    return data;
  } catch {
    return null;
  }
}
