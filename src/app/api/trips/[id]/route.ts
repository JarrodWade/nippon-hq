import { error, json, withSession } from "@/lib/http";
import { getTripMembership, listTripMembers, removeTripMember } from "@/lib/trips";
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

const removeSchema = z.object({ userId: z.string().min(1) });

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withSession(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Locked", 401);
    const { id } = await ctx.params;
    const membership = await getTripMembership(id, session.member.id);
    if (!membership || membership.role !== "owner") return error("Only the owner can remove someone", 403);
    const parsed = removeSchema.safeParse(await readJson(request));
    if (!parsed.success) return error("Pick a person", 400);
    await removeTripMember(id, parsed.data.userId);
    return json({ ok: true });
  });
}
