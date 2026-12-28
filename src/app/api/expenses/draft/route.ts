import { messageTextSchema } from "@/lib/contract";
import { resolveTimeZone } from "@/lib/dates";
import { draftExpense } from "@/lib/expense-draft";
import { error, json, withTrip } from "@/lib/http";
import { newId } from "@/lib/ids";
import { assertImage } from "@/lib/photos";
import { listMembers } from "@/lib/store";

export const maxDuration = 120;

export async function POST(request: Request) {
  return withTrip(request, { mutate: true }, async (session) => {
    if (!session.member) return error("Pick a display name first", 400);
    const form = await request.formData();
    const parsedText = messageTextSchema.safeParse(String(form.get("text") ?? "").trim());
    if (!parsedText.success) return error("Expense note is too long", 400);
    const text = parsedText.data;
    if (/vpt_[^\s]{8,}/i.test(text)) {
      return error("Keep tracker tokens out of expense notes.", 400);
    }

    const rawRequestId = form.get("requestId");
    const requestId =
      typeof rawRequestId === "string" && rawRequestId.trim() !== "" ? rawRequestId.trim() : newId();
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(requestId)) {
      return error("Invalid request ID", 400);
    }

    const file = form.get("image");
    let imageBytes: Buffer | null = null;
    let imageMime: "image/jpeg" | "image/png" | "image/webp" | null = null;
    if (file instanceof File && file.size > 0) {
      imageBytes = Buffer.from(await file.arrayBuffer());
      imageMime = assertImage(imageBytes);
    }

    if (!text && !imageBytes) {
      return error("Add an expense note or a receipt photo.", 400);
    }

    const timeZone = resolveTimeZone(String(form.get("timeZone") ?? ""));
    const members = (await listMembers()).map((member) => member.name);
    const drafted = await draftExpense({
      currency: String(form.get("currency") ?? ""),
      requestId,
      text,
      me: session.member.name,
      userId: session.member.id,
      members,
      sessionHash: session.tokenHash,
      imageBytes,
      imageMime,
      timeZone,
    });
    return json(drafted);
  });
}
