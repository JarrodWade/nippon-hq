import { TrainsView } from "@/components/TrainsView";
import { requireReadyPage } from "@/lib/page-access";

export const dynamic = "force-dynamic";

export default async function TrainsPage() {
  await requireReadyPage("/");
  return <TrainsView />;
}
