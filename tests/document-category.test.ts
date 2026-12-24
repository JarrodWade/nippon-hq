import { describe, expect, it } from "vitest";
import { categoryForImportItems, documentCategoryLabel } from "../src/lib/document-category";

describe("document categories", () => {
  it("puts hotels under Stay, flights under Flight, trains under Train, and places under Activity", () => {
    expect(categoryForImportItems([{ kind: "hotel" }])).toBe("stay");
    expect(categoryForImportItems([{ kind: "flight" }])).toBe("flight");
    expect(categoryForImportItems([{ kind: "train" }])).toBe("train");
    expect(categoryForImportItems([{ kind: "idea" }])).toBe("activity");
    expect(documentCategoryLabel("stay")).toBe("Stay");
    expect(documentCategoryLabel("flight")).toBe("Flight");
    expect(documentCategoryLabel("train")).toBe("Train");
    expect(documentCategoryLabel("activity")).toBe("Activity");
  });
});
