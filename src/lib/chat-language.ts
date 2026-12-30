// Shared by single-place offers, list selections and date clarifications.
export const clean = (s: string) => s.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();

export function replyText(text: string) {
  return clean(text)
    .replaceAll("’", "'")
    .replace(/[.!?]+$/, "")
    .trimEnd()
    .replace(/^pl[sz](?=[, ])/, "please")
    .replace(/^((?:can|could|would|will) you )pl[sz] /, "$1please ")
    .replace(/,? (?:thanks|thank you|ty)$/, "")
    .replace(/,? pl[sz]$/, " please")
    .replace(/^(?:actually|on second thought)[, ]+/, "")
    .replace(/^(?:just|only) (?:the )?/, "the ")
    .replace(/^((?:(?:can|could|would|will) you )?(?:please )?(?:add|save|put) )just /, "$1");
}

export const approve =
  /^(?:(?:bro|please|oh|absolutely|ok|okay)[, ]+)?(?:yes|yea|yep|yeah|sure|ok|okay|please do|go ahead|absolutely)(?:,? (?:please|do|go ahead|thanks|please do))?$/;
export const askDay = "Which trip date should I use, or should it go in the backlog?";
const weekdayName = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long" });
const monthName = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long" });

export async function resolveDay(value: string, dates: () => Promise<string[]>) {
  const target = clean(value).replace(/^(?:the|your|my|our|trip) /, "");
  if (target === "backlog" || target === "trip backlog") return { date: null };
  const candidates = (await dates()).filter((date, i) => {
    const day = new Date(date + "T00:00:00Z");
    const weekday = weekdayName.format(day).toLowerCase();
    const month = monthName.format(day).toLowerCase();
    const d = day.getUTCDate();
    return [
      date,
      "day " + (i + 1),
      weekday,
      weekday.slice(0, 3),
      month + " " + d,
      month.slice(0, 3) + " " + d,
    ].includes(target);
  });
  if (candidates.length === 1) return { date: candidates[0] };
  return {
    choices: candidates.slice(0, 5),
    question: candidates.length ? "Which date did you mean — " + candidates.slice(0, 5).join(" or ") + "?" : askDay,
  };
}
