import { error } from "@/lib/http";

export async function GET() {
  return error("Use email sign-in", 410);
}

export async function POST(_request: Request) {
  return error("Use email sign-in", 410);
}
