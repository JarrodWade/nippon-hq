export type RailApp = {
  id: "smart-ex" | "jr-east" | "jr-west";
  name: string;
  regions: string;
  url: string;
};

export const RAIL_APPS: readonly RailApp[] = [
  {
    id: "smart-ex",
    name: "Smart EX",
    regions: "Tokaido · Sanyo · Kyushu",
    url: "https://smart-ex.jp/en/",
  },
  {
    id: "jr-east",
    name: "JR-EAST",
    regions: "Tohoku · Hokkaido · Hokuriku",
    url: "https://www.eki-net.com/en/jreast-train-reservation/top/Index",
  },
  {
    id: "jr-west",
    name: "JR-WEST",
    regions: "Kansai · Haruka · Sanyo",
    url: "https://www.westjr.co.jp/global/en/ticket/overview/",
  },
] as const;

const JR_EAST_KEYWORDS = [
  "sapporo",
  "hakodate",
  "sendai",
  "aomori",
  "kanazawa",
  "nagano",
  "niigata",
  "narita",
  "hayabusa",
  "komachi",
  "kagayaki",
  "yamabiko",
  "nex",
  "hokuto",
];

const JR_WEST_KEYWORDS = [
  "haruka",
  "kix",
  "kansai airport",
  "thunderbird",
  "shirasagi",
];

export function railAppForTrain(train: {
  origin?: string;
  destination?: string;
  trainName?: string;
}): RailApp {
  const haystack = [train.origin, train.destination, train.trainName]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  if (JR_WEST_KEYWORDS.some((kw) => haystack.includes(kw))) {
    return RAIL_APPS[2];
  }
  if (JR_EAST_KEYWORDS.some((kw) => haystack.includes(kw))) {
    return RAIL_APPS[1];
  }
  return RAIL_APPS[0];
}
