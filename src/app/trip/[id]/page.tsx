import { Suspense } from "react";
import { notFound } from "next/navigation";
import { TripHub } from "@/features/trips/components/TripHub";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-z0-9]{8,32}$/.test(id)) notFound();
  return (
    <Suspense>
      <TripHub id={id} />
    </Suspense>
  );
}
