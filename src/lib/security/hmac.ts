import { z } from "zod";

/**
 * Compact HMAC-SHA256 signed tokens: `base64url(json).base64url(sig)`.
 * Web Crypto only, so it runs in Node routes and the Edge middleware alike.
 * Every token carries a purpose (`aud`) so a session token can never be
 * replayed as an invite token and vice versa.
 */

const enc = new TextEncoder();
const dec = new TextDecoder();

function b64urlEncode(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(input: string): Uint8Array<ArrayBuffer> {
  const pad = input.length % 4 === 0 ? "" : "=".repeat(4 - (input.length % 4));
  const bin = atob(input.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const keyCache = new Map<string, Promise<CryptoKey>>();
function importKey(secret: string): Promise<CryptoKey> {
  let k = keyCache.get(secret);
  if (!k) {
    k = crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
      "sign",
      "verify",
    ]);
    keyCache.set(secret, k);
  }
  return k;
}

const Envelope = z.object({
  aud: z.string(),
  iat: z.number().int(),
  exp: z.number().int(),
  data: z.unknown(),
});

export type TokenPurpose = "session" | "invite" | "oauth";

export async function signToken<T>(
  secret: string,
  aud: TokenPurpose,
  data: T,
  ttlSeconds: number,
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const body = b64urlEncode(enc.encode(JSON.stringify({ aud, iat: now, exp: now + ttlSeconds, data })));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await importKey(secret), enc.encode(body)));
  return `${body}.${b64urlEncode(sig)}`;
}

export type VerifyResult<T> =
  | { ok: true; data: T; exp: number }
  | { ok: false; reason: "malformed" | "bad_signature" | "expired" | "wrong_purpose" | "invalid_payload" };

export async function verifyToken<T>(
  secret: string,
  aud: TokenPurpose,
  token: string,
  schema: z.ZodType<T>,
): Promise<VerifyResult<T>> {
  const parts = token.split(".");
  if (parts.length !== 2 || token.length > 4096) return { ok: false, reason: "malformed" };
  const [body, sig] = parts as [string, string];

  let sigBytes: Uint8Array<ArrayBuffer>;
  try {
    sigBytes = b64urlDecode(sig);
  } catch {
    return { ok: false, reason: "malformed" };
  }
  // crypto.subtle.verify is constant-time.
  const valid = await crypto.subtle.verify("HMAC", await importKey(secret), sigBytes, enc.encode(body));
  if (!valid) return { ok: false, reason: "bad_signature" };

  let env: z.infer<typeof Envelope>;
  try {
    env = Envelope.parse(JSON.parse(dec.decode(b64urlDecode(body))));
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (env.aud !== aud) return { ok: false, reason: "wrong_purpose" };
  if (env.exp < Math.floor(Date.now() / 1000)) return { ok: false, reason: "expired" };

  const data = schema.safeParse(env.data);
  if (!data.success) return { ok: false, reason: "invalid_payload" };
  return { ok: true, data: data.data, exp: env.exp };
}
