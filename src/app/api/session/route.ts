import { json, withSession } from "@/lib/http";
import { claimWindowOpen } from "@/lib/users";
import { passwordConfigured } from "@/lib/auth";

export async function GET(request: Request) {
  return withSession(request, {}, async (session) => {
    return json({
      me: session.member,
      claimOpen: passwordConfigured() && (await claimWindowOpen()),
    });
  });
}
