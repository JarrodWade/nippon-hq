import { Suspense } from "react";
import { TripView } from "@/components/TripView";
import { requireReadyPage } from "@/lib/page-access";

export const dynamic = "force-dynamic";

export default async function TripHomePage() {
  await requireReadyPage("/");
  return (
    <Suspense fallback={<main className="flex-1 safe-x pt-4 pb-10" />}>
      <TripView />
    </Suspense>
  );
}
