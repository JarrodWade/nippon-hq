import type { WeatherCityName } from "@/lib/contract";
import { weatherTypicalSchema } from "@/lib/contract";
import type { z } from "zod";

type WeatherTypical = z.infer<typeof weatherTypicalSchema>;

/** Averages from Open-Meteo archive API; regenerate via `compute-typical.mjs`. */
export const TYPICAL_FROM_YEAR = 2014;
export const TYPICAL_TO_YEAR = 2023;

function typical(
  month: "May" | "July",
  highC: number,
  lowC: number,
  rainfallMm: number,
): WeatherTypical {
  return {
    month,
    highC,
    lowC,
    rainfallMm,
    fromYear: TYPICAL_FROM_YEAR,
    toYear: TYPICAL_TO_YEAR,
  };
}

export const TYPICAL_BY_CITY: Record<WeatherCityName, WeatherTypical[]> = {
  Tokyo: [typical("May", 23.1, 14.2, 120.1), typical("July", 29.5, 22.6, 190.8)],
  Kyoto: [typical("May", 23.7, 13, 155.9), typical("July", 30.2, 22.6, 267.5)],
  Osaka: [typical("May", 23.2, 14.2, 157.9), typical("July", 30, 23.6, 240.6)],
};