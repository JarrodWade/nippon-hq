import { error } from "@/lib/http";

export function GET(_request: Request) {
  return error("Use email sign-in", 410);
}

export const POST = GET;
