import { json } from "@/lib/http";

export async function GET() {
  return json({ error: "Weather unavailable" }, 503);
}
