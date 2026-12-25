import { redirect } from "next/navigation";
import { getPageSession, readPageAccess } from "./auth";
import { getProfileBySub } from "./profile";

export async function requireReadyPage(nextPath = "/"): Promise<void> {
  const access = await readPageAccess();
  if (access.status === "signed-out") redirect(`/unlock?next=${encodeURIComponent(nextPath)}`);
  if (access.status === "closed") redirect("/closed");
  const session = await getPageSession();
  if (!session?.member) redirect(`/setup?next=${encodeURIComponent(nextPath)}`);
}

export async function setupRedirectIfNeeded(nextPath = "/"): Promise<void> {
  const access = await readPageAccess();
  if (access.status === "signed-out") redirect("/unlock");
  if (access.status === "closed") redirect("/closed");
  const profile = await getProfileBySub(access.person.sub);
  if (profile?.ready) redirect(nextPath.startsWith("/") ? nextPath : "/");
}
