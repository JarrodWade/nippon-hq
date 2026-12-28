export type Topic = { id: string; title: string; tags: string; steps: string[] };
export const topics: Topic[];
export function findTopic(id: string): Topic | undefined;
export function searchTopics(query: string): Topic[];
export function safeTrip(id: unknown): string;
export function bookingLinks(trip?: string): { kind: string; label: string; href: string }[];
export function guideHref(trip?: string | null, topic?: string): string;
export function destination(id: string, trip?: string, fromChat?: boolean): {label: string; href: string} | null;
