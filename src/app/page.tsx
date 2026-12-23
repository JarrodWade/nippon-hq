import { redirect } from "next/navigation";
import { getPageSession } from "@/lib/auth";
import { TripListView } from "@/components/TripListView";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  if (!(await getPageSession())) {
    redirect("/unlock");
  }
  return <TripListView />;
}
