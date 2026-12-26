import { json, withSession } from "@/lib/http";

export async function GET(request: Request) {
  return withSession(request, {}, async (session) => {
    return json({
      me: session.member,
    });
  });
}
