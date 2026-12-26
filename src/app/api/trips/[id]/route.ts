import { error, json, withSession } from "@/lib/http";
import { deleteTrip, getTripMembership, listTripMembers, removeTripMember } from "@/lib/trips";
import { readJson } from "@/lib/http";
import { z } from "zod";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withSession(request, {}, async (session) => {
    if (!session.member) return error("Locked", 401);
    const { id } = await ctx.params;
    const membership = await getTripMembership(id, session.member.id);
    if (!membership) return error("Trip not found", 404);
    return json({ members: await listTripMembers(id), role: membership.role, me: session.member });
  });
}

const deleteBodySchema = z.union([
  z.object({ userId: z.string().min(1) }),
  z.object({ deleteTrip: z.literal(true) }),
]);

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withSession(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Locked", 401);
    const { id } = await ctx.params;
    const membership = await getTripMembership(id, session.member.id);
    const parsed = deleteBodySchema.safeParse(await readJson(request));
    if (!parsed.success) return error("Pick a person", 400);
    if ("deleteTrip" in parsed.data) {
      if (!membership) return error("Trip not found", 404);
      if (membership.role !== "owner") return error("Only the owner can delete a trip", 403);
      await deleteTrip(id, session.member.id);
      return json({ ok: true, deletedTripId: id });
    }
    if (!membership || membership.role !== "owner") return error("Only the owner can remove someone", 403);
    await removeTripMember(id, parsed.data.userId);
    return json({ ok: true });
  });
}
