import { redirect } from "next/navigation";
import { getPageSession } from "@/lib/auth";
import { StaysView } from "@/components/StaysView";

export const dynamic = "force-dynamic";

export default async function StaysPage() {
  if (!(await getPageSession())) {
    redirect("/unlock");
  }
  return <StaysView />;
}
