import { VisitJapanView } from "@/components/VisitJapanView";
import { requireReadyPage } from "@/lib/page-access";

export const dynamic = "force-dynamic";

export default async function EntryPage() {
  await requireReadyPage("/");
  return <VisitJapanView />;
}
