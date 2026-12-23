import { redirect } from "next/navigation";
import { getPageSession } from "@/lib/auth";
import { ExpensesView } from "@/components/ExpensesView";

export const dynamic = "force-dynamic";

export default async function ExpensesPage() {
  if (!(await getPageSession())) {
    redirect("/unlock");
  }
  return <ExpensesView />;
}
