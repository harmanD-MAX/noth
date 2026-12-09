import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createPkcePair, DisplayName, sanitizeNextPath } from "@/features/auth/server";
import { actorId, actorMatches, SessionData } from "@/features/session/server";
import { signToken, verifyToken } from "@/lib/security/hmac";

describe("sanitizeNextPath", () => {
  it("allows safe relative paths", () => {
    expect(sanitizeNextPath("/")).toBe("/");
    expect(sanitizeNextPath("/new?resume=1")).toBe("/new?resume=1");
    expect(sanitizeNextPath("/squad/new?resume=1")).toBe("/squad/new?resume=1");
  });

  it("blocks open redirects and protocol-relative paths", () => {
    expect(sanitizeNextPath("https://evil.com")).toBe("/");
    expect(sanitizeNextPath("//evil.com/steal")).toBe("/");
    expect(sanitizeNextPath("/\\evil.com")).toBe("/");
    expect(sanitizeNextPath("javascript:alert(1)")).toBe("/");
  });
});

describe("PKCE S256", () => {
  it("produces RFC 7636 S256 code challenge", () => {
    const { verifier, challenge } = createPkcePair();
    expect(verifier.length).toBeGreaterThanOrEqual(32);
    const expected = createHash("sha256").update(verifier).digest("base64url");
    expect(challenge).toBe(expected);
  });
});

describe("DisplayName validation", () => {
  it("accepts clean names and rejects unsafe input", () => {
    expect(DisplayName.safeParse("Harman").success).toBe(true);
    expect(DisplayName.safeParse("Ana-Maria S.").success).toBe(true);
    expect(DisplayName.safeParse("  ").success).toBe(false);
    expect(DisplayName.safeParse("<script>").success).toBe(false);
    expect(DisplayName.safeParse("a".repeat(31)).success).toBe(false);
  });
});

describe("hybrid session identity", () => {
  it("resolves actorId and actorMatches for creator vs anonymous crew", () => {
    const anon = { did: "device_1234567890abcdef" };
    const signedIn = { did: "device_1234567890abcdef", uid: "user1234567890ab" };

    expect(actorId(anon)).toBe("device_1234567890abcdef");
    expect(actorId(signedIn)).toBe("u:user1234567890ab");
    expect(actorMatches(signedIn, "u:user1234567890ab")).toBe(true);
    expect(actorMatches(signedIn, "device_1234567890abcdef")).toBe(true);
    expect(actorMatches(signedIn, "u:someoneelse1234")).toBe(false);
  });

  it("signs and verifies SessionData tokens with optional uid", async () => {
    const secret = "test-secret-must-be-at-least-32-chars-long";
    const tok = await signToken(secret, "session", { did: "device_1234567890abcdef", uid: "user1234567890ab" }, 60);
    const res = await verifyToken(secret, "session", tok, SessionData);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.uid).toBe("user1234567890ab");
      expect(res.data.did).toBe("device_1234567890abcdef");
    }
  });
});
