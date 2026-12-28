import { VerifyEmailView } from "@/components/VerifyEmailView";
import { requireReadyPage } from "@/lib/page-access";

export const dynamic = "force-dynamic";

export default async function VerifyEmailPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  await requireReadyPage(`/verify-email/${encodeURIComponent(token)}`);
  return <VerifyEmailView token={token} />;
}
