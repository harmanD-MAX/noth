import type { Metadata } from "next";
import { CreateTripFlow, type TripPrefill } from "@/features/create-trip/CreateTripFlow";

export const metadata: Metadata = { title: "New trip" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  const s = (k: string, max = 200) => (typeof q[k] === "string" && (q[k] as string).length < max ? (q[k] as string) : undefined);
  const prefill: TripPrefill = { sd: s("sd"), ed: s("ed"), reach: s("reach"), home: s("home"), hn: s("hn"), ap: s("ap", 300) };
  return <CreateTripFlow encodedPlace={s("p", 2000)} prefill={prefill} />;
}
