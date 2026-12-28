import { airportTimeZone } from "./airports";
import type { writeIntents } from "./chat-intent";
import type { Flight, Train } from "./contract";
import { parseFlightPlace, parseFlightWhen } from "./flight-display";
import { stationFor } from "./japan-transit";
import { journeyInstant } from "./journey-transit";
import { turnStillPending } from "./chat-turn";
import { isExcludedUrl, type XaiResult } from "./xai";

export type LiveEvent =
  | { type: "schedule"; text: string }
  | { type: "delta"; text: string }
  | { type: "status"; label: "Checking itinerary" | "Checking weather" | "Reading documents" | "Researching" | null }
  | { type: "reset" };

export type LiveChat = (event: LiveEvent) => void;

// Before the first inference, give an exact departure question a small
// Journey preview. No free-form booking text, model drafts or extra reads.
// Skip ambiguous assignments, unsupported origins and incomplete itineraries.
export function departurePreview(text: string, plan: { trains: Train[]; flights: Flight[] }, now: number) {
  const match = /^(?:what time is|when is|when['’]s) my next (train|flight)\??$/i.exec(text.trim());
  if (!match) return;
  const rail = match[1].toLowerCase() === "train";
  const rides = rail ? plan.trains : plan.flights;
  if (!rides.length || rides.length > 100) return;
  let next: { instant: number; label: string } | undefined;
  let tied = false;
  for (const ride of rides) {
    if (ride.travelers.trim() && !/^everyone$/i.test(ride.travelers.trim())) return;
    const train = "origin" in ride;
    const zone = train ? (stationFor(ride.origin) ? "Asia/Tokyo" : undefined)
      : airportTimeZone(parseFlightPlace(ride.fromPlace).code);
    const { date, time } = train ? { date: ride.date, time: ride.departTime } : parseFlightWhen(ride.departAt);
    const instant = journeyInstant(date, time, zone, train ? null : ride.departAt);
    if (instant == null) return;
    if (instant <= now) continue;
    if (next && instant === next.instant) tied = true;
    if (!next || instant < next.instant) {
      next = { instant, label: `Journey · Next ${rail ? "train" : "flight"} departure\n\n**${time}** · ${date} · ${zone}` };
      tied = false;
    }
  }
  return tied ? undefined : next?.label;
}

// Grok doesn't guarantee a final phase on ordinary deltas. Only take tools
// out of a turn for self-contained language requests and simple conversation.
// Anything that could depend on trip records or fresh information keeps them.
export function directAnswer(text: string) {
  const value = text.trim();
  if (/^(?:hi|hello|hey|thanks|thank you|good morning|こんにちは|ありがとう)[!?.。、\s]*$/i.test(value)) return true;
  if (/\b(?:our|my|we|itinerary|tomorrow|yesterday|recent|new|this week|this month|near|available|availability|visa|rules|law|restrictions|safety|safe|medical|exchange|rate|site|source|review|news|202[0-9]|trip|today|current|latest|now|nearby|recommend\w*|best|good|top|places?|restaurants?|cafes?|shops?|directions?|routes?|options?|events?|visit|go|see|stay|eat|before|after|next|search|look up|find|booking|tickets?|documents?|reservations?|hotels?|weather|forecast|flights?|trains?|save|add|remove|update|delete|change|schedule|price|cost|hours|open|website)\b|https?:|予定|予約|調べ|天気|おすすめ/i.test(value)) return false;
  return /^(?:(?:please|can you|could you)\s+)?(?:translate\b|how (?:do (?:i|you)|would (?:i|you)|can i|to) say\b|what does .+ mean\b|explain\b|tell me (?:about|a joke)\b|rewrite\b|rephrase\b|write (?:a|an)\b|teach me\b|what (?:is|are) (?:a |an |the meaning of |the difference between )|why (?:is|are|do)\b|日本語で|英語で)/i.test(value);
}

const sensitive = /vpt_|\bxai-|\bsk-(?:proj-)?[a-z0-9]|\bBearer\s|\b(?:api[_ -]?key|password|access[_-]?token|secret)\s*[:=]|<\/?(?:think|reasoning)>|encrypted_content/i;
const actionClaim = /\b(?:added|saved|updated|deleted|removed|booked|logged|scheduled|changed|confirmed|paid|sent)\b|保存しました|変更しました|追加しました|削除しました/i;

// Keep possible credential prefixes and action verbs behind the boundary
// until they are complete, even if split across provider frames.
export function previewWriter(requestId: string, emit: LiveChat) {
  let checkedAt = -Infinity;
  let pending = "";
  let recent = "";
  let stopped = false;
  return async (delta: string) => {
    if (stopped) return;
    pending += delta;
    const window = recent + delta;
    recent = window.slice(-128);
    if (sensitive.test(window) || actionClaim.test(window) || pending.length > 16384) {
      stopped = true;
      emit({ type: "reset" });
      return;
    }
    // Keep only the unfinished word (URLs and split credential prefixes
    // included). Avoid scanning backwards through arbitrarily long URLs.
    let end = pending.length;
    while (end && /[a-zA-Z0-9_:./?&=%#@+<>-]/.test(pending[end - 1])) end--;
    const text = pending.slice(0, end);
    if (!text) return;
    pending = pending.slice(text.length);
    if (performance.now() - checkedAt >= 750) {
      // A transient database error disables previews without interrupting
      // inference. The final transaction still checks access independently.
      if (!await turnStillPending(requestId).catch(() => false)) {
        stopped = true;
        emit({ type: "reset" });
        return;
      }
      checkedAt = performance.now();
    }
    emit({ type: "delta", text });
  };
}

export function answerText(result: XaiResult, pending: ReturnType<typeof writeIntents>, hasChanges: boolean, request: string) {
  const activity = pending.some(i => i.operation === "add") &&
    !/\b(?:expense|receipt|bill|payment|hotel|city|flight|train)\b/i.test(request);
  if (activity && /\bi (?:can only|can['’]t|cannot|am unable to|don['’]t have (?:access|the ability))\b.{0,80}\b(?:look|read|search|add|save|edit|modify|change|write)\b/i.test(result.text)) {
    return hasChanges ? "Only the changes with Undo below were saved." :
      "No trip change was made. I can add activities to your backlog or a date. Please give one place name, for example “Add Kumo Coffee to the backlog”.";
  }
  // An unfulfilled write request can end with an ordinary clarification.
  // Replace a success claim if the corresponding tool never committed.
  const guard = pending.length || (!hasChanges && /\b(?:add|save|backlog|yes|don't|don’t)\b/i.test(request) &&
    /\b(?:i|we)(?:['’]ve| have)? (?:added|saved|updated|deleted|removed|scheduled|changed)\b/i.test(result.text) &&
    !/^(?:translate|how (?:do|would) i say)\b/i.test(request.trim()));
  if (guard && /(?:^|[.!?]\s+|\n)(?:(?:i|we)(?:['’]ve| have)?\s+)?(?:successfully\s+)?(?:added|saved|updated|deleted|removed|booked|logged|scheduled|changed|confirmed|paid|sent|done)\b|保存しました|変更しました|追加しました|削除しました/i.test(result.text)) {
    return hasChanges ? "Only the changes with Undo below were saved." : "No trip change was made. Please check the details and try again.";
  }
  if (sensitive.test(result.text)) return "I withheld a reply that may contain private credentials.";
  const sources: string[] = [];
  for (const raw of result.citations) {
    if (sources.length === 5 || isExcludedUrl(raw) || sensitive.test(raw)) continue;
    const url = new URL(raw);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || result.text.includes(raw)) continue;
    if (!sources.includes(url.href)) sources.push(url.href);
  }
  const text = result.text || (hasChanges ? "Check the saved changes below." : "Grok returned no answer. Please try again.");
  return sources.length ? text + "\n\n**Sources**\n" + sources.map(href => "- " + href).join("\n") : text;
}
