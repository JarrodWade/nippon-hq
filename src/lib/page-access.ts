import { redirect } from "next/navigation";
import { getPageSession, readPageAccess } from "./auth";
import { getProfileBySub } from "./profile";
import { safeNextPath } from "./safe-next";

export async function requireReadyPage(nextPath = "/"): Promise<void> {
  const next = safeNextPath(nextPath);
  const access = await readPageAccess();
  if (access.status === "signed-out") redirect(`/unlock?next=${encodeURIComponent(next)}`);
  if (access.status === "closed") redirect("/closed");
  const session = await getPageSession();
  if (!session?.member) redirect(`/setup?next=${encodeURIComponent(next)}`);
}

export async function setupRedirectIfNeeded(nextPath = "/"): Promise<void> {
  const next = safeNextPath(nextPath);
  const access = await readPageAccess();
  if (access.status === "signed-out") redirect(`/unlock?next=${encodeURIComponent(next)}`);
  if (access.status === "closed") redirect("/closed");
  const profile = await getProfileBySub(access.person.sub, access.person.email);
  if (profile?.ready) redirect(next);
}
