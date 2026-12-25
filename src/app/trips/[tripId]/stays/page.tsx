import { StaysView } from "@/components/StaysView";
import { requireReadyPage } from "@/lib/page-access";

export const dynamic = "force-dynamic";

export default async function StaysPage() {
  await requireReadyPage("/");
  return <StaysView />;
}
