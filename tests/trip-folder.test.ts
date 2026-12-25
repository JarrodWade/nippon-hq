import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { GET as bootstrap } from "../src/app/api/bootstrap/route";
import { DELETE as removeDocument, GET as readDocument, PATCH as patchDocument } from "../src/app/api/documents/[id]/route";
import { POST as addDocument } from "../src/app/api/documents/route";
import { GET as readImage } from "../src/app/api/images/[id]/route";
import { POST as importPreview } from "../src/app/api/import/route";
import { POST as createStay } from "../src/app/api/stays/route";
import { parseSavedEmail } from "../src/lib/email-text";
import { extractPdfText, pdfWithText } from "../src/lib/pdf-text";
import { mutateHeaders, openTestSession, readHeaders } from "./helpers";

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x43, 0x00]);

describe("trip documents folder", () => {
  it("reads text from a simple PDF and a saved email", () => {
    const pdf = pdfWithText("Hotel: Park Hyatt Tokyo");
    expect(extractPdfText(pdf)).toContain("Park Hyatt Tokyo");
    const bomb = deflateSync(Buffer.alloc(2_000_000, 0x41));
    const packed = Buffer.concat([
      Buffer.from(`%PDF-1.1\n1 0 obj << /Length ${bomb.length} >> stream\n`),
      bomb,
      Buffer.from("\nendstream\nendobj\n"),
    ]);
    expect(extractPdfText(packed).length).toBeLessThanOrEqual(20_000);
    expect(parseSavedEmail("Subject: Andaz Tokyo\n\nCheck-in 2027-05-12", "booking.eml")).toEqual({
      name: "Andaz Tokyo",
      body: "Check-in 2027-05-12",
    });
  });

  it("stores a waiting PDF, photo, and email on the trip", async () => {
    const cookie = await openTestSession("Jarrod");
    const pdf = pdfWithText("Hotel: Park Hyatt Tokyo\nNH 61 HND CTS");
    const form = new FormData();
    form.append("file", new File([new Uint8Array(pdf)], "folio.pdf", { type: "application/pdf" }));
    form.append("file", new File([JPEG], "ticket.jpg", { type: "image/jpeg" }));
    const docx = Buffer.concat([Buffer.from("PK\u0003\u0004"), Buffer.from("word/document.xml hotel confirmation")]);
    form.append(
      "file",
      new File([docx], "folio.docx", {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      }),
    );
    const uploaded = await addDocument(
      new Request("http://local/api/documents", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": "trip-nippon-v3" },
        body: form,
      }),
    );
    expect(uploaded.status).toBe(200);
    const files = (await uploaded.json()) as { documents: { id: string; status: string; imageId: string }[] };
    expect(files.documents).toHaveLength(3);
    expect(files.documents.every((doc) => doc.status === "waiting")).toBe(true);

    const emailText = `Hotel: Park Hyatt Tokyo\n${"Booking details. ".repeat(300)}\nCheck-in 2027-05-12`;
    const email = await addDocument(
      new Request("http://local/api/documents", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({ text: emailText }),
      }),
    );
    expect(email.status).toBe(200);
    const savedEmail = (await email.json()) as { document: { id: string } };
    const emailPreview = await readDocument(
      new Request(`http://local/api/documents/${savedEmail.document.id}`, { headers: readHeaders(cookie) }),
      { params: Promise.resolve({ id: savedEmail.document.id }) },
    );
    expect(await emailPreview.json()).toMatchObject({ document: { body: emailText } });

    const opened = await bootstrap(new Request("http://local/api/bootstrap", { headers: readHeaders(cookie) }));
    const body = (await opened.json()) as { documents: { name: string; status: string; kind: string }[] };
    expect(body.documents.some((doc) => doc.kind === "email" && doc.status === "waiting")).toBe(true);
    expect(body.documents.filter((doc) => doc.status === "waiting").length).toBeGreaterThanOrEqual(3);

    const imageId = files.documents.find((doc) => doc.imageId)?.imageId;
    const photo = await readImage(new Request(`http://local/api/images/${imageId}`, { headers: readHeaders(cookie) }), {
      params: Promise.resolve({ id: imageId! }),
    });
    expect(photo.status).toBe(200);
  });

  it("reviews a waiting PDF through import and can leave it in Documents", async () => {
    const cookie = await openTestSession("Jarrod");
    const previous = process.env.XAI_API_KEY;
    delete process.env.XAI_API_KEY;
    try {
      const form = new FormData();
      form.append("file", new File([new Uint8Array(pdfWithText("Hotel: Park Hyatt Tokyo"))], "stay.pdf", { type: "application/pdf" }));
      const uploaded = await addDocument(
        new Request("http://local/api/documents", {
          method: "POST",
          headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": "trip-nippon-v3" },
          body: form,
        }),
      );
      const saved = (await uploaded.json()) as { document: { id: string; imageId: string; name: string; mime: string } };
      const previewForm = new FormData();
      previewForm.append("documentId", saved.document.id);
      const preview = await importPreview(
        new Request("http://local/api/import", {
          method: "POST",
          headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": "trip-nippon-v3" },
          body: previewForm,
        }),
      );
      expect(preview.status).toBe(200);
      const reviewed = (await preview.json()) as {
        items: { kind: string; title: string }[];
        documents: { id: string; category: string | null }[];
      };
      expect(reviewed.items[0]?.kind).toBe("hotel");
      expect(reviewed.documents[0]?.id).toBe(saved.document.id);
      expect(reviewed.documents[0]?.category).toBe("stay");

      const kept = await patchDocument(
        new Request(`http://local/api/documents/${saved.document.id}`, {
          method: "PATCH",
          headers: mutateHeaders(cookie),
          body: JSON.stringify({ status: "kept", category: "stay" }),
        }),
        { params: Promise.resolve({ id: saved.document.id }) },
      );
      expect(kept.status).toBe(200);
      const keptBody = (await kept.json()) as { document: { status: string; category: string | null } };
      expect(keptBody.document.status).toBe("kept");
      expect(keptBody.document.category).toBe("stay");

      const trip = await bootstrap(new Request("http://local/api/bootstrap", { headers: readHeaders(cookie) }));
      const { cities } = (await trip.json()) as { cities: { id: string; name: string }[] };
      const tokyo = cities.find((city) => city.name === "Tokyo")!;
      const stay = await createStay(
        new Request("http://local/api/stays", {
          method: "POST",
          headers: mutateHeaders(cookie),
          body: JSON.stringify({
            cityId: tokyo.id,
            name: "Park Hyatt Tokyo",
            checkIn: "2027-05-12",
            checkOut: "2027-05-14",
          }),
        }),
      );
      expect(stay.status).toBe(200);
      const created = (await stay.json()) as { stay: { documents: { id: string }[]; checkIn: string | null } };
      expect(created.stay.documents).toEqual([]);
      expect(created.stay.checkIn).toBe("2027-05-12");

      const opened = await bootstrap(new Request("http://local/api/bootstrap", { headers: readHeaders(cookie) }));
      const folder = (await opened.json()) as { documents: { id: string; status: string; category: string | null }[] };
      expect(folder.documents.some((doc) => doc.id === saved.document.id && doc.category === "stay")).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.XAI_API_KEY;
      else process.env.XAI_API_KEY = previous;
    }
  });

  it("accepts a PDF on the manual import sheet", async () => {
    const cookie = await openTestSession("Jarrod");
    const previous = process.env.XAI_API_KEY;
    delete process.env.XAI_API_KEY;
    try {
      const form = new FormData();
      form.append("image", new File([new Uint8Array(pdfWithText("Hotel: Park Hyatt Tokyo"))], "stay.pdf", { type: "application/pdf" }));
      const response = await importPreview(
        new Request("http://local/api/import", {
          method: "POST",
          headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": "trip-nippon-v3" },
          body: form,
        }),
      );
      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        items: { kind: string }[];
        documents: { id: string; mime: string; status: string; category: string | null }[];
      };
      expect(body.items[0]?.kind).toBe("hotel");
      expect(body.documents[0]?.mime).toBe("application/pdf");
      expect(body.documents[0]?.status).toBe("kept");
      expect(body.documents[0]?.category).toBe("stay");

      const opened = await bootstrap(new Request("http://local/api/bootstrap", { headers: readHeaders(cookie) }));
      const folder = (await opened.json()) as { documents: { id: string; mime: string; category: string | null }[] };
      expect(folder.documents.some((doc) => doc.id === body.documents[0]?.id && doc.category === "stay")).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.XAI_API_KEY;
      else process.env.XAI_API_KEY = previous;
    }
  });

  it("saves a pasted flight email in Documents under Flight", async () => {
    const cookie = await openTestSession("Jarrod");
    const previous = process.env.XAI_API_KEY;
    delete process.env.XAI_API_KEY;
    try {
      const form = new FormData();
      form.set("text", "NH 61 HND CTS");
      const response = await importPreview(
        new Request("http://local/api/import", {
          method: "POST",
          headers: { "sec-fetch-site": "same-origin", cookie, "x-nippon-trip": "trip-nippon-v3" },
          body: form,
        }),
      );
      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        items: { kind: string }[];
        documents: { kind: string; category: string | null; status: string }[];
      };
      expect(body.items[0]?.kind).toBe("flight");
      expect(body.documents[0]?.kind).toBe("email");
      expect(body.documents[0]?.category).toBe("flight");
      expect(body.documents[0]?.status).toBe("kept");
    } finally {
      if (previous === undefined) delete process.env.XAI_API_KEY;
      else process.env.XAI_API_KEY = previous;
    }
  });

  it("lets a member remove a document", async () => {
    const cookie = await openTestSession("Jarrod");
    const added = await addDocument(
      new Request("http://local/api/documents", {
        method: "POST",
        headers: mutateHeaders(cookie),
        body: JSON.stringify({ text: "Travel insurance policy" }),
      }),
    );
    const saved = (await added.json()) as { document: { id: string } };
    const gone = await removeDocument(
      new Request(`http://local/api/documents/${saved.document.id}`, {
        method: "DELETE",
        headers: mutateHeaders(cookie),
      }),
      { params: Promise.resolve({ id: saved.document.id }) },
    );
    expect(gone.status).toBe(200);
  });
});
