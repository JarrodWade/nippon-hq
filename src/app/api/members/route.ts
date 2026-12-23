import { json } from "@/lib/http";
import { stubMembers } from "@/lib/stub";

export async function GET() {
  return json({ members: stubMembers });
}

export async function POST() {
  return json({ member: stubMembers[0] });
}
