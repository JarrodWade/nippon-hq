import { json, withSession } from "@/lib/http";
import { stubBootstrap } from "@/lib/stub";

export async function GET(request: Request) {
  return withSession(request, {}, async (session) => {
    return json({ ...stubBootstrap, me: session.member });
  });
}
