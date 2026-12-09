/**
 * End-to-end encryption for trip backups (runs in the browser; Web Crypto, no libraries).
 *
 * Recovery code: 20 random characters (100 bits) shown once to the user, e.g. NOTH-7K2M-…
 * From it we derive, with HKDF-SHA-256:
 *   - id:     where the backup lives on the server (lookup key)
 *   - proof:  sent at restore time; the server stores only SHA-256(proof)
 *   - key:    AES-256-GCM key that encrypts the trips. Never leaves the device.
 * A database leak exposes neither the trips nor a way to restore them.
 */

const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"; // no 0/O/1/I/L

export function newRecoveryCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  const chars = [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join("");
  return `NOTH-${chars.match(/.{4}/g)!.join("-")}`;
}

/** Accepts the code with or without dashes/spaces/lowercase. */
export function normalizeCode(input: string): string | null {
  const raw = input.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^NOTH/, "");
  if (raw.length !== 20 || [...raw].some((c) => !ALPHABET.includes(c))) return null;
  return `NOTH-${raw.match(/.{4}/g)!.join("-")}`;
}

const enc = new TextEncoder();
function b64(b: ArrayBuffer | Uint8Array): string {
  const bytes = b instanceof Uint8Array ? b : new Uint8Array(b);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(bin);
}
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

async function hkdf(code: string, info: string, bits: number): Promise<ArrayBuffer> {
  const base = await crypto.subtle.importKey("raw", enc.encode(code), "HKDF", false, ["deriveBits"]);
  return crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: enc.encode("noth-backup-v1"), info: enc.encode(info) }, base, bits);
}

export async function deriveIds(code: string): Promise<{ id: string; proof: string }> {
  return { id: hex(await hkdf(code, "id", 256)), proof: hex(await hkdf(code, "proof", 256)) };
}

async function aesKey(code: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", await hkdf(code, "aes-gcm-key", 256), "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function gzip(bytes: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream("gzip");
  const w = cs.writable.getWriter();
  void w.write(bytes as BufferSource);
  void w.close();
  return new Uint8Array(await new Response(cs.readable).arrayBuffer());
}

async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("gzip");
  const w = ds.writable.getWriter();
  void w.write(bytes as BufferSource);
  void w.close();
  return new Uint8Array(await new Response(ds.readable).arrayBuffer());
}

export async function encryptJson(code: string, value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const raw = enc.encode(JSON.stringify(value));
  const canZip = typeof CompressionStream !== "undefined";
  const body = canZip ? await gzip(raw) : raw;
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(code), body as BufferSource);
  return `${canZip ? "v2" : "v1"}.${b64(iv)}.${b64(ct)}`;
}

export async function decryptJson<T>(code: string, blob: string): Promise<T> {
  const [v, iv, ct] = blob.split(".");
  if ((v !== "v1" && v !== "v2") || !iv || !ct) throw new Error("bad_blob");
  const pt = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, await aesKey(code), unb64(ct)));
  const raw = v === "v2" ? await gunzip(pt) : pt;
  return JSON.parse(new TextDecoder().decode(raw)) as T;
}
