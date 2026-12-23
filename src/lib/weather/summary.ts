import type { WeatherCity, WeatherResponse } from "@/lib/contract";
import { getTripWeather } from "./get-weather";

function sky(code: number): string {
  if (code === 0) return "clear";
  if (code <= 2) return "partly cloudy";
  if (code === 3) return "overcast";
  if (code <= 48) return "fog";
  if (code <= 57) return "drizzle";
  if (code <= 67) return "rain";
  if (code <= 77) return "snow";
  if (code <= 82) return "rain showers";
  if (code <= 86) return "snow showers";
  return "thunderstorm";
}

function localTime(iso: string, timeZone: string): string {
  const time = new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
  return `${time} local time`;
}

function cityLine(city: WeatherCity): string {
  const parts: string[] = [];
  const today = city.days[0];
  if (!city.current && !today) {
    parts.push("Live weather unavailable.");
  } else {
    parts.push(city.current ? `${city.current.tempC}°C now, ${sky(city.current.weatherCode)}.` : "No current reading.");
    if (today) parts.push(`Today ${today.lowC} to ${today.highC}°C, ${sky(today.weatherCode)}.`);
    if (city.isStale) {
      parts.push(
        city.fetchedAt
          ? `Stale: last fetched ${localTime(city.fetchedAt, city.timeZone)}.`
          : "Stale: fetch time unknown.",
      );
    }
  }
  if (city.typical) {
    const { monthLabel, fromYear, toYear, highC, lowC, precipitationMm, snowfallCm } = city.typical;
    const snow = snowfallCm > 0 ? `, ${snowfallCm} cm of snowfall` : "";
    parts.push(
      `${monthLabel} average (${fromYear}–${toYear}), not a forecast: ${lowC} to ${highC}°C, ${precipitationMm} mm of precipitation${snow} in the month.`,
    );
  }
  return `${city.city}: ${parts.join(" ")}`;
}

export function formatWeatherSummary(data: WeatherResponse): string {
  if (data.cities.length === 0) return "Weather unavailable: no city on the trip has a location yet.";
  return data.cities.map(cityLine).join("\n");
}

export async function knownWeather(): Promise<string> {
  try {
    return formatWeatherSummary(await getTripWeather());
  } catch {
    return "Weather unavailable.";
  }
}
