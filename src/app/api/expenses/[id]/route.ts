import { json } from "@/lib/http";
import { stubExpense } from "@/lib/stub";

export async function GET() {
  return json({ expense: stubExpense });
}

export async function PATCH() {
  return json({ expense: stubExpense });
}
