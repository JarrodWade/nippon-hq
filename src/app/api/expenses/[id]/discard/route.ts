import { json } from "@/lib/http";
import { stubExpense } from "@/lib/stub";

export async function POST() {
  return json({ expense: { ...stubExpense, status: "discarded" } });
}
