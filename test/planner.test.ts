import { describe, expect, it } from "vitest";
import { buildPlan, rankStays, topPicks } from "@/features/planner/engine";
import { food, hotel, poi } from "./fixtures";

const prefs = { pace: 3, budget: 2, vibe: 50 };
const center = { lat: 52.37, lng: 4.89 };
const sightsOf = (d: { stops: Array<{ slot: string; poi: { id: string } }> }) => d.stops.filter((s) => s.slot === "sight").map((s) => s.poi.id);

describe("buildPlan — edge cases", () => {
  it("returns exactly one day per trip day, even with zero places", () => {
    const plan = buildPlan({ sights: [], food: [], days: 4, prefs, center });
    expect(plan).toHaveLength(4);
    expect(plan.every((d) => sightsOf(d).length === 0)).toBe(true);
  });

  it("handles a 1-day trip and never schedules a sight twice", () => {
    const sights = Array.from({ length: 30 }, () => poi());
    const plan = buildPlan({ sights, food: [food(), food()], days: 1, prefs, center });
    const ids = plan.flatMap(sightsOf);
    expect(plan).toHaveLength(1);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("does not leave days empty when there are enough sights (Delhi bug)", () => {
    const sights = Array.from({ length: 25 }, () => poi());
    const plan = buildPlan({ sights, food: [], days: 5, prefs, center });
    expect(plan.every((d) => sightsOf(d).length > 0)).toBe(true);
  });

  it("keeps every stop inside daylight (ends by ~18:30 + one stop)", () => {
    const plan = buildPlan({ sights: Array.from({ length: 40 }, () => poi()), food: [], days: 3, prefs: { ...prefs, pace: 5 }, center });
    for (const d of plan) for (const s of d.stops.filter((x) => x.slot === "sight")) expect(s.at).toBeLessThan(20 * 60);
  });

  it("starts day 1 at the airport and checks into the hotel", () => {
    const plan = buildPlan({
      sights: [poi(), poi(), poi()],
      food: [],
      days: 2,
      prefs,
      center,
      arrival: { id: "AMS", name: "Schiphol", lat: 52.31, lng: 4.76 },
      stay: { id: "h1", name: "Hotel", lat: 52.37, lng: 4.89 },
    });
    expect(plan[0]!.stops[0]!.slot).toBe("arrive");
    expect(plan[0]!.stops[1]!.slot).toBe("hotel");
  });

  it("respects your edits: order, own place, start time; other days don't repeat pinned stops", () => {
    const sights = Array.from({ length: 12 }, () => poi());
    const auto = buildPlan({ sights, food: [], days: 3, prefs, center });
    const day1 = sightsOf(auto[1]!);
    const reversed = [...day1].reverse();
    const plan = buildPlan({
      sights,
      food: [],
      days: 3,
      prefs,
      center,
      edits: { days: { "1": [...reversed, "custom:abcd1234"] }, custom: [{ id: "custom:abcd1234", name: "My café", lat: 52.37, lng: 4.9 }], start: { "1": 600 } },
    });
    expect(sightsOf(plan[1]!)).toEqual([...reversed, "custom:abcd1234"]);
    expect(plan[1]!.stops.find((s) => s.slot === "sight")!.at).toBeGreaterThanOrEqual(600);
    const others = [...sightsOf(plan[0]!), ...sightsOf(plan[2]!)];
    for (const id of reversed) expect(others).not.toContain(id);
  });

  it("ignores edits that point at places that no longer exist", () => {
    const plan = buildPlan({ sights: [poi()], food: [], days: 2, prefs, center, edits: { days: { "0": ["wd:gone"] } } });
    expect(sightsOf(plan[0]!)).toEqual([]);
  });

  it("never sends you to a sight on a day it is closed", () => {
    // 2027-01-04 is a Monday. Closed on Mondays, open the rest of the week.
    const closedMonday = poi({ id: "wd:museum", week: [null, [600, 1080], [600, 1080], [600, 1080], [600, 1080], [600, 1080], [600, 1080]] });
    const sights = [closedMonday, ...Array.from({ length: 4 }, () => poi())];
    const plan = buildPlan({ sights, food: [], days: 2, prefs, center, startDate: "2027-01-04" });
    expect(sightsOf(plan[0]!)).not.toContain("wd:museum");
  });

  it("swaps a closed-day sight with another day instead of dropping it when all days are full", () => {
    const closedMonday = poi({ id: "wd:museum", week: [null, [600, 1080], [600, 1080], [600, 1080], [600, 1080], [600, 1080], [600, 1080]] });
    const sights = [closedMonday, ...Array.from({ length: 5 }, () => poi())];
    // pace 2 = 3 stops/day, 2 days = 6 sights total (all days full)
    const plan = buildPlan({ sights, food: [], days: 2, prefs: { ...prefs, pace: 2 }, center, startDate: "2027-01-04" });
    expect(sightsOf(plan[0]!)).not.toContain("wd:museum");
    expect(sightsOf(plan[1]!)).toContain("wd:museum");
  });

  it("waits for opening time instead of arriving before it opens", () => {
    const late = poi({ id: "wd:late", week: Array(7).fill([780, 1080]) as Array<[number, number]> }); // 13:00–18:00
    const plan = buildPlan({ sights: [late], food: [], days: 1, prefs, center, startDate: "2027-01-04" });
    const stop = plan[0]!.stops.find((s) => s.poi.id === "wd:late");
    if (stop) expect(stop.at).toBeGreaterThanOrEqual(780);
  });

  it("skips food places closed at mealtime when hours are known", () => {
    const closedMon = food({ id: "osm:closed", week: [null, [600, 1320], [600, 1320], [600, 1320], [600, 1320], [600, 1320], [600, 1320]] });
    const openMon = food({ id: "osm:open", week: Array(7).fill([600, 1320]) as Array<[number, number]> });
    const plan = buildPlan({
      sights: Array.from({ length: 4 }, () => poi()),
      food: [closedMon, openMon],
      days: 1,
      prefs,
      center,
      startDate: "2027-01-04", // Monday
    });
    const meals = plan[0]!.stops.filter((s) => s.slot === "lunch" || s.slot === "dinner").map((s) => s.poi.id);
    expect(meals).not.toContain("osm:closed");
    expect(meals).toContain("osm:open");
  });

  it("respects final-day departure cutoff", () => {
    const plan = buildPlan({
      sights: Array.from({ length: 6 }, () => poi()),
      food: [food()],
      days: 1,
      prefs: { ...prefs, pace: 5 },
      center,
      departAtMin: 14 * 60,
    });
    const sights = plan[0]!.stops.filter((s) => s.slot === "sight");
    for (const s of sights) expect(s.at).toBeLessThanOrEqual(12 * 60);
  });

  it("region mode with no sights does not crash", () => {
    expect(() => buildPlan({ sights: [], food: [], days: 3, prefs, center, region: true })).not.toThrow();
  });
});

describe("rankStays / topPicks — budget bands", () => {
  const plan = buildPlan({ sights: Array.from({ length: 6 }, () => poi()), food: [], days: 2, prefs, center });
  const hotels = [hotel("1", 40), hotel("2", 60), hotel("3", 90), hotel("4", 140), hotel("5", 220), hotel("6", 400), hotel("7")];

  it("shoestring picks come from the cheapest band", () => {
    const picks = topPicks(rankStays(hotels, plan, 3, 1));
    expect(picks[0]!.best!.perNightUsd).toBeLessThanOrEqual(90);
  });
  it("luxe picks come from the top band", () => {
    const picks = topPicks(rankStays(hotels, plan, 3, 4));
    expect(picks[0]!.best!.perNightUsd).toBeGreaterThanOrEqual(140);
  });
  it("totals multiply by nights and rooms (including taxes when known)", () => {
    const r = rankStays([hotel("x", 100)], plan, 4, 2, 2)[0]!;
    expect(r.totalUsd).toBe(800);
    const taxed = hotel("t", 100, { rates: [{ code: "BookingCom", name: "Booking.com", perNightUsd: 100, taxUsd: 25 }] });
    expect(rankStays([taxed], plan, 4, 2, 1)[0]!.totalUsd).toBe(500);
  });
  it("with no prices at all, still returns picks (unpriced)", () => {
    expect(topPicks(rankStays([hotel("a"), hotel("b")], plan, 2, 2))).toHaveLength(2);
  });
  it("empty hotel list is fine", () => {
    expect(topPicks(rankStays([], plan, 2, 2))).toEqual([]);
  });
});
