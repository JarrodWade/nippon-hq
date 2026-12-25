import { ProfileView } from "@/components/ProfileView";
import { requireReadyPage } from "@/lib/page-access";

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  await requireReadyPage("/profile");
  return <ProfileView />;
}
