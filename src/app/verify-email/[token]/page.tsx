import { redirect } from "next/navigation";
import { VerifyEmailView } from "@/components/VerifyEmailView";
import { readPageAccess } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function VerifyEmailPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const access = await readPageAccess();
  if (access.status === "closed") redirect("/closed");
  if (access.status === "signed-out") {
    redirect(`/unlock?next=${encodeURIComponent(`/verify-email/${encodeURIComponent(token)}`)}`);
  }
  return <VerifyEmailView token={token} />;
}
