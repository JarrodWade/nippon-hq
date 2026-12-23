import { json } from "@/lib/http";
import { stubBootstrap } from "@/lib/stub";

export async function GET() {
  return json(stubBootstrap);
}
