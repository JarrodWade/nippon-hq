import { json } from "@/lib/http";
import { stubRecommendations } from "@/lib/stub";

export async function PUT() {
  return json({ recommendation: stubRecommendations[0] });
}
