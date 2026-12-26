import { createECDH } from "node:crypto";

/**
 * Checks the VAPID settings before a push service does. Apple in particular
 * answers a bare "403 BadJwtToken" for a stray space or a mismatched key.
 */

const clean = (v?: string) => (v ?? "").trim().replace(/^["']|["']$/g, "").trim();

export type VapidConfig =
  | { ok: true; publicKey: string; privateKey: string; subject: string }
  | { ok: false; reason: string };

export function readVapidConfig(env: { publicKey?: string; privateKey?: string; subject?: string }): VapidConfig {
  const publicKey = clean(env.publicKey).replace(/=+$/, "");
  const privateKey = clean(env.privateKey).replace(/=+$/, "");
  if (!publicKey || !privateKey) {
    return { ok: false, reason: "Push isn't set up on the server: a VAPID key is missing." };
  }

  let derived: string;
  try {
    const ecdh = createECDH("prime256v1");
    const secret = Buffer.from(privateKey, "base64url");
    if (secret.length !== 32) throw new Error("wrong length");
    ecdh.setPrivateKey(secret);
    derived = ecdh.getPublicKey().toString("base64url");
  } catch {
    return { ok: false, reason: "VAPID_PRIVATE_KEY on the server isn't a valid key. It may have been cut off or swapped with another value." };
  }
  if (derived !== publicKey) {
    return {
      ok: false,
      reason: "The server's VAPID keys don't belong together. Copy the public and private key from the same pair.",
    };
  }

  // "mailto: me@x.com" and a bare address are easy slips; both get rejected.
  let subject = clean(env.subject).replace(/\s+/g, "");
  if (/^[^@:/]+@[^@]+$/.test(subject)) subject = `mailto:${subject}`;
  if (!/^(mailto:[^@]+@[^@]+\.[^@]+|https:\/\/.+)$/i.test(subject)) subject = "https://github.com/web-push-libs/web-push";
  return { ok: true, publicKey, privateKey, subject };
}
