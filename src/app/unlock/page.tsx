import { redirect } from "next/navigation";
import { getPageSession, groupSecretIsPin, passwordConfigured } from "@/lib/auth";
import { UnlockView } from "@/components/UnlockView";
import { claimWindowOpen } from "@/lib/users";

export const dynamic = "force-dynamic";

export default async function UnlockPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const session = await getPageSession();
  const params = await searchParams;
  const nextPath = params.next && params.next.startsWith("/") ? params.next : "/";
  if (session) {
    redirect(nextPath);
  }
  return (
    <UnlockView
      claimOpen={passwordConfigured() && (await claimWindowOpen())}
      groupPin={groupSecretIsPin()}
      nextPath={nextPath}
    />
  );
}
