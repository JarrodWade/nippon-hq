import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { getPageSession } from "@/lib/auth";
import { TripProvider } from "@/components/TripProvider";
import { TripShell } from "@/components/TripShell";
import { getTripMembership } from "@/lib/trips";

export const dynamic = "force-dynamic";

export default async function TripLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ tripId: string }>;
}) {
  const session = await getPageSession();
  if (!session?.member) {
    redirect("/unlock");
  }
  const { tripId } = await params;
  const membership = await getTripMembership(tripId, session.member.id);
  if (!membership) {
    redirect("/");
  }
  return (
    <TripProvider>
      <TripShell>{children}</TripShell>
    </TripProvider>
  );
}
