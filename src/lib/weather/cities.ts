import type { WeatherCityName } from "@/lib/contract";

export type CityConfig = {
  name: WeatherCityName;
  latitude: number;
  longitude: number;
};

export const WEATHER_CITIES: CityConfig[] = [
  { name: "Tokyo", latitude: 35.6895, longitude: 139.6917 },
  { name: "Kyoto", latitude: 35.0116, longitude: 135.7681 },
  { name: "Osaka", latitude: 34.6937, longitude: 135.5023 },
];