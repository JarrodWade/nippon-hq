import { describe, expect, it } from "vitest";
import { GET as bootstrap } from "../src/app/api/bootstrap/route";
import { POST as addDocument } from "../src/app/api/documents/route";
import { POST as createFlight } from "../src/app/api/flights/route";
import { POST as createStay } from "../src/app/api/stays/route";
import { pdfWithText } from "../src/lib/pdf-text";
import { listCities } from "../src/lib/plan";
import { mutateHeaders, openTestSession, readHeaders } from "./helpers";

describe("document auto attach", () => {
  it("attaches a clear stay PDF and still keeps it in Documents", async () => {
    const cookie = await openTestSession("Jarrod");
    const tokyo = (await listCities()).find((city) => city.name === "Tokyo")!;
    const created = await createStay(
      new Request("http://local/api/stays", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({ cityId: tokyo.id, name: "Attach Hyatt Test" }),
      }),
    );
    expect(created.status).toBe(200);
    const stay = (await created.json()) as { stay: { id: string } };

    const form = new FormData();
    form.append("file", new File([new Uint8Array(pdfWithText("Hotel: Attach Hyatt Test"))], "folio.pdf", { type: "application/pdf" }));
    const uploaded = await addDocument(
      new Request("http://local/api/documents", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": "trip-nippon-v3" },
        body: form,
      }),
    );
    expect(uploaded.status).toBe(200);
    const saved = (await uploaded.json()) as {
      document: { id: string; status: string; attachedKind: string | null; attachedId: string | null };
    };
    expect(saved.document.status).toBe("kept");
    expect(saved.document.attachedKind).toBe("stay");
    expect(saved.document.attachedId).toBe(stay.stay.id);

    const opened = await bootstrap(new Request("http://local/api/bootstrap", { headers: readHeaders(cookie) }));
    const body = (await opened.json()) as {
      documents: { id: string }[];
      stays: { id: string; documents: { name: string }[] }[];
    };
    expect(body.documents.some((doc) => doc.id === saved.document.id)).toBe(true);
    expect(body.stays.find((row) => row.id === stay.stay.id)?.documents.some((doc) => doc.name === "folio.pdf")).toBe(true);
  });

  it("leaves an unclear file in Documents for review and does not create a stay", async () => {
    const cookie = await openTestSession("Jarrod");
    const form = new FormData();
    form.append(
      "file",
      new File([new Uint8Array(pdfWithText("Hotel: Mystery Inn"))], "unknown.pdf", { type: "application/pdf" }),
    );
    const uploaded = await addDocument(
      new Request("http://local/api/documents", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": "trip-nippon-v3" },
        body: form,
      }),
    );
    const saved = (await uploaded.json()) as { document: { status: string; attachedKind: string | null } };
    expect(saved.document.status).toBe("waiting");
    expect(saved.document.attachedKind).toBeNull();

    const opened = await bootstrap(new Request("http://local/api/bootstrap", { headers: readHeaders(cookie) }));
    const body = (await opened.json()) as { stays: { name: string }[] };
    expect(body.stays.some((stay) => stay.name.includes("Mystery Inn"))).toBe(false);
  });

  it("attaches a matching flight email without creating another flight", async () => {
    const cookie = await openTestSession("Jarrod");
    const created = await createFlight(
      new Request("http://local/api/flights", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({
          airline: "NH",
          flightNumber: "99",
          fromPlace: "HND",
          toPlace: "CTS",
          confirmation: "ZXCVB2",
        }),
      }),
    );
    expect(created.status).toBe(200);

    const added = await addDocument(
      new Request("http://local/api/documents", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({ text: "NH 99 HND CTS confirmation ZXCVB2" }),
      }),
    );
    const saved = (await added.json()) as { document: { status: string; attachedKind: string | null } };
    expect(saved.document.status).toBe("kept");
    expect(saved.document.attachedKind).toBe("flight");

    const opened = await bootstrap(new Request("http://local/api/bootstrap", { headers: readHeaders(cookie) }));
    const body = (await opened.json()) as { flights: { flightNumber: string }[] };
    expect(body.flights.filter((flight) => flight.flightNumber === "99")).toHaveLength(1);
  });
});
