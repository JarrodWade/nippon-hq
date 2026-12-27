/** Offer location for this message only. Permission alone is not consent. */
export function nearbyRequest(text: string) {
  return /\b(?:nearby|near me|around (?:me|here)|my (?:current )?location|from here|where am i|closest to me)\b|近く|現在地/i.test(text);
}
