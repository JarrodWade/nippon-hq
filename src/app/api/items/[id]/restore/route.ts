import { json } from "@/lib/http";
import { stubItems } from "@/lib/stub";

export async function POST() {
  return json({ item: stubItems[0] });
}
