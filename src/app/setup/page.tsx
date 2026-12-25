import { redirect } from "next/navigation";
import { ProfileSetupView } from "@/components/ProfileSetupView";
import { setupRedirectIfNeeded } from "@/lib/page-access";
import { safeNextPath } from "@/lib/safe-next";

export const dynamic = "force-dynamic";

export default async function SetupPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;
  const nextPath = safeNextPath(params.next);
  if (params.next && params.next !== nextPath) {
    redirect(`/setup?next=${encodeURIComponent(nextPath)}`);
  }
  await setupRedirectIfNeeded(nextPath);
  return <ProfileSetupView nextPath={nextPath} />;
}
