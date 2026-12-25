import { error, handleError, json, readJson } from "@/lib/http";
import { assertSameSite } from "@/lib/auth";
import { confirmUserEmail } from "@/lib/users";

export async function POST(request: Request) {
  try {
    assertSameSite(request);
    const body = (await readJson(request, 2048)) as { token?: unknown };
    const token = typeof body.token === "string" ? body.token : "";
    if (!token.trim()) return error("That confirmation link is not valid", 400);
    const email = await confirmUserEmail(token);
    return json({ ok: true, email });
  } catch (err) {
    return handleError(err);
  }
}
