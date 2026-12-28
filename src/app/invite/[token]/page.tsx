import { requireReadyPage } from "@/lib/page-access";
import { InviteView } from "@/components/InviteView";

export const dynamic = "force-dynamic";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  await requireReadyPage(`/invite/${encodeURIComponent(token)}`);
  return <InviteView token={token} />;
}
