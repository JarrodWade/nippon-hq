import type { ChatAction } from "./contract";
import { parseNoteDate } from "./dates";
import { parseExpenseNote } from "./note";
import { buildPayload, createDraft } from "./expenses";
import {
  createItem,
  createRecommendation,
  listItems,
  listRecommendations,
  knownWeather,
  softDeleteItem,
} from "./store";

export type DemoResult = {
  text: string;
  expenseId: string | null;
  actions: ChatAction[];
};

async function weatherText(): Promise<string> {
  const weather = await knownWeather();
  return weather ?? "Weather unavailable.";
}

export async function demoReply(input: {
  text: string;
  me: string;
  members: string[];
  hasPhoto: boolean;
  timeZone?: string;
}): Promise<DemoResult> {
  const text = input.text.trim();
  const lower = text.toLowerCase();
  const noteDate = parseNoteDate(text);

  if (input.hasPhoto) {
    const payload = await buildPayload({
      description: text || "Receipt",
      paidBy: input.me,
      participants: [input.me],
      totalJpy: 0,
      notes: text,
      submittedBy: input.me,
      date: noteDate ?? undefined,
      timeZone: input.timeZone,
    });
    const draft = await createDraft(payload);
    return {
      text: "I kept the photo, but demo mode cannot read receipts. Fill in the draft from the photo.",
      expenseId: draft.id,
      actions: [],
    };
  }

  const note = parseExpenseNote(text, input.me, input.members);
  if (note) {
    const payload = await buildPayload({
      description: note.description,
      paidBy: note.paidBy,
      participants: note.participants,
      totalJpy: note.totalJpy,
      notes: text,
      submittedBy: input.me,
      date: noteDate ?? undefined,
      timeZone: input.timeZone,
    });
    const draft = await createDraft(payload);
    const who = note.participants.join(", ");
    return {
      text: `Draft for ${note.description}: ¥${note.totalJpy.toLocaleString("en-US")} paid by ${note.paidBy}, split between ${who}. Confirm when it looks right.`,
      expenseId: draft.id,
      actions: [],
    };
  }

  const add = text.match(/^(?:please\s+)?add\s+(.+?)(?:\s+to\s+day\s+(\d+))?(?:\s+in\s+([A-Za-z]+))?$/i);
  if (add) {
    const title = add[1].trim();
    const dayNumber = add[2] ? Number(add[2]) : 1;
    const city = add[3] ? add[3][0].toUpperCase() + add[3].slice(1).toLowerCase() : "Tokyo";
    const item = await createItem(
      { dayNumber, city, title, category: "activity", notes: "" },
      input.me,
    );
    return {
      text: `Added ${item.title} to Day ${item.dayNumber} in ${item.city}.`,
      expenseId: null,
      actions: [{ kind: "undo-add", label: "Undo", itemId: item.id }],
    };
  }

  const remove = text.match(/^(?:please\s+)?(?:remove|delete)\s+(.+)$/i);
  if (remove) {
    const needle = remove[1].trim().toLowerCase();
    const items = await listItems();
    const item = items.find((row) => row.title.toLowerCase().includes(needle));
    if (!item) return { text: `I couldn't find "${remove[1].trim()}" on the itinerary.`, expenseId: null, actions: [] };
    await softDeleteItem(item.id);
    return {
      text: `Removed ${item.title}.`,
      expenseId: null,
      actions: [{ kind: "restore", label: "Undo", itemId: item.id }],
    };
  }

  const rec = text.match(/^(?:please\s+)?recommend\s+(.+?)(?:\s+in\s+([A-Za-z]+))?$/i);
  if (rec) {
    const title = rec[1].trim();
    const city = rec[2] ? rec[2][0].toUpperCase() + rec[2].slice(1).toLowerCase() : "Tokyo";
    await createRecommendation({ title, kind: "spot", city, note: `Suggested by ${input.me}` }, input.me);
    return { text: `Added ${title} to Ideas.`, expenseId: null, actions: [] };
  }

  const dayMatch = lower.match(/\bday\s*(\d+)\b/);
  if (dayMatch || /\b(itinerary|plan|schedule)\b/.test(lower)) {
    const items = await listItems();
    const day = dayMatch ? Number(dayMatch[1]) : null;
    const filtered = day ? items.filter((item) => item.dayNumber === day) : items;
    if (filtered.length === 0) {
      return { text: day ? `Nothing is planned for Day ${day} yet.` : "The itinerary is empty.", expenseId: null, actions: [] };
    }
    const lines = filtered.map((item) => {
      const time = item.startTime ? `${item.startTime} ` : "";
      return `Day ${item.dayNumber} · ${item.city}: ${time}${item.title}`;
    });
    return { text: lines.join("\n"), expenseId: null, actions: [] };
  }

  if (/\bweather\b/.test(lower)) {
    return { text: await weatherText(), expenseId: null, actions: [] };
  }

  if (/\b(ideas|recommendations)\b/.test(lower)) {
    const recs = await listRecommendations(null);
    if (recs.length === 0) return { text: "No ideas yet.", expenseId: null, actions: [] };
    return {
      text: recs.map((r) => `${r.title} (${r.city}) · ${r.score}`).join("\n"),
      expenseId: null,
      actions: [],
    };
  }

  return {
    text: "Demo mode is on. I can answer day or weather questions, add or remove a plan, save an idea, or draft an expense from a note like “I covered ¥9,600 for ramen for me, Joel, and Robby”.",
    expenseId: null,
    actions: [],
  };
}
