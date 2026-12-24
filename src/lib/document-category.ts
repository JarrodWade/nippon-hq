export const DOCUMENT_CATEGORIES = ["stay", "flight", "train", "activity"] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

export function isDocumentCategory(value: unknown): value is DocumentCategory {
  return value === "stay" || value === "flight" || value === "activity" || value === "train";
}

export function categoryForImportKind(kind: string): DocumentCategory {
  if (kind === "hotel") return "stay";
  if (kind === "flight") return "flight";
  if (kind === "train") return "train";
  return "activity";
}

/** Hotel files go under Stay, flights under Flight, trains under Train, and places under Activity. */
export function categoryForImportItems(items: { kind: string }[]): DocumentCategory | null {
  if (items.length === 0) return null;
  const counts: Record<DocumentCategory, number> = { stay: 0, flight: 0, train: 0, activity: 0 };
  for (const item of items) counts[categoryForImportKind(item.kind)] += 1;
  let best: DocumentCategory = "stay";
  let bestCount = -1;
  for (const key of DOCUMENT_CATEGORIES) {
    if (counts[key] > bestCount) {
      best = key;
      bestCount = counts[key];
    }
  }
  return best;
}

export function documentCategoryLabel(category: DocumentCategory | null | undefined): string {
  if (category === "stay") return "Stay";
  if (category === "flight") return "Flight";
  if (category === "train") return "Train";
  if (category === "activity") return "Activity";
  return "Other";
}
