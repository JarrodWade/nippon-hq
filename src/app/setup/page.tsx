import { ProfileSetupView } from "@/components/ProfileSetupView";
import { setupRedirectIfNeeded } from "@/lib/page-access";

export const dynamic = "force-dynamic";

export default async function SetupPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;
  const nextPath = params.next && params.next.startsWith("/") ? params.next : "/";
  await setupRedirectIfNeeded(nextPath);
  return <ProfileSetupView nextPath={nextPath} />;
}
