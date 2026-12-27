import { redirect } from "next/navigation";
import { readPageAccess } from "./auth";
import { safeNextPath } from "./safe-next";

export async function requireReadyPage(nextPath = "/") {
  const next = safeNextPath(nextPath);
  const access = await readPageAccess();
  if (access.status === "signed-out") redirect(`/unlock?next=${encodeURIComponent(next)}`);
  if (access.status === "closed") redirect("/closed");
  if (!access.member) redirect(`/setup?next=${encodeURIComponent(next)}`);
  return access.member;
}

export async function setupRedirectIfNeeded(nextPath = "/"): Promise<void> {
  const next = safeNextPath(nextPath);
  const access = await readPageAccess();
  if (access.status === "signed-out") redirect(`/unlock?next=${encodeURIComponent(next)}`);
  if (access.status === "closed") redirect("/closed");
  if (access.member) redirect(next);
}
