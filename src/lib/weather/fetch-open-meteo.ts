import type { WeatherCurrent, WeatherDay } from "./types";
import { openMeteoLocalToIso } from "./time";

type OpenMeteoForecast = {
  current: {
    time: string;
    temperature_2m: number;
    weather_code: number;
    precipitation: number;
    wind_speed_10m: number;
    is_day: number;
  };
  daily: {
    time: string[];
    weather_code: number[];
    temperature_2m_max: number[];
    temperature_2m_min: number[];
    precipitation_probability_max: (number | null)[];
  };
};

export type FetchedCityWeather = {
  current: WeatherCurrent;
  days: WeatherDay[];
  fetchedAt: string;
};

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export async function fetchOpenMeteoForCity(
  latitude: number,
  longitude: number,
  fetchImpl: typeof fetch,
): Promise<FetchedCityWeather> {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", String(latitude));
  url.searchParams.set("longitude", String(longitude));
  url.searchParams.set(
    "current",
    "temperature_2m,weather_code,precipitation,wind_speed_10m,is_day",
  );
  url.searchParams.set(
    "daily",
    "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
  );
  url.searchParams.set("timezone", "Asia/Tokyo");
  url.searchParams.set("forecast_days", "7");
  url.searchParams.set("wind_speed_unit", "kmh");

  const res = await fetchImpl(url.toString());
  if (!res.ok) {
    throw new Error(`Open-Meteo forecast failed: ${res.status}`);
  }
  const body = (await res.json()) as OpenMeteoForecast;
  const fetchedAt = openMeteoLocalToIso(body.current.time);
  const current: WeatherCurrent = {
    tempC: round1(body.current.temperature_2m),
    weatherCode: body.current.weather_code,
    precipitationMm: round1(body.current.precipitation),
    windKph: round1(body.current.wind_speed_10m),
    isDay: body.current.is_day === 1,
    observedAt: openMeteoLocalToIso(body.current.time),
  };
  const days: WeatherDay[] = body.daily.time.slice(0, 7).map((date, i) => ({
    date,
    weatherCode: body.daily.weather_code[i]!,
    highC: round1(body.daily.temperature_2m_max[i]!),
    lowC: round1(body.daily.temperature_2m_min[i]!),
    precipitationChance:
      body.daily.precipitation_probability_max[i] == null
        ? null
        : body.daily.precipitation_probability_max[i]!,
  }));
  return { current, days, fetchedAt };
}