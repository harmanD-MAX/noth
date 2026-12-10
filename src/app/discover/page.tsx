import type { Metadata } from "next";
import { DiscoverFlow } from "@/features/discover/DiscoverFlow";

export const metadata: Metadata = { title: "No idea where?" };

export default function Page() {
  return <DiscoverFlow />;
}
