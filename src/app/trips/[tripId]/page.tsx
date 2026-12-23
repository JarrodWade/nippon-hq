import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getPageSession } from "@/lib/auth";
import { TripView } from "@/components/TripView";

export const dynamic = "force-dynamic";

export default async function TripHomePage() {
  if (!(await getPageSession())) {
    redirect("/unlock");
  }
  return (
    <Suspense fallback={<main className="flex-1 safe-x pt-4 pb-10" />}>
      <TripView />
    </Suspense>
  );
}
