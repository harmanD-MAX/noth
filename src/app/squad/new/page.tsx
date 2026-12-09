import type { Metadata } from "next";
import { SquadBuilder, type GroupPrefill } from "@/features/social/SquadBuilder";

export const metadata: Metadata = { title: "Group trip" };

/** The group planner. Prefilled when you come from "Group" in the new-trip flow. */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  const pick = (k: keyof GroupPrefill) => (typeof q[k] === "string" && (q[k] as string).length < 2000 ? (q[k] as string) : undefined);
  return <SquadBuilder prefill={{ p: pick("p"), sd: pick("sd"), ed: pick("ed"), n: pick("n"), pace: pick("pace"), budget: pick("budget"), vibe: pick("vibe") }} />;
}
