import { beforeEach, describe, expect, it, vi } from "vitest";
import { restoreTo, undoChange } from "../src/lib/changes";
import { parseSavedEmail, stripForwardedEmailHeaders } from "../src/lib/email-text";
import { previewImport } from "../src/lib/import-plan";
import { createTrain, deleteTrain, listTrains, updateTrain } from "../src/lib/trains";
import { formatTrainLeg, trainsOnDay } from "../src/lib/train-display";
import { looksLikeTrainTicket, parseTrainTicket } from "../src/lib/train-import";
import type { City, Train } from "../src/lib/contract";
import { completed, messageOutput } from "./stub";

const joel = { name: "Joel", via: "app" as const };

const SMART_EX = [
  "Smart EX",
  "Reservation No. 1234-5678",
  "Nozomi 23",
  "2027-05-12",
  "Hakata 10:12 → Shin-Osaka 12:47",
  "Car 8 Seat 12A",
].join("\n");

const EKI_NET = [
  "JR East Eki-net",
  "Reservation number E123456789",
  "Hayabusa 15",
  "Date: 2027-05-20",
  "From: Tokyo",
  "To: Shin-Hakodate-Hokuto",
  "Departure 09:20",
  "Arrival 13:15",
  "Car 5 Seat 7A",
].join("\n");

function city(partial: Partial<City> & Pick<City, "id" | "name">): City {
  return {
    region: "",
    latitude: null,
    longitude: null,
    timeZone: "Asia/Tokyo",
    startDate: null,
    endDate: null,
    dayCount: 1,
    notes: "",
    sortOrder: 0,
    isSample: false,
    updatedBy: null,
    ...partial,
  };
}

function train(partial: Partial<Train> & Pick<Train, "id" | "origin" | "destination">): Train {
  return {
    date: null,
    departTime: null,
    arriveTime: null,
    arriveDate: null,
    seat: "",
    trainName: "",
    trainNumber: "",
    car: "",
    confirmation: "",
    confirmationUrl: null,
    documents: [],
    notes: "",
    travelers: "",
    updatedBy: null,
    ...partial,
  };
}

describe("trains", () => {
  beforeEach(async () => {
    await restoreTo(1, null);
  });

  it("adds, edits and undoes a train", async () => {
    const made = await createTrain(
      {
        origin: "Hakone",
        destination: "Kyoto",
        date: "2027-05-14",
        departTime: "10:12",
        arriveTime: "12:47",
        seat: "7A",
        confirmation: "HX123",
      },
      joel,
    );
    expect(made.value).toMatchObject({
      origin: "Hakone",
      destination: "Kyoto",
      date: "2027-05-14",
      departTime: "10:12",
      arriveTime: "12:47",
      seat: "7A",
    });
    await updateTrain(made.value.id, { notes: "Window seat" }, joel);
    expect((await listTrains())[0]?.notes).toBe("Window seat");
    const gone = await deleteTrain(made.value.id, joel);
    expect(await listTrains()).toHaveLength(0);
    await undoChange(gone!.changeId!, "Joel");
    expect((await listTrains())[0]?.destination).toBe("Kyoto");
  });

  it("reads Smart EX and Eki-net confirmations as trains", async () => {
    const previous = process.env.XAI_API_KEY;
    delete process.env.XAI_API_KEY;
    try {
      expect(parseTrainTicket(SMART_EX)).toMatchObject({
        kind: "train",
        fromPlace: "Hakata",
        toPlace: "Shin-Osaka",
        seat: "12A",
        trainName: "Nozomi",
        trainNumber: "23",
        confirmation: "1234-5678",
      });
      const smart = await previewImport({ text: SMART_EX, imageDataUrl: null, sessionHash: "train-smart-ex" });
      expect(smart.items).toHaveLength(1);
      expect(smart.items[0]).toMatchObject({
        kind: "train",
        fromPlace: "Hakata",
        toPlace: "Shin-Osaka",
        departAt: "2027-05-12T10:12:00",
        arriveAt: "2027-05-12T12:47:00",
      });
      const eki = await previewImport({ text: EKI_NET, imageDataUrl: null, sessionHash: "train-eki-net" });
      expect(eki.items[0]).toMatchObject({
        kind: "train",
        fromPlace: "Tokyo",
        toPlace: "Shin-Hakodate-Hokuto",
        seat: "7A",
        confirmation: "E123456789",
      });
      expect((await listTrains()).length).toBe(0);
    } finally {
      if (previous === undefined) delete process.env.XAI_API_KEY;
      else process.env.XAI_API_KEY = previous;
    }
  });

  it("does not classify Japanese Lawson Ticket concert notices as trains while keeping Japanese Shinkansen tickets as trains", async () => {
    const lawsonConcert = [
      "[ローチケ]購入完了のお知らせ",
      "公演名：ASIAN KUNG-FU GENERATION 30th Anniversary Tour",
      "公演日：2027年2月19日 (Fri) 開場 17:30 / 開演 18:30",
      "会場名：カナモトホール (札幌市民ホール) Kanamoto Hall (Sapporo)",
      "座席：1階 12列 14番",
      "予約番号：9351958350",
      "料金：6,600円",
      "株式会社ローソンエンタテインメント 東京都品川区大崎1-11-2",
    ].join("\n");

    const jpShinkansen = [
      "スマートEX ご予約完了のお知らせ",
      "新幹線 のぞみ23号",
      "2027-05-12",
      "東京駅 10:12 → 新大阪駅 12:47",
      "8号車 12A",
      "予約番号：1234-5678",
    ].join("\n");

    expect(looksLikeTrainTicket(lawsonConcert)).toBe(false);
    expect(parseTrainTicket(lawsonConcert)).toBeNull();

    expect(looksLikeTrainTicket(jpShinkansen)).toBe(true);
    expect(parseTrainTicket(jpShinkansen)).toMatchObject({
      kind: "train",
      fromPlace: "東京",
      toPlace: "新大阪",
      seat: "12A",
      car: "8",
      trainNumber: "23",
    });

    const previous = process.env.XAI_API_KEY;
    delete process.env.XAI_API_KEY;
    try {
      const concertPreview = await previewImport({
        text: lawsonConcert,
        imageDataUrl: null,
        sessionHash: "concert-not-train",
      });
      expect(concertPreview.items).toHaveLength(1);
      expect(concertPreview.items[0]).toMatchObject({
        kind: "idea",
        category: "events",
        city: "Sapporo",
        checkIn: "2027-02-19",
        startTime: "18:30",
      });
    } finally {
      if (previous === undefined) delete process.env.XAI_API_KEY;
      else process.env.XAI_API_KEY = previous;
    }
  });

  it("parses a forwarded Smart EX reminder email without picking up email headers or metadata clocks", async () => {
    const body = [
      "Membership ID: 8949252342",
      "",
      "Thank you for using this service.",
      "This email is to inform you of the reservation for today.",
      "*This email is sent according to the information as of 2025/03/23 08:42. (Note that the time listed below does not reflect the operation status such as delays and suspension.)",
      "",
      "-Reservation details",
      "Reservation number:2003",
      "Departure date: Mar 23, 2025",
      "Kyoto(10:01)-->NOZOMI 6-->Tokyo(12:15)",
      "Series N700 with 16 cars ",
      "Green",
      "Car.9 Seat.1-D",
      "",
      "-Service Information",
      "Status of NOZOMI 6",
      "https://traininfo.jr-central.co.jp/shinkansen/sp/en/ti07.html?traintype=6&train=6",
      "Your reservation is seats with an oversized baggage area.",
      "https://smart-ex.jp/en/entraining/oversized-baggage/",
      "",
      "-IC Card for Boarding",
      "1.JE80F-0250-3072-2773",
      'Touch your IC card and pick up your "Seat Information".',
    ].join("\n");

    const gmailForward = [
      "---------- Forwarded message ---------",
      "From: <yoyaku@expy.jp>",
      "Date: Sun, Mar 23, 2025 at 4:43 AM",
      "Subject: Notice of Reservation Service",
      "To: <jayrodwade98@gmail.com>",
      "",
      body,
    ].join("\n");

    const expected = {
      kind: "train",
      title: "Nozomi 6",
      fromPlace: "Kyoto",
      toPlace: "Tokyo",
      departAt: "2025-03-23T10:01:00",
      arriveAt: "2025-03-23T12:15:00",
      trainName: "Nozomi",
      trainNumber: "6",
      car: "9",
      seat: "1D",
      confirmation: "2003",
      url: null,
      notes: "Green Car · Oversized baggage area · IC card boarding",
    };

    const previous = process.env.XAI_API_KEY;
    delete process.env.XAI_API_KEY;
    try {
      const saved = parseSavedEmail(`Subject: Fwd: Notice of Reservation Service\n\n${gmailForward}`);
      expect(saved.body).toContain("Kyoto(10:01)-->NOZOMI 6-->Tokyo(12:15)");
      expect(parseTrainTicket(saved.body)).toMatchObject(expected);
      expect(stripForwardedEmailHeaders(EKI_NET)).toContain("From: Tokyo");

      const preview = await previewImport({
        text: saved.body,
        imageDataUrl: null,
        sessionHash: "train-smart-ex-forwarded",
      });
      expect(preview.items).toHaveLength(1);
      expect(preview.items[0]).toMatchObject(expected);

      vi.stubGlobal("fetch", async () =>
        Response.json(
          completed([
            messageOutput(
              JSON.stringify({
                items: [
                  {
                    kind: "train",
                    title: "NOZOMI 6",
                    city: null,
                    notes: "",
                    url: "https://smart-ex.jp/en/entraining/oversized-baggage/",
                    checkIn: null,
                    checkOut: null,
                    checkInTime: null,
                    checkOutTime: null,
                    startTime: null,
                    category: null,
                    area: null,
                    airline: null,
                    flightNumber: null,
                    fromPlace: "yoyaku@expy.jp",
                    toPlace: "jayrodwade98@gmail.com",
                    departAt: "2025-03-23T10:01:00",
                    arriveAt: "2025-03-23T12:15:00",
                    confirmation: "Service",
                    travelers: null,
                    seat: "Seat.1-D",
                    trainName: "NOZOMI 6",
                    trainNumber: null,
                    car: "Car.9",
                  },
                ],
              }),
            ),
          ]),
        ),
      );
      process.env.XAI_API_KEY = "test-xai-key";
      const llm = await previewImport({
        text: gmailForward,
        imageDataUrl: null,
        sessionHash: "train-smart-ex-llm-repair",
      });
      expect(llm.demo).toBe(false);
      expect(llm.items).toHaveLength(1);
      expect(llm.items[0]).toMatchObject(expected);
    } finally {
      vi.unstubAllGlobals();
      if (previous === undefined) delete process.env.XAI_API_KEY;
      else process.env.XAI_API_KEY = previous;
    }
  });

  it("reads a real round-trip Tigerair Taiwan confirmation as two flights without triggering WhatsApp cleaning or train parsing", async () => {
    const realTigerair = [
      "---------- Forwarded message ----------",
      'From: "台灣虎航"',
      "Date: Sat, 28 Feb 2026 21:55:09 -0600",
      "Subject: Confirmation from Tigerair Taiwan Z7R17Z",
      "To:",
      "",
      "台灣虎航行程確認單 Z7R17Z",
      "Booking Confirmation",
      "*Booking Reference：Z7R17Z*",
      "Issue Date：2026/01/19",
      "*Passenger name*",
      "* MR JARROD JAMES WADE *",
      "Flight Information",
      "Departing tigerlight",
      "Flight Number",
      "IT212",
      "Departure",
      "TPE Taiwan Taoyuan International Airport",
      "2026-03-06 14:40 PM",
      "Terminal 1",
      "Arrival",
      "KIX Kansai International Airport",
      "2026-03-06 17:55 PM",
      "Terminal 1",
      "Manage Booking",
      "Returning tigerlight",
      "Flight Number",
      "IT211",
      "Departure",
      "KIX Kansai International Airport",
      "2026-03-10 11:30 AM",
      "Terminal 1",
      "Arrival",
      "TPE Taiwan Taoyuan International Airport",
      "2026-03-10 13:50 PM",
      "Terminal 1",
      "Manage Booking",
      "Important information",
      "The check-in counter at MFM airport is closed 60 minutes prior to scheduled takeoff.",
      "In such an event, his or her parent or custodian shall stay at the airport until the minor's flight takes off.",
    ].join("\n");

    expect(parseTrainTicket(realTigerair)).toBeNull();

    const previousKey = process.env.XAI_API_KEY;
    delete process.env.XAI_API_KEY;
    try {
      const preview = await previewImport({
        text: realTigerair,
        imageDataUrl: null,
        sessionHash: "flight-tigerair-roundtrip",
      });
      expect(preview.whatsapp).toBe(false);
      expect(preview.items).toHaveLength(2);
      // Keep the printed passenger for review. A first-name-only profile
      // cannot automatically claim a different full passenger identity.
      const printed = realTigerair.match(/MR [A-Z]+ [A-Z]+ [A-Z]+/)![0];
      expect(preview.items.map(i => i.participantIds)).toEqual([undefined, undefined]);
      expect(preview.items[0]).toMatchObject({
        kind: "flight",
        airline: "Tigerair Taiwan",
        flightNumber: "IT212",
        fromPlace: "TPE Taipei",
        toPlace: "KIX Osaka",
        departAt: "2026-03-06T14:40:00",
        arriveAt: "2026-03-06T17:55:00",
        confirmation: "Z7R17Z",
        travelers: printed,
      });
      expect(preview.items[1]).toMatchObject({
        kind: "flight",
        airline: "Tigerair Taiwan",
        flightNumber: "IT211",
        fromPlace: "KIX Osaka",
        toPlace: "TPE Taipei",
        departAt: "2026-03-10T11:30:00",
        arriveAt: "2026-03-10T13:50:00",
        confirmation: "Z7R17Z",
        travelers: printed,
      });

      // Even if the LLM omits IATA codes, classifyTrain must keep a flight as a flight.
      vi.stubGlobal("fetch", async () =>
        Response.json(
          completed([
            messageOutput(
              JSON.stringify({
                items: [
                  {
                    kind: "flight",
                    title: "Tigerair Taiwan IT212",
                    city: null,
                    notes: "",
                    url: null,
                    checkIn: null,
                    checkOut: null,
                    checkInTime: null,
                    checkOutTime: null,
                    startTime: null,
                    category: null,
                    area: null,
                    airline: "Tigerair Taiwan",
                    flightNumber: "IT212",
                    fromPlace: "Taipei",
                    toPlace: "Osaka",
                    departAt: "2026-03-06T14:40:00",
                    arriveAt: "2026-03-06T17:55:00",
                    confirmation: "Z7R17Z",
                    travelers: "Jarrod",
                    seat: null,
                    trainName: null,
                    trainNumber: null,
                    car: null,
                  },
                ],
              }),
            ),
          ]),
        ),
      );
      process.env.XAI_API_KEY = "test-xai-key";
      const llm = await previewImport({
        text: realTigerair,
        imageDataUrl: null,
        sessionHash: "flight-tigerair-llm",
      });
      expect(llm.demo).toBe(false);
      expect(llm.items).toHaveLength(1);
      expect(llm.items[0]).toMatchObject({
        kind: "flight",
        airline: "Tigerair Taiwan",
        flightNumber: "IT212",
        confirmation: "Z7R17Z",
      });
    } finally {
      vi.unstubAllGlobals();
      if (previousKey === undefined) delete process.env.XAI_API_KEY;
      else process.env.XAI_API_KEY = previousKey;
    }
  });
});
