export type ParsedNote = {
  totalJpy: number;
  description: string;
  paidBy: string;
  participants: string[];
  includePayer: boolean;
};

function parseYen(text: string): number | null {
  const match = text.replace(/,/g, "").match(/(?:¥|￥|yen\s*)\s*(\d+)|(\d+)\s*(?:yen|円)/i);
  if (match) return Number(match[1] ?? match[2]);
  const covered = text.replace(/,/g, "").match(/\b(?:covered|paid|spent)\b[^\d]{0,12}(\d{3,})/i);
  return covered ? Number(covered[1]) : null;
}

function namesFrom(text: string, members: string[], me: string): { participants: string[]; includePayer: boolean } {
  const found = new Set<string>();
  for (const name of members) {
    const re = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
    if (re.test(text)) found.add(name);
  }
  const excludeMe = /\b(?:without me|excluding me)\b/i.test(text);
  if (!found.size && (excludeMe || !/\b(me|myself|alone|solo)\b/i.test(text))) {
    for (const member of [me, ...members]) found.add(member);
  }
  if (/\b(me|myself|alone|solo|with)\b/i.test(text)) found.add(me);
  if (excludeMe) found.delete(me);
  return { participants: [...found], includePayer: found.has(me) };
}

export function parseExpenseNote(text: string, me: string, members: string[]): ParsedNote | null {
  const totalJpy = parseYen(text);
  if (totalJpy === null || totalJpy <= 0) return null;
  const looksLikeExpense =
    /\b(covered|paid|spent|split|for)\b/i.test(text) || /[¥￥]|yen|円/i.test(text);
  if (!looksLikeExpense) return null;
  const { participants, includePayer } = namesFrom(text, members, me);
  const descMatch = text.match(/\bfor\s+(.+?)(?:\s+for\s+|\s*$)/i);
  let description = "Expense";
  const food = text.match(/\b(ramen|sushi|dinner|lunch|breakfast|taxi|train|ticket|hotel|coffee)\b/i);
  if (food) description = food[1][0].toUpperCase() + food[1].slice(1).toLowerCase();
  else if (descMatch) description = descMatch[1].replace(/\b(me|myself)\b/gi, "").replace(/,/g, " ").trim() || "Expense";
  return {
    totalJpy,
    description,
    paidBy: me,
    participants: participants.length > 0 ? participants : [me],
    includePayer,
  };
}
