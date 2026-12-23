import { error } from "@/lib/http";

export async function GET() {
  return error("Image not found", 404);
}
