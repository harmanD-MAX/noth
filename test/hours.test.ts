import { describe, expect, it } from "vitest";
import { weekFrom } from "@/features/data/server/hours";

describe("opening hours → weekly schedule", () => {
  it("daily hours", () => {
    expect(weekFrom("Mo-Su 09:00-17:00")).toEqual(Array(7).fill([540, 1020]));
  });
  it("closed Mondays", () => {
    const w = weekFrom("Tu-Su 10:00-18:00; Mo off")!;
    expect(w[0]).toBeNull();
    expect(w[1]).toEqual([600, 1080]);
  });
  it("open 24/7", () => {
    expect(weekFrom("24/7")![3]).toEqual([0, 1440]);
  });
  it("split hours keep the longest open window instead of spanning midday closure", () => {
    const w = weekFrom("Mo-Su 09:00-12:00, 14:00-18:00")!;
    expect(w[0]).toEqual([840, 1080]);
  });
  it("garbage rule → null, not a crash", () => {
    expect(weekFrom("ask the guard")).toBeNull();
    expect(weekFrom("")).toBeNull();
  });
});
