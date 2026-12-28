import { changeFriends, friendInbox, friendRequest, friendsFor } from "@/lib/friends";
import { error, json, readJson, withSession } from "@/lib/http";

export async function GET(request: Request) {
  return withSession(request, {}, async ({ member }) => {
    if (!member) return error("Locked", 401);
    const params = new URL(request.url).searchParams;
    return json(params.has("inbox")
      ? { invitations: await friendInbox(member.id) }
      : await friendsFor(member.id, params.get("trip")));
  });
}

export async function POST(request: Request) {
  return withSession(request, { mutate: true }, async ({ member }) => {
    if (!member) return error("Locked", 401);
    const parsed = friendRequest.safeParse(await readJson(request, 1024));
    if (!parsed.success) return error("Check the invitation details.", 400);
    return json(await changeFriends(member.id, parsed.data));
  });
}
