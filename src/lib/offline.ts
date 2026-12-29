import type { Bootstrap, Idea, Stay } from "./contract";
import type { Viewer } from "./flight-people";
import { bookingDocuments, myAssignments, visibleTickets } from "./journey-reservations";
import { personalSchedule, buildJourney, type JourneyItem } from "./journey";
import { mapText, travelRoute } from "./journey-places";

type Source = Pick<Bootstrap, "trip" | "cities" | "stays" | "ideas" | "flights" | "trains" | "documents">;
const lines = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join("\n");
function ticketText(row: Parameters<typeof visibleTickets>[0], viewer?: Viewer) {
  return lines(myAssignments(row, viewer?.me?.id), ...visibleTickets(row).map(r => lines(r.confirmation, r.notes)));
}
const hotel = (stay: Stay, viewer?: Viewer) => lines(stay.name, stay.proposedStay ? "Proposed stay · booking unconfirmed" : null, mapText(stay.mapUrl),
  ticketText(stay, viewer) || "No hotel notes saved");
const idea = (row: Idea, viewer?: Viewer) => {
  const route = travelRoute(row);
  return lines(row.title, row.area, route ? [route.from, route.to].filter(Boolean).join(" → ") : mapText(row.mapUrl),
    row.category === "travel" ? ticketText(row, viewer) : row.notes);
};

function describe(item: JourneyItem, viewer?: Viewer) {
  const time = item.time ? item.time + "  " : "";
  switch (item.kind) {
    case "hotel":
      return (
        time +
        { in: "Check in", out: "Check out", start: "Start", night: "Stay" }[item.phase] +
        " · " +
        hotel(item.stay, viewer)
      );
    case "idea":
      return time + idea(item.idea, viewer);
    case "flight": {
      const f = item.flight;
      return lines(
        (item.arrival ? "Arrival · " : "") + item.label + " · " + f.airline,
        [f.fromPlace, f.departAt].join(" ") + " → " + [f.toPlace, f.arriveAt].join(" "),
        f.travelers,
        ticketText(f, viewer),
      );
    }
    case "train": {
      const t = item.train;
      return lines(
        (item.arrival ? "Arrival · " : "") + item.label,
        [t.origin, t.date, t.departTime].join(" ") + " → " + [t.destination, t.arriveDate, t.arriveTime].join(" "),
        t.travelers,
        ticketText(t, viewer),
      );
    }
  }
}

// Only display text and a transient selection list leave this projection.
export function offlineChoices(source: Source) {
  const files = new Map<string, string>();
  for (const doc of source.documents) {
    // The folder is already permission-scoped. Attached booking files must
    // also belong to this Journey and a visible reservation below.
    if (doc.attachedKind === "flight" || doc.attachedKind === "train" || doc.attachedKind === "stay" ||
        (doc.attachedKind === "idea" && !source.ideas.some(i => i.id === doc.attachedId && i.category !== "travel"))) continue;
    if (doc.kind === "file" && doc.imageId) files.set(doc.imageId, doc.name);
  }
  for (const row of [...source.ideas, ...source.stays, ...source.flights, ...source.trains]) {
    const booking = !("title" in row) || row.category === "travel";
    if (!booking && "title" in row && row.confirmationImageId) {
      files.set(row.confirmationImageId, row.title + " · Confirmation");
    }
    const label =
      "title" in row
        ? row.title
        : "name" in row
          ? row.name
          : "flightNumber" in row
            ? row.flightNumber
            : row.trainName;
    for (const doc of booking ? bookingDocuments(row) : row.documents) files.set(doc.id, [label, doc.name].filter(Boolean).join(" · "));
  }
  return Array.from(files, ([id, name]) => ({ id, name }));
}

export function essentials(input: Source, viewer?: Viewer) {
  const source = personalSchedule(input, viewer);
  const { days, backlog, review } = buildJourney(source);
  return {
    choices: offlineChoices(source),
    plan: {
      name: source.trip.name,
      days: days.map((day) => ({ date: day.date, rows: day.items.map(item => describe(item, viewer)) })),
      stays: source.stays.map((s) => lines(hotel(s, viewer), [s.checkIn, s.checkOut].filter(Boolean).join(" → "))),
      backlog: backlog.map(row => idea(row, viewer)),
      review: review.length,
    },
  };
}
