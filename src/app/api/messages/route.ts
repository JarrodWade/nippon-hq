import { after } from "next/server";
import { listTripMemory } from "@/lib/chat-memory";
import { finishAssistantReply } from "@/lib/chat-reply";
import { coordinatesSchema, messageTextSchema } from "@/lib/contract";
import { resolveTimeZone } from "@/lib/dates";
import { error, json, withTrip } from "@/lib/http";
import { assertImage } from "@/lib/photos";
import {
  chatReplyPending,
  hasArchiveMessages,
  insertMessage,
  latestMessage,
  listArchiveMessages,
  listMembers,
  listMessages,
  saveImage,
} from "@/lib/store";
import { currentTrip, runWithTrip } from "@/lib/trip-context";

/** Assistant turns can take a while; keep the invocation alive after the POST returns. */
export const maxDuration = 300;

async function chatPayload(afterId: string | null) {
  const messages = await listMessages(afterId);
  const latest = afterId ? await latestMessage() : (messages[messages.length - 1] ?? null);
  return {
    messages,
    pending: chatReplyPending(latest),
    memory: await listTripMemory(),
    hasArchive: await hasArchiveMessages(),
  };
}

export async function GET(request: Request) {
  return withTrip(request, {}, async () => {
    const url = new URL(request.url);
    if (url.searchParams.get("archive") === "1") {
      return json({
        messages: await listArchiveMessages(),
        pending: false,
        archive: true,
        memory: await listTripMemory(),
        hasArchive: await hasArchiveMessages(),
      });
    }
    return json(await chatPayload(url.searchParams.get("after")));
  });
}

export async function POST(request: Request) {
  return withTrip(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Pick a display name first", 400);
    const form = await request.formData();
    const parsedText = messageTextSchema.safeParse(String(form.get("text") ?? "").trim());
    if (!parsedText.success) return error("Message is too long", 400);
    const text = parsedText.data;
    if (/vpt_[^\s]{8,}/i.test(text)) {
      return error("Keep tracker tokens out of chat. Connect your tracker in Expenses.", 400);
    }
    const file = form.get("image");
    let imageId: string | null = null;
    let imageMime: string | null = null;
    if (file instanceof File && file.size > 0) {
      const bytes = Buffer.from(await file.arrayBuffer());
      imageMime = assertImage(bytes);
      imageId = await saveImage(imageMime, bytes);
    }
    if (!text && !imageId) return error("Message is empty", 400);
    const timeZone = resolveTimeZone(String(form.get("timeZone") ?? ""));
    const lat = form.get("latitude");
    const lon = form.get("longitude");
    const hereParsed =
      typeof lat === "string" && typeof lon === "string" && lat !== "" && lon !== ""
        ? coordinatesSchema.safeParse({ latitude: Number(lat), longitude: Number(lon) })
        : null;
    const here = hereParsed?.success ? hereParsed.data : null;

    const user = await insertMessage({
      authorId: session.member.id,
      role: "user",
      text,
      imageId,
    });
    const members = (await listMembers()).map((m) => m.name);
    const turn = {
      text,
      me: session.member.name,
      members,
      sessionHash: session.tokenHash,
      userId: session.member.id,
      imageId,
      imageMime,
      timeZone,
      here,
    };

    // Tests call this handler directly, so they still wait for the stored reply.
    if (process.env.VITEST === "true") {
      const assistant = await finishAssistantReply(turn);
      return json({
        messages: [user, assistant],
        pending: false,
        memory: await listTripMemory(),
        hasArchive: await hasArchiveMessages(),
      });
    }

    const scope = currentTrip();
    const work = runWithTrip(scope, () => finishAssistantReply(turn)).then(
      () => undefined,
      () => undefined,
    );
    try {
      after(() => work);
    } catch {
      void work;
    }
    return json({
      messages: [user],
      pending: true,
      memory: await listTripMemory(),
      hasArchive: await hasArchiveMessages(),
    });
  });
}
