import type { Expense } from "@/lib/contract";
import { apiJson } from "./api";

export type ExpenseDraftResponse = {
  expense: Expense;
  isDemo?: boolean;
  notice?: string;
};

/** Submit an expense note and/or receipt photo directly to Expenses, never Chat. */
export async function submitExpenseDraft(
  form: FormData,
  requestId: string,
): Promise<ExpenseDraftResponse> {
  form.set("requestId", requestId);
  return apiJson<ExpenseDraftResponse>("/api/expenses/draft", {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(70_000),
  });
}
