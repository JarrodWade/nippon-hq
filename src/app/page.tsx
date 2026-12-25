import { TripListView } from "@/components/TripListView";
import { requireReadyPage } from "@/lib/page-access";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  await requireReadyPage("/");
  return <TripListView />;
}
