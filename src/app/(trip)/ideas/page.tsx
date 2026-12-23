import { redirect } from "next/navigation";
import { getPageSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function IdeasPage() {
  if (!(await getPageSession())) {
    redirect("/unlock");
  }
  redirect("/");
}
