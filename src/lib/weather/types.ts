export type {
  WeatherCity,
  WeatherCityName,
  WeatherResponse,
} from "@/lib/contract";

export type WeatherCurrent = NonNullable<import("@/lib/contract").WeatherCity["current"]>;
export type WeatherDay = import("@/lib/contract").WeatherCity["days"][number];