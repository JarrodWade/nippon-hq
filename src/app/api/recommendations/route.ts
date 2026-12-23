import { json } from "@/lib/http";
import { stubRecommendations } from "@/lib/stub";

export async function GET() {
  return json({ recommendations: stubRecommendations });
}

export async function POST() {
  return json({ recommendation: stubRecommendations[0] });
}
