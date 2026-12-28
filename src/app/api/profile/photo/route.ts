import { assertSameSite, requirePerson } from "@/lib/auth";
import { error, handleError, json } from "@/lib/http";
import { clearProfilePhoto, getProfileBySub, saveProfilePhoto } from "@/lib/profile";

export async function POST(request: Request) {
  try {
    assertSameSite(request);
    const person = await requirePerson(request);
    const profile = await getProfileBySub(person.sub, person.email);
    if (!profile?.ready) return error("Finish your profile first", 401);
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) return error("Photo is required", 400);
    await saveProfilePhoto(profile.id, Buffer.from(await file.arrayBuffer()));
    return json({ ok: true, photoUrl: `/api/profile-photos/${profile.id}` });
  } catch (err) {
    return handleError(err);
  }
}

export async function DELETE(request: Request) {
  try {
    assertSameSite(request);
    const person = await requirePerson(request);
    const profile = await getProfileBySub(person.sub, person.email);
    if (!profile?.ready) return error("Finish your profile first", 401);
    await clearProfilePhoto(profile.id);
    return json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
