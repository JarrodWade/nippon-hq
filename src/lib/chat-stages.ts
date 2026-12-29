// The stream carries only these stage IDs, never a query, argument or draft.
// A closed list also lets older clients safely ignore a new stage.
export const chatStages = {
  "Checking trip details": "旅の情報を確認中…",
  "Checking itinerary": "旅程を確認中…",
  "Reading documents": "書類を検索中…",
  "Checking weather": "天気を確認中…",
  Researching: "ウェブで検索中…",
  "Reviewing your photo": "写真を確認中…",
  "Preparing a reply": "返信を準備中…",
} as const;

export type ChatStage = keyof typeof chatStages;

export function isChatStage(label: unknown): label is ChatStage {
  return typeof label === "string" && Object.hasOwn(chatStages, label);
}
