import { ChatView } from "@/components/ChatView";
import { requireReadyPage } from "@/lib/page-access";

export const dynamic = "force-dynamic";

export default async function ChatPage() {
  await requireReadyPage("/");
  return <ChatView />;
}
