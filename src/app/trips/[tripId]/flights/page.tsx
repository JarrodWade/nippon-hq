import { redirect } from "next/navigation";
import { getPageSession } from "@/lib/auth";
import { FlightsView } from "@/components/FlightsView";

export const dynamic = "force-dynamic";

export default async function FlightsPage() {
  if (!(await getPageSession())) {
    redirect("/unlock");
  }
  return <FlightsView />;
}
