import type { Metadata } from "next";
import { MyTrips } from "@/features/trips/components/MyTrips";

export const metadata: Metadata = { title: "My trips" };

export default function Page() {
  return <MyTrips />;
}
