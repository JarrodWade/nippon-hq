import { airportCity } from "./airports";
import type { ImportItem } from "./contract";
import { normalizeImportDate, type ImportDateContext } from "./dates";
import { stripForwardedEmailHeaders } from "./email-text";
import { blankImportItem } from "./import-evidence";
import { findAirportCodes, trainTimeFromWhen } from "./train-import";

const KNOWN_AIRLINES: readonly [RegExp, string][] = [
  [/tigerair\s*taiwan|台灣虎航|台湾虎航|虎航/i, "Tigerair Taiwan"],
  [/eva\s*air|長榮航空|长荣航空/i, "EVA Air"],
  [/china\s*airlines|中華航空|中华航空/i, "China Airlines"],
  [/starlux|星宇航空/i, "STARLUX"],
  [/peach(?:\s+aviation)?|樂桃航空|乐桃航空|ピーチ/i, "Peach"],
  [/zipair/i, "ZIPAIR"],
  [/jetstar|捷星/i, "Jetstar"],
  [/scoot|酷航/i, "Scoot"],
  [/all\s+nippon|\bana\b|全日空/i, "ANA"],
  [/japan\s+airlines|\bjal\b|日本航空/i, "JAL"],
  [/cathay\s+pacific|國泰航空|国泰航空/i, "Cathay Pacific"],
  [/singapore\s+airlines|新加坡航空/i, "Singapore Airlines"],
  [/korean\s+air|大韓航空|大韩航空/i, "Korean Air"],
  [/asiana|韓亞航空|韩亚航空/i, "Asiana Airlines"],
  [/united\s+airlines/i, "United"],
  [/delta\s+air/i, "Delta"],
  [/american\s+airlines/i, "American Airlines"],
];

const FLIGHT_CODE_AFTER_LABEL =
  /(?:[Ff]light|FLIGHT|航班|班機|班机|フライト)\s*(?:[Nn]o\.?|[Nn]umber|#)?\s*[:：#]?\s*([A-Z]{2}|[A-Z]\d|\d[A-Z])\s*-?\s*(\d{1,4})\b/;
const KNOWN_CARRIER_CODE =
  /\b(IT|NH|JL|BR|CI|JX|MM|GK|ZG|TR|JQ|UA|DL|AA|AC|CX|SQ|KE|OZ|CA|MU|CZ|HX|UO|7C|LJ|TW|BX|BC|HD|7G|FW|NU)\s?-?(\d{1,4})\b/;
const DEPART_SECTION =
  /^(?:depart(?:ure)?(?:\s*\/\s*(?:出發|出发|出発))?|(?:出發|出发|出発)(?:\s*\/\s*depart(?:ure)?)?)(?:\s*[:：\-]\s*(.*))?$/i;
const ARRIVE_SECTION =
  /^(?:arriv(?:al|e)(?:\s*\/\s*(?:抵達|抵达|到着))?|(?:抵達|抵达|到着)(?:\s*\/\s*arriv(?:al|e)?)?)(?:\s*[:：\-]\s*(.*))?$/i;
const LEG_BOUNDARY =
  /^(?:departing|return(?:ing)?\b|outbound|inbound|manage\s+booking|detailed\s+information|important\s+information|price\s+summary|payment\s+details|flight\s*(?:number|no\.?))/i;

export function flightPlaceLabel(code: string): string {
  const city = airportCity(code);
  return city ? `${code} ${city}` : code;
}

export function extractFlightNumberFromBlock(block: string): { prefix: string | null; number: string | null } {
  const labeled = block.match(FLIGHT_CODE_AFTER_LABEL);
  if (labeled?.[1] && labeled?.[2]) {
    return { prefix: labeled[1].toUpperCase(), number: `${labeled[1].toUpperCase()}${labeled[2]}` };
  }
  const carrier = block.match(KNOWN_CARRIER_CODE);
  if (carrier?.[1] && carrier?.[2]) {
    return { prefix: carrier[1].toUpperCase(), number: `${carrier[1].toUpperCase()}${carrier[2]}` };
  }
  const bareAfterHeader = block.match(/(?:flight\s*(?:number|no\.?)|航班)\s*\n+\s*([A-Z]{2}|[A-Z]\d|\d[A-Z])\s*-?\s*(\d{1,4})\b/i);
  if (bareAfterHeader?.[1] && bareAfterHeader?.[2]) {
    const prefix = bareAfterHeader[1].toUpperCase();
    return { prefix, number: `${prefix}${bareAfterHeader[2]}` };
  }
  return { prefix: null, number: null };
}

function passengerFromEmail(text: string): string | null {
  // Multiple labels may belong to separate reservations or separate legs.
  // Without a reliable boundary, require a reviewer to choose per leg.
  const labels = new Set<string>();
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  for (let i = 0; i < lines.length; i += 1) {
    const clean = lines[i]!.replace(/^\*+|\*+$/g, "").trim();
    const inline = clean.match(
      /^(?:passenger(?:\s+name)?|travell?er|旅客|乘客)(?:\s*\/\s*(?:passenger(?:\s+name)?|旅客|乘客))?\s*[:：]\s*(.+)$/i,
    );
    if (inline?.[1]) labels.add(inline[1].replace(/^\*+|\*+$/g, "").trim());
    if (/^(?:passenger(?:\s+name)?|旅客|乘客)$/i.test(clean) && lines[i + 1]) {
      labels.add(lines[i + 1]!.replace(/^\*+|\*+$/g, "").trim());
    }
  }
  return labels.size === 1 ? [...labels][0]! : null;
}

export function flightDateExcludingIssue(text: string, dates: ImportDateContext): string | null {
  const labeled = text.match(
    /^\s*(?:departure\s*date|flight\s*date|出發日期|出发日期|航班日期)(?:\s*\/\s*(?:departure\s*date|出發日期|出发日期))?\s*[:：\-]?\s*(.+)$/im,
  );
  if (labeled?.[1]) {
    const parsed = normalizeImportDate(labeled[1], dates);
    if (parsed) return parsed;
  }
  const filtered = text
    .split(/\r?\n/)
    .filter((line) => !/(?:\bissue\s*date|\bissued|\bbooking\s*date|開票日期|開立日期)/i.test(line))
    .join("\n");
  return normalizeImportDate(filtered, dates);
}

export function parseFlightSections(text: string, dates: ImportDateContext) {
  const cleaned = stripForwardedEmailHeaders(text);

  const lines = cleaned.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const sharedAirline = KNOWN_AIRLINES.find(([re]) => re.test(cleaned))?.[1] ?? null;
  const confirmMatch = cleaned.match(
    /(?:booking\s*(?:ref(?:erence)?|code|no\.?|number)|confirmation\s*(?:code|no\.?|number|#)?|pnr|record\s*locator|訂位代號|訂位編號|預訂編號|预订编号|定位代號)\s*[:：#]?\s*([A-Z0-9]{5,10})\b/i,
  );
  const confirmation = confirmMatch?.[1]?.toUpperCase() ?? null;
  const travelers = passengerFromEmail(cleaned);

  const legs: ImportItem[] = [];
  let lastEnd = 0;
  for (let i = 0; i < lines.length; i += 1) {
    if (!DEPART_SECTION.test(lines[i]!)) continue;
    let arrIdx = -1;
    for (let j = i + 1; j < Math.min(lines.length, i + 10); j += 1) {
      if (ARRIVE_SECTION.test(lines[j]!)) {
        arrIdx = j;
        break;
      }
      if (DEPART_SECTION.test(lines[j]!)) break;
    }
    if (arrIdx < 0) continue;

    let arrEnd = arrIdx + 1;
    while (arrEnd < Math.min(lines.length, arrIdx + 6)) {
      const next = lines[arrEnd]!;
      if (DEPART_SECTION.test(next) || LEG_BOUNDARY.test(next) || FLIGHT_CODE_AFTER_LABEL.test(next)) break;
      arrEnd += 1;
    }

    const depBlock = lines.slice(i, arrIdx).join("\n");
    const arrBlock = lines.slice(arrIdx, arrEnd).join("\n");
    const fromCode = findAirportCodes(depBlock)[0];
    const toCode = findAirportCodes(arrBlock)[0];
    if (!fromCode || !toCode || fromCode === toCode) continue;

    const lookbackStart = Math.max(lastEnd, i - 6);
    const headerBlock = lines.slice(lookbackStart, i).join("\n");
    const flightInfo = extractFlightNumberFromBlock(headerBlock);
    const airline = sharedAirline ?? flightInfo.prefix;
    const flightNumber = flightInfo.number;
    const departDate = flightDateExcludingIssue(depBlock, dates) ?? flightDateExcludingIssue(headerBlock, dates);
    const departTime = trainTimeFromWhen(depBlock);
    const arriveDate = normalizeImportDate(arrBlock, dates);
    const arriveTime = trainTimeFromWhen(arrBlock);

    legs.push(
      blankImportItem({
        kind: "flight",
        title: flightNumber
          ? [airline && airline !== flightInfo.prefix ? airline : "", flightNumber].filter(Boolean).join(" ")
          : `${fromCode} to ${toCode}`,
        airline,
        flightNumber,
        fromPlace: flightPlaceLabel(fromCode),
        toPlace: flightPlaceLabel(toCode),
        departAt: departDate && departTime ? `${departDate}T${departTime}:00` : departDate ?? departTime,
        arriveAt: arriveDate && arriveTime ? `${arriveDate}T${arriveTime}:00` : arriveDate ?? arriveTime,
        confirmation,
        travelers,
      }),
    );
    lastEnd = arrEnd;
    i = arrEnd - 1;
  }
  return { cleaned, legs, sharedAirline, confirmation, travelers };
}
