import { json } from "@/lib/http";

export async function POST() {
  return json({ ok: true });
}
