import { redirect } from "next/navigation";
import { getPageSession, passwordConfigured, unlockIsPin } from "@/lib/auth";
import { UnlockView } from "@/components/UnlockView";

export const dynamic = "force-dynamic";

export default async function UnlockPage() {
  const session = await getPageSession();
  if (session) {
    redirect("/");
  }
  return <UnlockView configured={passwordConfigured()} pin={unlockIsPin()} />;
}
