import { assistantTurn } from "@/lib/assistant";
import { coordinatesSchema, messageTextSchema } from "@/lib/contract";
import { resolveTimeZone } from "@/lib/dates";
import { error, json, withSession } from "@/lib/http";
import { assertImage } from "@/lib/photos";
import { insertMessage, listMembers, listMessages, saveImage } from "@/lib/store";

export async function GET(request: Request) {
  return withSession(request, {}, async () => {
    const after = new URL(request.url).searchParams.get("after");
    return json({ messages: await listMessages(after) });
  });
}

export async function POST(request: Request) {
  return withSession(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Pick a display name first", 400);
    const form = await request.formData();
    const parsedText = messageTextSchema.safeParse(String(form.get("text") ?? "").trim());
    if (!parsedText.success) return error("Message is too long", 400);
    const text = parsedText.data;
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
    const reply = await assistantTurn({
      text,
      me: session.member.name,
      members,
      sessionHash: session.tokenHash,
      imageId,
      imageMime,
      timeZone,
      here,
    });
    const assistant = await insertMessage({
      authorId: null,
      role: "assistant",
      text: reply.text,
      expenseId: reply.expenseId,
      actions: reply.actions,
      isDemo: reply.isDemo,
    });
    return json({ messages: [user, assistant] });
  });
}
