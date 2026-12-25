import { SignOutView } from "@/components/SignOutView";
import { clerkConfigured } from "@/lib/clerk-keys";

export const dynamic = "force-dynamic";

export default function SignOutPage() {
  return <SignOutView clerkReady={clerkConfigured()} />;
}
