export function googleMapsSearchUrl(name: string, area: string): string {
  const query = [name, area].map((part) => part.trim()).filter(Boolean).join(" ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/** Tabelog keyword search: /rstLst/?sw=… as used by the site's own search box. */
export function tabelogSearchUrl(name: string, area: string): string {
  const query = [name, area].map((part) => part.trim()).filter(Boolean).join(" ");
  return `https://tabelog.com/rstLst/?sw=${encodeURIComponent(query)}`;
}

export function roundCoord(value: number): number {
  return Math.round(value * 100) / 100;
}
