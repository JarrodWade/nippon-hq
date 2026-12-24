import { redirect } from "next/navigation";
import { getPageSession } from "@/lib/auth";
import { TrainsView } from "@/components/TrainsView";

export const dynamic = "force-dynamic";

export default async function TrainsPage() {
  if (!(await getPageSession())) {
    redirect("/unlock");
  }
  return <TrainsView />;
}
