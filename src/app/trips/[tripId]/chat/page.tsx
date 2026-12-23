import { redirect } from "next/navigation";
import { getPageSession } from "@/lib/auth";
import { ChatView } from "@/components/ChatView";

export const dynamic = "force-dynamic";

export default async function ChatPage() {
  if (!(await getPageSession())) {
    redirect("/unlock");
  }
  return <ChatView />;
}
