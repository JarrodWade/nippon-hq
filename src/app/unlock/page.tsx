import { redirect } from "next/navigation";
import { UnlockView } from "@/components/UnlockView";
import { getPageSession, readPageAccess } from "@/lib/auth";
import { clerkConfigured } from "@/lib/clerk-keys";

export const dynamic = "force-dynamic";

export default async function UnlockPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; __clerk_ticket?: string }>;
}) {
  const params = await searchParams;
  const nextPath = params.next && params.next.startsWith("/") ? params.next : "/";
  const access = await readPageAccess();
  if (access.status === "closed") redirect("/closed");
  if (access.status === "ok") {
    const session = await getPageSession();
    redirect(session?.member ? nextPath : `/setup?next=${encodeURIComponent(nextPath)}`);
  }
  return (
    <UnlockView
      nextPath={nextPath}
      clerkReady={clerkConfigured()}
      ticket={params.__clerk_ticket ?? ""}
    />
  );
}
