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

function redirectToUnlockIfLocked(status: number) {
  if (status === 401 && typeof window !== "undefined" && window.location.pathname !== "/unlock") {
    window.location.assign("/unlock");
  }
}

export async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const res = await fetch(url, {
    credentials: "same-origin",
    ...init,
    headers,
  });
  if (!res.ok) {
    redirectToUnlockIfLocked(res.status);
    const { message, data } = await parseErrorBody(res);
    throw new ApiClientError(message, res.status, data);
  }
  return (await res.json()) as T;
}
