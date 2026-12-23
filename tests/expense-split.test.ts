import { beforeAll, describe, expect, it } from "vitest";
import { buildPayload, createDraft, patchExpense } from "../src/lib/expenses";

describe("custom expense splits", () => {
  beforeAll(() => {
    process.env.VITEST = "true";
    process.env.PGLITE_MEMORY = "1";
  });

  it("keeps a custom split when another field is edited", async () => {
    const payload = await buildPayload({
      description: "Ramen",
      paidBy: "Jarrod",
      participants: ["Jarrod", "Joel"],
      totalJpy: 1000,
      submittedBy: "Jarrod",
    });
    const draft = await createDraft(payload);
    const custom = await patchExpense(draft.id, {
      splits: [
        { name: "Jarrod", jpy: 700, usd: 4.67 },
        { name: "Joel", jpy: 300, usd: 2 },
      ],
    });
    expect(custom?.payload.splits.map((s) => s.jpy)).toEqual([700, 300]);
    const edited = await patchExpense(draft.id, { notes: "split unevenly" });
    expect(edited?.payload.notes).toBe("split unevenly");
    expect(edited?.payload.splits.map((s) => s.jpy)).toEqual([700, 300]);
  });
});
