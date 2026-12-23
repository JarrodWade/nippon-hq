import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { getPageSession } from "@/lib/auth";
import { TripProvider } from "@/components/TripProvider";
import { TripShell } from "@/components/TripShell";

export const dynamic = "force-dynamic";

export default async function TripLayout({ children }: { children: ReactNode }) {
  const session = await getPageSession();
  if (!session) {
    redirect("/unlock");
  }
  return (
    <TripProvider>
      <TripShell>{children}</TripShell>
    </TripProvider>
  );
}
