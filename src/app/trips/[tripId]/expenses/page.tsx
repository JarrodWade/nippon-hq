import { ExpensesView } from "@/components/ExpensesView";
import { requireReadyPage } from "@/lib/page-access";

export const dynamic = "force-dynamic";

export default async function ExpensesPage() {
  await requireReadyPage("/");
  return <ExpensesView />;
}
