import { FlightsView } from "@/components/FlightsView";
import { requireReadyPage } from "@/lib/page-access";

export const dynamic = "force-dynamic";

export default async function FlightsPage() {
  await requireReadyPage("/");
  return <FlightsView />;
}
