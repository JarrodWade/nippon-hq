import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getPageSession } from "@/lib/auth";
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
  await requireReadyPage(`/trips/${tripId}`);
  const session = await getPageSession();
  if (!session?.member) redirect("/");
  const membership = await getTripMembership(tripId, session.member.id);
  if (!membership) {
    redirect("/");
  }
  return (
    <TripProvider key={tripId}>
      <TripShell>{children}</TripShell>
    </TripProvider>
  );
}
