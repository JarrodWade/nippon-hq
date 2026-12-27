import { remove } from "../../public/vault.js";
import { safeNextPath } from "@/lib/safe-next";

export type ApiErrorBody = {
  error?: string;
  conflict?: boolean;
  names?: string[];
};

export class ApiClientError extends Error {
  status: number;
  data: ApiErrorBody | null;

  constructor(message: string, status: number, data: ApiErrorBody | null = null) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function parseErrorBody(res: Response): Promise<{ message: string; data: ApiErrorBody | null }> {
  try {
    const raw = (await res.json()) as Record<string, unknown>;
    const data: ApiErrorBody = {
      error: typeof raw?.error === "string" ? raw.error : undefined,
      conflict: raw?.conflict === true,
      names: Array.isArray(raw?.names)
        ? raw.names.filter((n): n is string => typeof n === "string")
        : undefined,
    };
    if (data.error && data.error.trim()) {
      return { message: data.error, data };
    }
    return { message: res.statusText || `Request failed (${res.status})`, data };
  } catch {
    return { message: res.statusText || `Request failed (${res.status})`, data: null };
  }
}

function redirectToUnlockIfLocked(status: number, message: string) {
  if (typeof window === "undefined") return;
  const { pathname, search } = window.location;
  if (status === 403 && message === "Closed" && pathname !== "/closed") {
    window.location.assign("/closed");
    return;
  }
  if (status === 401 && (message === "Locked" || message === "Finish your profile first") && pathname !== "/unlock") {
    if (pathname === "/setup" || pathname.startsWith("/invite/")) {
      const next = safeNextPath(pathname === "/setup" ? new URLSearchParams(search).get("next") : pathname);
      window.location.assign(`/unlock?next=${encodeURIComponent(next)}`);
    } else {
      window.location.assign("/unlock");
    }
  }
}

export function tripIdFromPath(pathname = typeof window === "undefined" ? "" : window.location.pathname): string | null {
  const match = pathname.match(/^\/trips\/([^/]+)/);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

export async function apiResponse(url: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  if (init?.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const tripId = tripIdFromPath();
  if (tripId && !headers.has("x-nippon-trip")) headers.set("x-nippon-trip", tripId);
  const res = await fetch(url, {
    credentials: "same-origin",
    ...init,
    headers,
  });
  if (!res.ok) {
    const { message, data } = await parseErrorBody(res);
    if (tripId && res.status === 404 && message === "Trip not found") {
      void remove(tripId).catch(() => {});
    }
    redirectToUnlockIfLocked(res.status, message);
    throw new ApiClientError(message, res.status, data);
  }
  return res;
}

export async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await apiResponse(url, init);
  return (await res.json()) as T;
}
