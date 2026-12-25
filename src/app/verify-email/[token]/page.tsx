import { VerifyEmailView } from "@/components/VerifyEmailView";

export const dynamic = "force-dynamic";

export default async function VerifyEmailPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <VerifyEmailView token={token} />;
}
