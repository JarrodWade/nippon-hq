import { json } from "@/lib/http";
import { stubMessages } from "@/lib/stub";

export async function GET() {
  return json({ messages: stubMessages });
}

export async function POST() {
  return json({ messages: stubMessages });
}
