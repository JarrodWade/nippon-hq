import { json } from "@/lib/http";
import { stubMembers } from "@/lib/stub";

export async function POST() {
  return json({ me: stubMembers[0] });
}
