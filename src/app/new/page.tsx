import type { Metadata } from "next";
import { CreateTripFlow } from "@/features/create-trip/CreateTripFlow";

export const metadata: Metadata = { title: "New trip" };

export default async function Page({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const { p } = await searchParams;
  return <CreateTripFlow encodedPlace={typeof p === "string" && p.length < 2000 ? p : undefined} />;
}
