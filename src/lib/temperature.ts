export type TemperatureUnit = "c" | "f";

export const TEMPERATURE_SESSION_KEY = "nippon-hq-temperature-unit";

export function isTemperatureUnit(value: unknown): value is TemperatureUnit {
  return value === "c" || value === "f";
}

export function parseTemperatureUnit(value: unknown, fallback: TemperatureUnit = "c"): TemperatureUnit {
  return isTemperatureUnit(value) ? value : fallback;
}

/** Open-Meteo and the weather API stay in Celsius. Display conversion is client-side. */
export function celsiusToFahrenheit(celsius: number): number {
  return (celsius * 9) / 5 + 32;
}

export function formatTemp(celsius: number, unit: TemperatureUnit = "c"): string {
  const value = unit === "f" ? celsiusToFahrenheit(celsius) : celsius;
  return `${Math.round(value)}°`;
}

export function temperatureUnitLabel(unit: TemperatureUnit): string {
  return unit === "f" ? "°F" : "°C";
}
