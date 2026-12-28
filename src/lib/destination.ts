import type { City, Trip } from "./contract";

export const countries = ("JP US TW AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TZ UA UG UM UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW").split(" ");
export type Mode = "transit" | "driving" | "walking";
export type Destination = { destinationCountry: string; transportMode: Mode; currency: "JPY" | "USD" | null };
export function destination(input: Partial<Destination> = {}): Destination {
  const country = input.destinationCountry ?? "JP";
  return {
    destinationCountry: country,
    transportMode: input.transportMode ?? (country === "US" ? "driving" : "transit"),
    currency: input.currency !== undefined ? input.currency : country === "JP" ? "JPY" : country === "US" ? "USD" : null,
  };
}

export function cityCountry(city?: Pick<City, "countryCode" | "timeZone">) {
  return city?.countryCode || (city?.timeZone === "Asia/Tokyo" ? "JP" : city?.timeZone === "Asia/Taipei" ? "TW" : undefined);
}
export function includesJapan(trip: Trip, cities: City[]) {
  return (trip.destinationCountry ?? "JP") === "JP" || cities.some(c => cityCountry(c) === "JP");
}
