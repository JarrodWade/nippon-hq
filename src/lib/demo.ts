import type { ChatAction, City, Idea } from "./contract";
import { cityLabel, findCity, mentionedCity, noSuchCity } from "./city-match";
import { parseNoteDate } from "./dates";
import { parseExpenseNote } from "./note";
import { buildPayload, createDraft } from "./expenses";
import { createIdea, deleteIdea, listCities, listIdeas, listStays } from "./plan";
import { knownWeather } from "./weather/summary";

export type DemoResult = {
  text: string;
  expenseId: string | null;
  actions: ChatAction[];
};

function undoAction(changeId: number | null): ChatAction[] {
  if (changeId === null) return [];
  return [{ kind: "undo-change", label: "Undo", itemId: String(changeId) }];
}

async function weatherText(): Promise<string> {
  const weather = await knownWeather();
  return weather || "Weather unavailable.";
}

function defaultCity(cities: City[]): City | null {
  return cities[0] ?? null;
}

function plannedText(city: City, ideas: Idea[], hotels: { cityId: string; name: string }[]): string {
  const inCity = ideas.filter((idea) => idea.cityId === city.id);
  const stays = hotels.filter((stay) => stay.cityId === city.id);
  if (inCity.length === 0 && stays.length === 0) return `Nothing is planned in ${city.name} yet.`;
  const lines = [
    ...stays.map((stay) => `Hotel · ${stay.name}`),
    ...inCity.map((idea) => {
      const when = idea.day ? `Day ${idea.day}` : "Backlog";
      const time = idea.startTime ? ` ${idea.startTime}` : "";
      return `${when}${time} · ${idea.title}`;
    }),
  ];
  return `What's planned in ${city.name}:\n${lines.join("\n")}`;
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
  const cities = await listCities();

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

  const addDay = text.match(/^(?:please\s+)?add\s+(.+?)\s+to\s+day\s+(\d+)(?:\s+in\s+(.+))?$/i);
  const addCity = text.match(/^(?:please\s+)?add\s+(.+?)\s+to\s+(.+)$/i);
  if (addDay || addCity) {
    const title = (addDay?.[1] ?? addCity?.[1] ?? "").trim();
    const day = addDay ? Number(addDay[2]) : null;
    const named = (addDay?.[3] ?? (addDay ? "" : addCity?.[2] ?? "")).trim();
    let city: City | null = null;
    if (named) {
      city = findCity(cities, named);
      if (!city) return { text: noSuchCity(cities, named), expenseId: null, actions: [] };
    } else {
      city = defaultCity(cities);
      if (!city) return { text: "There are no cities on the trip yet, so add one first.", expenseId: null, actions: [] };
    }
    try {
      const created = await createIdea(
        { cityId: city.id, category: "events", title, day, notes: "" },
        { name: input.me, via: "assistant" },
      );
      const where = day ? `Day ${day} in ${cityLabel(cities, city)}` : cityLabel(cities, city);
      return {
        text: `Added ${created.value.title} to ${where}.`,
        expenseId: null,
        actions: undoAction(created.changeId),
      };
    } catch (err) {
      return {
        text: err instanceof Error ? err.message : "Could not add that.",
        expenseId: null,
        actions: [],
      };
    }
  }

  const remove = text.match(/^(?:please\s+)?(?:remove|delete)\s+(.+)$/i);
  if (remove) {
    const needle = remove[1].trim().toLowerCase();
    const ideas = await listIdeas(null);
    const idea = ideas.find((row) => row.title.toLowerCase().includes(needle));
    if (!idea) return { text: `I couldn't find "${remove[1].trim()}" on the trip.`, expenseId: null, actions: [] };
    const removed = await deleteIdea(idea.id, { name: input.me, via: "assistant" });
    if (!removed) return { text: `I couldn't find "${remove[1].trim()}" on the trip.`, expenseId: null, actions: [] };
    return {
      text: `Removed ${removed.title}.`,
      expenseId: null,
      actions: undoAction(removed.changeId),
    };
  }

  if (/^(?:please\s+)?remember(?:\s+that)?[:\s]+/i.test(text)) {
    return { text: "Noted for the trip.", expenseId: null, actions: [] };
  }

  if (/\bweather\b/.test(lower)) {
    return { text: await weatherText(), expenseId: null, actions: [] };
  }

  const planned = /\b(what's planned|whats planned|what is planned|planned in|plan in)\b/.test(lower);
  const named = mentionedCity(cities, text);
  if (planned || named || /\b(itinerary|plan|schedule|ideas|activities)\b/.test(lower)) {
    if (named) {
      return {
        text: plannedText(named, await listIdeas(null), await listStays()),
        expenseId: null,
        actions: [],
      };
    }
    const city = defaultCity(cities);
    if (!city) return { text: "There are no cities on the trip yet.", expenseId: null, actions: [] };
    const unknown = text.match(/\bin\s+([A-Za-z][A-Za-z\s'-]+)$/i);
    if (unknown && !findCity(cities, unknown[1].trim())) {
      return { text: noSuchCity(cities, unknown[1].trim()), expenseId: null, actions: [] };
    }
    return {
      text: plannedText(city, await listIdeas(null), await listStays()),
      expenseId: null,
      actions: [],
    };
  }

  return {
    text: "Demo mode is on. I can say what's planned in a city, add or remove an activity, check the weather, or draft an expense from a note like “I covered ¥9,600 for ramen for me, Joel, and Robby”.",
    expenseId: null,
    actions: [],
  };
}
