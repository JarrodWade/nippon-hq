import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { TripProvider } from "@/components/TripProvider";
import { TripShell } from "@/components/TripShell";
import { requireReadyPage } from "@/lib/page-access";
import { getTripMembership } from "@/lib/trips";

export const dynamic = "force-dynamic";

export default async function TripLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ tripId: string }>;
}) {
  const { tripId } = await params;
  const member = await requireReadyPage(`/trips/${tripId}`);
  const membership = await getTripMembership(tripId, member.id);
  if (!membership) {
    redirect("/");
  }
  return (
    <TripProvider key={tripId}>
      <TripShell>{children}</TripShell>
    </TripProvider>
  );
}
