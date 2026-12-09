import { describe, expect, it } from "vitest";
import { decryptJson, deriveIds, encryptJson, newRecoveryCode, normalizeCode } from "@/features/backup/crypto";

describe("encrypted backups", () => {
  it("round-trips data with the right code", async () => {
    const code = newRecoveryCode();
    const blob = await encryptJson(code, { trips: [{ id: "abc", name: "Goa" }] });
    expect(blob).not.toContain("Goa");
    expect(await decryptJson(code, blob)).toEqual({ trips: [{ id: "abc", name: "Goa" }] });
  });
  it("a wrong code cannot decrypt", async () => {
    const blob = await encryptJson(newRecoveryCode(), { secret: 1 });
    await expect(decryptJson(newRecoveryCode(), blob)).rejects.toThrow();
  });
  it("tampered ciphertext is rejected", async () => {
    const code = newRecoveryCode();
    const blob = await encryptJson(code, { a: 1 });
    const bad = blob.slice(0, -6) + (blob.endsWith("A") ? "B" : "A") + blob.slice(-5);
    await expect(decryptJson(code, bad)).rejects.toThrow();
  });
  it("same code → same ids; different codes → different ids; id ≠ proof", async () => {
    const code = newRecoveryCode();
    const a = await deriveIds(code);
    const b = await deriveIds(code);
    const c = await deriveIds(newRecoveryCode());
    expect(a).toEqual(b);
    expect(a.id).not.toBe(c.id);
    expect(a.id).not.toBe(a.proof);
    expect(a.id).toMatch(/^[0-9a-f]{64}$/);
  });
  it("accepts codes typed loosely, rejects junk", () => {
    const code = newRecoveryCode();
    expect(normalizeCode(code.toLowerCase().replace(/-/g, " "))).toBe(code);
    expect(normalizeCode("NOTH-1234")).toBeNull();
    expect(normalizeCode("NOTH-OOOO-OOOO-OOOO-OOOO-OOOO")).toBeNull(); // O/0 not in the alphabet
    expect(normalizeCode("")).toBeNull();
  });
  it("codes are random (no repeats in 500)", () => {
    expect(new Set(Array.from({ length: 500 }, newRecoveryCode)).size).toBe(500);
  });
  it("compresses repetitive payloads and handles >100 KB ciphertext without stack overflow", async () => {
    const code = newRecoveryCode();
    const repetitive = { trips: Array.from({ length: 400 }, (_, i) => ({ id: `t${i}`, text: "x".repeat(300) })) };
    const compact = await encryptJson(code, repetitive);
    expect(compact.startsWith("v2.")).toBe(true);
    expect(compact.length).toBeLessThan(10_000);
    expect(await decryptJson(code, compact)).toEqual(repetitive);

    // High-entropy payload stays >100 KB even after gzip (getRandomValues caps at 64 KB per call).
    const raw = new Uint8Array(90_000);
    crypto.getRandomValues(raw.subarray(0, 45_000));
    crypto.getRandomValues(raw.subarray(45_000));
    const noisy = Buffer.from(raw).toString("base64");
    const large = await encryptJson(code, { noisy });
    expect(large.length).toBeGreaterThan(100_000);
    expect(await decryptJson(code, large)).toEqual({ noisy });
  });
});
