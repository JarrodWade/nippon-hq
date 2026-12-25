import { redirect } from "next/navigation";
import { getPagePerson, getPageSession } from "./auth";
import { getProfileBySub } from "./profile";

export async function requireReadyPage(nextPath = "/"): Promise<void> {
  const person = await getPagePerson();
  if (!person) redirect(`/unlock?next=${encodeURIComponent(nextPath)}`);
  const session = await getPageSession();
  if (!session?.member) redirect(`/setup?next=${encodeURIComponent(nextPath)}`);
}

export async function setupRedirectIfNeeded(nextPath = "/"): Promise<void> {
  const person = await getPagePerson();
  if (!person) redirect("/unlock");
  const profile = await getProfileBySub(person.sub);
  if (profile?.ready) redirect(nextPath.startsWith("/") ? nextPath : "/");
}
