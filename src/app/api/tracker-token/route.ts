import { z } from "zod";
import { error, json, readJson, withTrip } from "@/lib/http";
import {
  claimLegacyToken,
  clearMemberNotesToken,
  memberHasNotesToken,
  normalizeNotesToken,
  saveMemberNotesToken,
} from "@/lib/notes-tokens";

const saveSchema = z.object({ token: z.string().max(200) });

export async function GET(request: Request) {
  return withTrip(request, {}, async (session) => {
    if (!session.member) return json({ saved: false });
    return json({ saved: await memberHasNotesToken(session.member.id) });
  });
}

export async function PUT(request: Request) {
  return withTrip(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Pick a display name first", 400);
    const body = await readJson(request, 1_000);
    if (z.strictObject({ useSaved: z.literal(true) }).safeParse(body).success) {
      await claimLegacyToken();
      return json({ saved: true });
    }
    const parsed = saveSchema.safeParse(body);
    if (!parsed.success) return error("Paste a payment tracker token", 400);
    const token = normalizeNotesToken(parsed.data.token);
    if (!token) return error("That does not look like a payment tracker token", 400);
    await saveMemberNotesToken(session.member.id, token);
    return json({ saved: true });
  });
}

export async function DELETE(request: Request) {
  return withTrip(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Pick a display name first", 400);
    await clearMemberNotesToken(session.member.id);
    return json({ saved: false });
  });
}
