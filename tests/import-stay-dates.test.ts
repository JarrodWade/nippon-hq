import { expect, it } from "vitest";
import { isSingleStaySource, parseLabeledStayDates } from "../src/lib/dates";

const dates = { tripYear: 2031, tripMonth: 4 };
const first = "Hotel: Harbor Inn\nCheck-in: April 3\nCheckout: April 5";

it("uses a labeled date only when one hotel was extracted from its source", () => {
  expect(isSingleStaySource(first, 2)).toBe(false);
  expect(isSingleStaySource(first, 1)).toBe(true);
  expect(parseLabeledStayDates(first, dates)).toEqual({ checkIn: "2031-04-03", checkOut: "2031-04-05" });
});

it.each([
  first + "\nCheck in: April 8\nCheck-out: April 11",
  "Check-in: April 3\nCheckout: April 5\nCheckout: April 8",
  "Check-in: April 3\nCheck-in: April 7\nCheck-out: April 8",
  "Hotel: Harbor Inn\nCheck-in: April 3\nProperty: Maple Lodge\nCheckout: April 9",
  "Harbor Inn\nCheck-in: April 3\nMaple Lodge\nCheckout: April 9",
  "Andaz Tokyo\nCheck-in: April 3\nMaple Lodge\nCheckout: April 9",
  "Hotel: Harbor Inn\nHotel: Maple Lodge\nCheck-in: April 7\nCheckout: April 9",
  "Hotel: Harbor Inn | Hotel: Maple Lodge\nCheck-in: April 7\nCheckout: April 9",
  "Hotel: Harbor Inn\nCheck-in: April 3\nHotel: Harbor Inn\nCheckout: April 9",
  first + "\nチェックイン：4月7日\nチェックアウト：4月9日",
])("leaves dates unset for ambiguous whole-document evidence %#", text => {
  expect(isSingleStaySource(text)).toBe(false);
  expect(parseLabeledStayDates(text, dates)).toEqual({ checkIn: null, checkOut: null });
});

it("keeps a single screenshot's next-line dates and partial bookings", () => {
  const header = "Hotel reservation\nYou're booked at Kyoto Garden Inn\nKyoto Garden Inn\nConfirmation #12345";
  const partial = header + "\nCheck-in\nThu, Apr 3";
  expect(parseLabeledStayDates(partial, dates)).toEqual({ checkIn: "2031-04-03", checkOut: null });
  expect(parseLabeledStayDates(partial + "\nCheck out\nSat, Apr 5", dates))
    .toEqual({ checkIn: "2031-04-03", checkOut: "2031-04-05" });
});
