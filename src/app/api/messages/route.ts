import { nearbyRequest } from "@/lib/chat-location";
import { sql, transaction } from "@/lib/db";
import { newId } from "@/lib/ids";
import { after } from "next/server";
import { listTripMemory } from "@/lib/chat-memory";
import type { LiveChat } from "@/lib/chat-stream";
import { flushAiEvents, isAiPilotActive, recordAiOutcome } from "@/lib/ai-health";
import { ChatTiming } from "@/lib/chat-timing";
import { finishAssistantReply } from "@/lib/chat-reply";
import { coordinatesSchema, messageTextSchema } from "@/lib/contract";
import { resolveTimeZone } from "@/lib/dates";
import { error, json, withTrip } from "@/lib/http";
import { assertImage } from "@/lib/photos";
import {
  chatPendingState,
  clearPrivateChat,
  hasArchiveMessages,
  insertMessage,
  failChatTurn,
  turnMessages,
  listArchiveMessages,
  listMembers,
  listMessages,
  saveImage,
} from "@/lib/store";
import { currentTrip, runWithTrip } from "@/lib/trip-context";

/** Assistant turns can take a while; keep the invocation alive after the POST returns. */
export const maxDuration = 300;

async function chatPayload(afterId: string | null, requestId: string | null) {
  await failChatTurn();
  const { tripId, user } = currentTrip();
  const reset = Boolean(afterId && !(await sql(
    "select 1 from chat_messages where id = $1 and trip_id = $2 and thread_user_id = $3",
    [afterId, tripId, user.id],
  )).length);
  const turn = requestId
    ? await turnMessages(requestId)
    : { messages: await listMessages(reset ? null : afterId), ...await chatPendingState() };
  return {
    ...turn,
    reset,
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
    const requestId = url.searchParams.get("requestId");
    if (requestId) {
      // A turn poll needs neither trip preferences nor group archive state.
      return json(await turnMessages(requestId));
    }
    return json(await chatPayload(url.searchParams.get("after"), null));
  });
}

export async function POST(request: Request) {
  const start = performance.now();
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
    const requestId = String(form.get("requestId") ?? newId());
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(requestId)) return error("Invalid request ID", 400);
    let bytes: Buffer | null = null;
    let imageMime: string | null = null;
    if (file instanceof File && file.size > 0) {
      bytes = Buffer.from(await file.arrayBuffer());
      imageMime = assertImage(bytes);
    }
    if (!text && !bytes) return error("Message is empty", 400);
    const timeZone = resolveTimeZone(String(form.get("timeZone") ?? ""));
    const lat = form.get("latitude");
    const lon = form.get("longitude");
    const hereParsed =
      typeof lat === "string" && typeof lon === "string" && lat !== "" && lon !== ""
        ? coordinatesSchema.safeParse({ latitude: Number(lat), longitude: Number(lon) })
        : null;
    const here = form.get("shareLocation") === "1" && nearbyRequest(text) && hereParsed?.success
      ? { latitude: Number(hereParsed.data.latitude.toFixed(2)), longitude: Number(hereParsed.data.longitude.toFixed(2)) }
      : null;

    const member = session.member;
    const members = (await listMembers()).map((m) => m.name);
    const accepted = await transaction(async (q) => {
      // Serialize concurrent retries before saving a photo or scheduling work.
      await q("select pg_advisory_xact_lock(24, hashtext($1))", [requestId]);
      if ((await turnMessages(requestId)).messages.length) return null;
      const imageId = imageMime && bytes ? await saveImage(imageMime, bytes, null, "private-chat") : null;
      const user = await insertMessage({ requestId, authorId: member.id, role: "user", text, imageId });
      return { user, imageId };
    });
    if (!accepted) {
      recordAiOutcome("chat", "skipped", { retried: true, reused: true }, requestId);
      return json(await chatPayload(null, requestId));
    }
    const timing = new ChatTiming(start);
    const { user, imageId } = accepted;
    const turn = {
      requestId,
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

    timing.record("accept", start);
    const stream = request.headers.get("accept") === "application/x-ndjson";
    let notify: (() => void) | undefined;
    // Old clients expect one line and EOF. The versioned client additionally
    // accepts transient text and fixed labels, never actions or raw model events.
    let publish: LiveChat | undefined;
    const body = stream ? new ReadableStream<Uint8Array>({
      start(controller) {
        const encoder = new TextEncoder();
        const send = (value: unknown) => controller.enqueue(encoder.encode(JSON.stringify(value) + "\n"));
        send({ messages: [user], pending: true });
        notify = () => controller.close();
        if (request.headers.get("x-chat-stream") === "1") {
          publish = event => {
            if (!notify) return;
            send({ requestId, ...event });
            timing.published(event);
          };
        }
      },
      cancel() { notify = undefined; },
    }) : null;
    const scope = currentTrip();
    const work = runWithTrip(scope, () => finishAssistantReply(turn, timing, () => notify?.(), publish)).catch(() => {
      // Reads enforce the deadline if recording completion also failed.
      console.error("Chat background work interrupted");
    }).finally(flushAiEvents);
    if (process.env.VITEST === "true" && !stream) {
      await work;
      return json(await chatPayload(null, requestId));
    }
    try {
      after(() => work);
    } catch {
      void work;
    }
    if (body) {
      return new Response(body, {
        headers: {
          "content-type": "application/x-ndjson",
          "cache-control": "private, no-store, no-transform",
          "x-accel-buffering": "no",
          ...(isAiPilotActive() && { "x-chat-measure": "1" }),
        },
      });
    }
    return json({
      messages: [user],
      pending: true,
      memory: await listTripMemory(),
      hasArchive: await hasArchiveMessages(),
    });
  });
}

export async function DELETE(request: Request) {
  return withTrip(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Pick a display name first", 400);
    const deleted = await clearPrivateChat();
    return json({
      messages: [],
      pending: false,
      progress: null,
      deleted,
      memory: await listTripMemory(),
      hasArchive: await hasArchiveMessages(),
    });
  });
}
