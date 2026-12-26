import { beforeEach, describe, expect, it } from "vitest";
import { restoreTo, undoChange } from "../src/lib/changes";
import { previewImport } from "../src/lib/import-plan";
import { createTrain, deleteTrain, listTrains, updateTrain } from "../src/lib/trains";
import { formatTrainLeg, trainsOnDay } from "../src/lib/train-display";
import { looksLikeTrainTicket, parseTrainTicket } from "../src/lib/train-import";
import type { City, Train } from "../src/lib/contract";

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

  it("shows a transfer ride on both city days with both clocks", () => {
    const hakone = city({ id: "h", name: "Hakone", startDate: "2027-05-12", endDate: "2027-05-14", dayCount: 3 });
    const kyoto = city({ id: "k", name: "Kyoto", startDate: "2027-05-14", endDate: "2027-05-17", dayCount: 4 });
    const ride = train({
      id: "t1",
      origin: "Hakone",
      destination: "Kyoto",
      date: "2027-05-14",
      departTime: "10:12",
      arriveTime: "12:47",
      seat: "7A",
    });
    expect(trainsOnDay([ride], hakone, "2027-05-14", [hakone, kyoto]).map((row) => row.id)).toEqual(["t1"]);
    expect(trainsOnDay([ride], kyoto, "2027-05-14", [hakone, kyoto]).map((row) => row.id)).toEqual(["t1"]);
    expect(trainsOnDay([ride], hakone, "2027-05-13", [hakone, kyoto])).toEqual([]);
    expect(formatTrainLeg(ride)).toBe("Hakone to Kyoto · 10:12 → 12:47 · Seat 7A");
  });

  it("puts a Fukuoka to Osaka ride on the ride date, including Hakata and Shin-Osaka names", () => {
    const fukuoka = city({ id: "f", name: "Fukuoka", startDate: "2027-05-18", endDate: "2027-05-20", dayCount: 3 });
    const osaka = city({ id: "o", name: "Osaka", startDate: "2027-05-20", endDate: "2027-05-22", dayCount: 3 });
    const ride = train({
      id: "t2",
      origin: "Hakata",
      destination: "Shin-Osaka",
      date: "2027-05-20",
      departTime: "09:00",
      arriveTime: "11:32",
    });
    expect(trainsOnDay([ride], fukuoka, "2027-05-20", [fukuoka, osaka])).toHaveLength(1);
    expect(trainsOnDay([ride], osaka, "2027-05-20", [fukuoka, osaka])).toHaveLength(1);
    expect(trainsOnDay([ride], fukuoka, "2027-05-19", [fukuoka, osaka])).toHaveLength(0);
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
});
