import { json } from "@/lib/http";
import { stubItems } from "@/lib/stub";

export async function PATCH() {
  return json({ item: stubItems[0] });
}

export async function DELETE() {
  return json({ ok: true });
}
