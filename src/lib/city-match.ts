import type { City } from "./contract";

function key(value: string): string {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").trim().replace(/\s+/g, " ").toLowerCase();
}

/** A trip can stop in one city twice. The second stop reads as "Tokyo (2)". */
export function labelCities(cities: City[]): { label: string; city: City }[] {
  const seen = new Map<string, number>();
  return cities.map((city) => {
    const n = (seen.get(key(city.name)) ?? 0) + 1;
    seen.set(key(city.name), n);
    return { label: n === 1 ? city.name : `${city.name} (${n})`, city };
  });
}

export function findCity(cities: City[], name: string): City | null {
  return labelCities(cities).find((entry) => key(entry.label) === key(name))?.city ?? null;
}

export function noSuchCity(cities: City[], name: string): string {
  if (cities.length === 0) return `"${name}" isn't on the trip. There are no cities yet, so add one first.`;
  return `"${name}" isn't on the trip. Cities: ${labelCities(cities).map((entry) => entry.label).join(", ")}.`;
}

export function mentionedCity(cities: City[], text: string): City | null {
  const words = ` ${key(text).replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  const hits = cities.filter((city) => {
    const name = key(city.name).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    return name !== "" && words.includes(` ${name} `);
  });
  return hits.sort((a, b) => b.name.length - a.name.length)[0] ?? null;
}
