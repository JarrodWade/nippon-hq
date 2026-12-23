import { error, json, withSession } from "@/lib/http";
import { acceptInvite, readInvite } from "@/lib/invites";

export async function GET(_request: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const invite = await readInvite(token);
  if (!invite) return error("This invite is no longer valid", 404);
  return json({ invite });
}

export async function POST(request: Request, ctx: { params: Promise<{ token: string }> }) {
  return withSession(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Locked", 401);
    const { token } = await ctx.params;
    return json(await acceptInvite(token, session.member));
  });
}
