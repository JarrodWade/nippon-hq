import { publicAppOrigin } from "@/lib/app-origin";
import { error, json, readJson, withSession } from "@/lib/http";
import { createInvite, createPinReset, listInvites, revokeInvite } from "@/lib/invites";
import { getTripMembership } from "@/lib/trips";
import { z } from "zod";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withSession(request, {}, async (session) => {
    if (!session.member) return error("Locked", 401);
    const { id } = await ctx.params;
    return json({ invites: await listInvites(id, session.member.id) });
  });
}

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withSession(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Locked", 401);
    const { id } = await ctx.params;
    const invite = await createInvite(id, session.member);
    const origin = publicAppOrigin(request);
    return json({ ...invite, url: `${origin}/invite/${invite.token}` });
  });
}

const revokeSchema = z.object({ inviteId: z.string().min(1) });

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withSession(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Locked", 401);
    const { id } = await ctx.params;
    const parsed = revokeSchema.safeParse(await readJson(request));
    if (!parsed.success) return error("Invite is required", 400);
    await revokeInvite(id, parsed.data.inviteId, session.member.id);
    return json({ ok: true });
  });
}

const resetSchema = z.object({ userId: z.string().min(1) });

export async function PUT(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withSession(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Locked", 401);
    const { id } = await ctx.params;
    const membership = await getTripMembership(id, session.member.id);
    if (!membership || membership.role !== "owner") return error("Only the owner can reset a PIN", 403);
    const parsed = resetSchema.safeParse(await readJson(request));
    if (!parsed.success) return error("Pick a person", 400);
    const reset = await createPinReset(id, session.member, parsed.data.userId);
    const origin = publicAppOrigin(request);
    return json({ ...reset, url: `${origin}/reset/${reset.token}` });
  });
}
