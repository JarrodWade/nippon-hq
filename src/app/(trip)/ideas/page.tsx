import { redirect } from "next/navigation";
import { getPageSession } from "@/lib/auth";
import { IdeasView } from "@/components/IdeasView";

export const dynamic = "force-dynamic";

export default async function IdeasPage() {
  if (!(await getPageSession())) {
    redirect("/unlock");
  }
  return <IdeasView />;
}
