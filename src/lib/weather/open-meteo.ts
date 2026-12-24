const ENDPOINTS = {
  forecast: "https://api.open-meteo.com/v1/forecast",
  archive: "https://archive-api.open-meteo.com/v1/archive",
  search: "https://geocoding-api.open-meteo.com/v1/search",
  place: "https://geocoding-api.open-meteo.com/v1/get",
} as const;

export type Fetch = typeof fetch;

function requestUrl(endpoint: keyof typeof ENDPOINTS, params: Record<string, string>): string {
  const base = ENDPOINTS[endpoint];
  const url = new URL(base);
  url.search = new URLSearchParams(params).toString();
  const allowed = new URL(base);
  if (url.origin !== allowed.origin || url.pathname !== allowed.pathname) {
    throw new Error("Open-Meteo endpoint mismatch");
  }
  return url.toString();
}

/** Errors name the endpoint and nothing else, because the query can hold someone's position. */
export async function askOpenMeteo(
  endpoint: keyof typeof ENDPOINTS,
  params: Record<string, string>,
  options: { fetchImpl: Fetch; timeoutMs: number },
): Promise<unknown> {
  const url = requestUrl(endpoint, params);
  const controller = new AbortController();
  const read = async () => {
    const response = await options.fetchImpl(url, {
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
    });
    return response.ok ? { body: (await response.json()) as unknown } : null;
  };
  const answer = await within(read().catch(() => null), options.timeoutMs);
  if (!answer) {
    controller.abort();
    throw new Error(`Open-Meteo ${endpoint} request failed`);
  }
  return answer.body;
}

/** Null when the promise is still pending after `ms`. The work itself carries on. */
export async function within<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([promise, late]);
  } finally {
    clearTimeout(timer);
  }
}

export function round1(value: number): number {
  return Math.round(value * 10) / 10 + 0;
}

/** About a kilometre. The + 0 turns -0 into 0 so both sides of the equator share a cache key. */
export function roundCoordinate(value: number): number {
  return Math.round(value * 100) / 100 + 0;
}

/** Drops the least recently used entry once full. */
export class BoundedMap<V> {
  private readonly entries = new Map<string, V>();

  constructor(private readonly limit: number) {}

  get size(): number {
    return this.entries.size;
  }

  get(key: string): V | undefined {
    const value = this.entries.get(key);
    if (value !== undefined) this.set(key, value);
    return value;
  }

  set(key: string, value: V): void {
    this.entries.delete(key);
    this.entries.set(key, value);
    if (this.entries.size > this.limit) this.entries.delete(this.entries.keys().next().value!);
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }

  delete(key: string): void {
    this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }

  forEach(visit: (value: V, key: string) => void): void {
    for (const [key, value] of this.entries) visit(value, key);
  }
}
