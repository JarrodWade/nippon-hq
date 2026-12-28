import { ambiguousActivityTitle, chatGuidance, reviewChange, writeIntents } from "./chat-intent";
import type { ChatAction, City, Idea } from "./contract";
import { cityLabel, findCity, mentionedCity, noSuchCity } from "./city-match";
import { isCalendarDate } from "./dates";
import { parseExpenseNote } from "./note";
import { createIdea, getTrip, listCities, listIdeas, listStays, updateIdea } from "./plan";
import { listFlights } from "./flights";
import { listTrains } from "./trains";
import { participates } from "./flight-people";
import { listMembers } from "./store";
import { currentUser } from "./trip-context";
import { buildJourney } from "./journey";
import { ideaLocation } from "./journey-places";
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

async function tripJourney(cities: City[]) {
  return buildJourney({
    trip: await getTrip(), cities, stays: await listStays(), ideas: await listIdeas(null),
    flights: await listFlights(), trains: await listTrains(),
  }, { me: currentUser(), members: await listMembers() });
}

function plannedText(city: City | null, ideas: Idea[], hotels: { cityId: string | null; name: string }[]): string {
  const inCity = ideas.filter((idea) => !city || idea.cityId === city.id || (!idea.cityId && ideaLocation(idea, [city]).label === city.name));
  const stays = hotels.filter((stay) => !city || stay.cityId === city.id);
  const where = city ? `in ${city.name}` : "for the trip";
  if (inCity.length === 0 && stays.length === 0) return `Nothing is planned ${where} yet.`;
  const lines = [
    ...stays.map((stay) => `Hotel · ${stay.name}`),
    ...inCity.map((idea) => {
      const when = idea.scheduledDate ?? (idea.day ? `Day ${idea.day}` : "Backlog");
      const time = idea.startTime ? ` ${idea.startTime}` : "";
      return `${when}${time} · ${idea.title}`;
    }),
  ];
  return `What's planned ${where}:\n${lines.join("\n")}`;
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
  const cities = await listCities();

  const looksLikeExpenseRequest =
    Boolean(parseExpenseNote(text, input.me, input.members) || parseExpenseNote(text, input.me, input.members, "USD")) ||
    /\b(log|draft|split|record|add)\b.*\b(expense|receipt|bill|tab)\b/i.test(text) ||
    /\b(expense|receipt)\b.*\b(log|draft|split|record|add)\b/i.test(text);

  if (looksLikeExpenseRequest) {
    return {
      text: "Use the Expenses tab to log expenses or upload receipt photos—drafts are created there so Chat stays conversational.",
      expenseId: null,
      actions: [],
    };
  }

  if (input.hasPhoto) {
    return {
      text: "Demo mode cannot read photos yet. For receipts and expenses, upload them in the Expenses tab.",
      expenseId: null,
      actions: [],
    };
  }

  if (/^(?:please\s+)?(?:add|schedule|move|unschedule|delete|remove)\s+/i.test(text) && writeIntents(text).length !== 1) {
    return { text: chatGuidance(text) ?? "Please specify one change at a time.", expenseId: null, actions: [] };
  }

  const schedule = text.match(/^(?:please\s+)?(?:schedule|move)\s+(.+?)\s+(?:to|on)\s+(\d{4}-\d{2}-\d{2})$/i);
  const unschedule = text.match(/^(?:please\s+)?unschedule\s+(.+)$/i);
  if (schedule || unschedule) {
    const title = (schedule ?? unschedule)![1].trim().toLowerCase();
    const matches = (await listIdeas(null)).filter(i => i.title.toLowerCase() === title);
    const date = schedule?.[2] ?? null;
    if (ambiguousActivityTitle(title) || matches.length !== 1 || (date && !isCalendarDate(date))) {
      return { text: "Check the activity title and date. I need one matching activity.", expenseId: null, actions: [] };
    }
    const updated = await updateIdea(matches[0].id, { scheduledDate: date }, { name: input.me, via: "assistant" });
    return updated
      ? { text: `Moved ${updated.value.title} to ${date ?? "the backlog"}.`, expenseId: null, actions: undoAction(updated.changeId) }
      : { text: "Activity unavailable.", expenseId: null, actions: [] };
  }
  const addBacklog = text.match(/^(?:please\s+)?(?:add|save|put)\s+(.+?)\s+(?:to|in|into) (?:(?:the|our|my|trip) )?backlog[.!]?$/i);
  if (addBacklog && writeIntents(text).length === 1 && !ambiguousActivityTitle(addBacklog[1])) {
    const fields = { title: addBacklog[1].trim(), category: "events" };
    return {
      text: "Review this activity before sharing it with the trip. Nothing has been changed yet.",
      expenseId: null,
      actions: [await reviewChange("add_idea", fields)],
    };
  }
  const addDate = text.match(/^(?:please\s+)?add\s+(.+?)\s+(?:to|on)\s+(\d{4}-\d{2}-\d{2})$/i);
  const addDay = text.match(/^(?:please\s+)?add\s+(.+?)\s+to\s+day\s+(\d+)(?:\s+in\s+(.+))?$/i);
  const addCity = text.match(/^(?:please\s+)?add\s+(.+?)\s+to\s+(.+)$/i);
  const add = addDate ?? addDay ?? addCity;
  if (add && ambiguousActivityTitle(add[1])) {
    return { text: "Please name the activity you want to add.", expenseId: null, actions: [] };
  }
  if (addDate) {
    const noteDate = addDate[2];
    if (!isCalendarDate(noteDate)) return { text: "Check the calendar date.", expenseId: null, actions: [] };
    const created = await createIdea(
      { category: "events", title: addDate[1].trim(), scheduledDate: noteDate },
      { name: input.me, via: "assistant" },
    );
    return { text: `Added ${created.value.title} to ${noteDate}.`, expenseId: null, actions: undoAction(created.changeId) };
  }
  if (addDay || addCity) {
    const title = (addDay?.[1] ?? addCity?.[1] ?? "").trim();
    const day = addDay ? Number(addDay[2]) : null;
    const named = (addDay?.[3] ?? (addDay ? "" : addCity?.[2] ?? "")).trim();
    let city: City | null = null;
    if (named) {
      city = findCity(cities, named);
      if (!city) return { text: noSuchCity(cities, named), expenseId: null, actions: [] };
    }
    const days = day !== null ? (await tripJourney(cities)).days : [];
    const date = day ? days[day - 1]?.date : undefined;
    if (!date && (!city || (day !== null && days.length))) {
      return { text: "Choose a Journey date for that day.", expenseId: null, actions: [] };
    }
    try {
      const created = await createIdea(
        { cityId: city?.id ?? null, category: "events", title, day: date ? null : day, scheduledDate: date, notes: "" },
        { name: input.me, via: "assistant" },
      );
      const where = city ? (day ? `Day ${day} in ${cityLabel(cities, city)}` : cityLabel(cities, city)) : date;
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
    const matches = ideas.filter(row => row.title.toLowerCase() === needle);
    if (matches.length !== 1) return { text: "Please specify one exact activity title.", expenseId: null, actions: [] };
    return {
      text: "Review this removal before changing the shared trip.",
      expenseId: null,
      actions: [await reviewChange("remove_idea", { id: matches[0].id })],
    };
  }

  if (/^(?:please\s+)?remember(?:\s+that)?[:\s]+/i.test(text)) {
    return { text: "This stays in your private chat. Open Trip Settings → Trip Preferences to share with the trip.", expenseId: null, actions: [] };
  }

  if (/\bweather\b/.test(lower)) {
    return { text: await weatherText(), expenseId: null, actions: [] };
  }

  const planned = /\b(what's planned|whats planned|what is planned|planned in|plan in)\b/.test(lower);
  const named = mentionedCity(cities, text);
  if (planned || named || /\b(itinerary|plan|schedule|ideas|activities)\b/.test(lower)) {
    if (named) {
      const viewer = { me: currentUser(), members: await listMembers() };
      return {
        text: plannedText(named, (await listIdeas(null)).filter(i => participates(i, viewer)),
          (await listStays()).filter(s => participates(s, viewer))),
        expenseId: null,
        actions: [],
      };
    }
    const unknown = text.match(/\bin\s+([A-Za-z][A-Za-z\s'-]+)$/i);
    if (unknown && !findCity(cities, unknown[1].trim())) {
      return { text: noSuchCity(cities, unknown[1].trim()), expenseId: null, actions: [] };
    }
    const { days, backlog } = await tripJourney(cities);
    const lines = days.flatMap(d => d.items.map(i => {
      const route = i.kind === "flight" ? `${i.flight.fromPlace} → ${i.flight.toPlace}`
        : i.kind === "train" ? `${i.train.origin} → ${i.train.destination}` : i.label;
      return `${d.date}${i.time ? " " + i.time : ""} · ${route}`;
    }));
    lines.push(...backlog.map(i => "Backlog · " + i.title));
    return {
      text: lines.join("\n") || "Nothing planned yet.",
      expenseId: null,
      actions: [],
    };
  }

  return {
    text: "Demo mode is on. I can say what's planned in a city, add or remove an activity, or check the weather. To log an expense or receipt, use the Expenses tab.",
    expenseId: null,
    actions: [],
  };
}
