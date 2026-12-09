import { afterEach, describe, expect, it, vi } from "vitest";
import { clientKey, rateLimit } from "@/lib/security/rate-limit";
import { Trip } from "@/features/trips/schema";

describe("rate limiter", () => {
  it("allows up to the limit, then blocks, per key", () => {
    const key = `t:${Math.random()}`;
    const results = Array.from({ length: 6 }, () => rateLimit(key, 5, 60_000).ok);
    expect(results).toEqual([true, true, true, true, true, false]);
    expect(rateLimit(`${key}:other`, 5, 60_000).ok).toBe(true);
  });
});

describe("client IP can't be forged", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("behind one proxy, uses the address the proxy appended (rightmost)", () => {
    vi.stubEnv("TRUSTED_PROXY_HOPS", "1");
    expect(clientKey(new Headers({ "x-forwarded-for": "6.6.6.6, 203.0.113.9" }))).toBe("203.0.113.9");
  });
  it("with no proxy (dev), ignores X-Forwarded-For entirely", () => {
    vi.stubEnv("TRUSTED_PROXY_HOPS", "0");
    expect(clientKey(new Headers({ "x-forwarded-for": "6.6.6.6" }))).toBe("local");
  });
  it("Cloudflare header wins when present", () => {
    vi.stubEnv("TRUSTED_PROXY_HOPS", "1");
    expect(clientKey(new Headers({ "cf-connecting-ip": "198.51.100.1", "x-forwarded-for": "6.6.6.6" }))).toBe("198.51.100.1");
  });
});

describe("trip data caps (stop oversized uploads)", () => {
  const base = {
    id: "abcd2345efgh",
    name: "Goa",
    destination: { id: "R1", name: "Goa", country: "India", countryCode: "IN", lat: 15.3, lng: 74.1 },
    startDate: "2027-01-10",
    endDate: "2027-01-14",
    mode: "solo",
    travelers: 1,
    homeCurrency: "INR",
    prefs: { pace: 3, budget: 2, vibe: 50 },
    ownerDeviceId: "devicexxxxxxxx",
    createdAt: 1,
    updatedAt: 2,
  };
  it("accepts a normal trip", () => expect(Trip.safeParse(base).success).toBe(true));
  it("rejects 501 hidden places", () => expect(Trip.safeParse({ ...base, hidden: Array(501).fill("x") }).success).toBe(false));
  it("rejects end before start", () => expect(Trip.safeParse({ ...base, endDate: "2027-01-01" }).success).toBe(false));
  it("rejects a solo trip with 3 travelers", () => expect(Trip.safeParse({ ...base, travelers: 3 }).success).toBe(false));
  it("rejects a malicious custom-place id", () =>
    expect(Trip.safeParse({ ...base, edits: { days: {}, custom: [{ id: "custom:<script>", name: "x", lat: 0, lng: 0 }], start: {} } }).success).toBe(false));
});
