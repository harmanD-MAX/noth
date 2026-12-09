import { describe, expect, it } from "vitest";
import { bestDates, isoPlus, windowDays } from "@/features/social/availability";

const days = (from: string, to: string) => windowDays(from, to);

describe("group availability → earliest dates for everyone", () => {
  it("no answers yet → earliest possible dates", () => {
    expect(bestDates("2027-01-01", "2027-01-30", 3, [])).toMatchObject({ startDate: "2027-01-01", endDate: "2027-01-04", free: 0, of: 0 });
  });
  it("picks the earliest stretch where everyone is free", () => {
    const a = days("2027-01-10", "2027-01-20");
    const b = [...days("2027-01-12", "2027-01-14"), ...days("2027-01-18", "2027-01-25")];
    const c = days("2027-01-15", "2027-01-25");
    expect(bestDates("2027-01-01", "2027-01-30", 2, [a, b, c])).toMatchObject({ startDate: "2027-01-18", endDate: "2027-01-20", free: 3, of: 3 });
  });
  it("if no stretch works for all, the earliest one most people can make", () => {
    const a = days("2027-01-01", "2027-01-05");
    const b = days("2027-01-20", "2027-01-25");
    const r = bestDates("2027-01-01", "2027-01-30", 2, [a, b, days("2027-01-02", "2027-01-04")]);
    expect(r.free).toBe(2);
    expect(r.startDate).toBe("2027-01-02");
  });
  it("trip longer than the window → still returns valid dates", () => {
    const r = bestDates("2027-01-01", "2027-01-07", 10, [days("2027-01-01", "2027-01-07")]);
    expect(r.startDate).toBe("2027-01-01");
    expect(r.endDate).toBe(isoPlus("2027-01-01", 10));
  });
  it("handles month and year boundaries", () => {
    expect(isoPlus("2026-12-30", 3)).toBe("2027-01-02");
    expect(windowDays("2028-02-27", "2028-03-01")).toEqual(["2028-02-27", "2028-02-28", "2028-02-29", "2028-03-01"]);
  });
});
