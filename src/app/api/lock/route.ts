import { clearSessionCookie, destroySession } from "@/lib/auth";
import { json, withSession } from "@/lib/http";

export async function POST(request: Request) {
  return withSession(request, { mutate: true }, async () => {
    await destroySession(request);
    return json({ ok: true }, 200, { "Set-Cookie": clearSessionCookie(request) });
  });
}
