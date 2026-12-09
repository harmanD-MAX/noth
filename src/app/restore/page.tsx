import type { Metadata } from "next";
import { RestoreForm } from "@/features/backup/RestoreForm";

export const metadata: Metadata = { title: "Restore trips", robots: { index: false } };

export default function Page() {
  return <RestoreForm />;
}
