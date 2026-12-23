import { json } from "@/lib/http";
import { stubRecommendations } from "@/lib/stub";

export async function PATCH() {
  return json({ recommendation: stubRecommendations[0] });
}

export async function DELETE() {
  return json({ ok: true });
}
