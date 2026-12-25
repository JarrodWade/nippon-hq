import { redirect } from "next/navigation";
import { getPagePerson, getPageSession } from "@/lib/auth";
import { UnlockView } from "@/components/UnlockView";

export const dynamic = "force-dynamic";

export default async function UnlockPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;
  const nextPath = params.next && params.next.startsWith("/") ? params.next : "/";
  const person = await getPagePerson();
  if (person) {
    const session = await getPageSession();
    redirect(session?.member ? nextPath : `/setup?next=${encodeURIComponent(nextPath)}`);
  }
  return <UnlockView nextPath={nextPath} />;
}
