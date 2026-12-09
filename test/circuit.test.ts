import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { circuitState, fetchJson } from "@/lib/server/http";

afterEach(() => vi.unstubAllGlobals());

describe("circuit breaker", () => {
  it("after repeated failures, stops calling the service and fails fast", async () => {
    const calls = vi.fn(async () => new Response("down", { status: 503 }));
    vi.stubGlobal("fetch", calls);
    const url = "https://flaky.example.com/x";
    for (let i = 0; i < 4; i++) await expect(fetchJson(url, z.object({}), { source: "t" })).rejects.toThrow();
    expect(circuitState("flaky.example.com")).toBe("open");
    const before = calls.mock.calls.length;
    await expect(fetchJson(url, z.object({}), { source: "t" })).rejects.toThrow(/circuit open/);
    expect(calls.mock.calls.length).toBe(before); // no new upstream call
  });
  it("a 404 (our bad request) does not trip it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 404 })));
    for (let i = 0; i < 6; i++) await expect(fetchJson("https://ok.example.com/x", z.object({}), { source: "t" })).rejects.toThrow();
    expect(circuitState("ok.example.com")).toBe("closed");
  });
  it("rejects responses of the wrong shape instead of passing junk on", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ weird: true })));
    await expect(fetchJson("https://shape.example.com/x", z.object({ data: z.array(z.number()) }), { source: "t" })).rejects.toThrow(/unexpected shape/);
  });
});
