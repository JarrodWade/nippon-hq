import type { Bootstrap, Idea, Stay } from "./contract";
import type { Viewer } from "./flight-people";
import { buildJourney, type JourneyItem } from "./journey";
import { mapText, travelRoute } from "./journey-places";

type Source = Pick<Bootstrap, "trip" | "cities" | "stays" | "ideas" | "flights" | "trains" | "documents">;
const lines = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join("\n");
const hotel = (stay: Stay) => lines(stay.name, mapText(stay.mapUrl), stay.notes || "No hotel notes saved");
const idea = (row: Idea) => {
  const route = travelRoute(row);
  return lines(row.title, row.area, route ? [route.from, route.to].filter(Boolean).join(" → ") : mapText(row.mapUrl), row.notes);
};

function describe(item: JourneyItem) {
  const time = item.time ? item.time + "  " : "";
  switch (item.kind) {
    case "hotel":
      return (
        time +
        { in: "Check in", out: "Check out", start: "Start", night: "Stay" }[item.phase] +
        " · " +
        hotel(item.stay)
      );
    case "idea":
      return time + idea(item.idea);
    case "flight": {
      const f = item.flight;
      return lines(
        (item.arrival ? "Arrival · " : "") + item.label + " · " + f.airline,
        [f.fromPlace, f.departAt].join(" ") + " → " + [f.toPlace, f.arriveAt].join(" "),
        f.confirmation,
        f.travelers,
        f.notes,
      );
    }
    case "train": {
      const t = item.train;
      return lines(
        (item.arrival ? "Arrival · " : "") + item.label,
        [t.origin, t.date, t.departTime].join(" ") + " → " + [t.destination, t.arriveDate, t.arriveTime].join(" "),
        t.car && "Car " + t.car,
        t.seat && "Seat " + t.seat,
        t.confirmation,
        t.travelers,
        t.notes,
      );
    }
  }
}

// Only display text and a transient selection list leave this projection.
export function essentials(source: Source, viewer?: Viewer) {
  const { days, backlog, review } = buildJourney(source, viewer);
  const files = new Map<string, string>();
  for (const doc of source.documents) {
    if (doc.kind === "file" && doc.imageId) files.set(doc.imageId, doc.name);
  }
  for (const row of [...source.ideas, ...source.stays, ...source.flights, ...source.trains]) {
    if ("confirmationImageId" in row && row.confirmationImageId) {
      files.set(row.confirmationImageId, ("title" in row ? row.title : row.name) + " · Confirmation");
    }
    const label =
      "title" in row
        ? row.title
        : "name" in row
          ? row.name
          : "flightNumber" in row
            ? row.flightNumber
            : row.trainName;
    for (const doc of row.documents) files.set(doc.id, [label, doc.name].filter(Boolean).join(" · "));
  }
  return {
    choices: Array.from(files, ([id, name]) => ({ id, name })),
    plan: {
      name: source.trip.name,
      days: days.map((day) => ({ date: day.date, rows: day.items.map(describe) })),
      stays: source.stays.map((s) => lines(hotel(s), [s.checkIn, s.checkOut].filter(Boolean).join(" → "))),
      backlog: backlog.map(idea),
      review: review.length,
    },
  };
}
