export class ApiClientError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function parseErrorMessage(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: unknown };
    if (typeof data?.error === "string" && data.error.trim()) {
      return data.error;
    }
  } catch {
    // ignore non-json error body
  }
  return res.statusText || `Request failed (${res.status})`;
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
    throw new ApiClientError(await parseErrorMessage(res), res.status);
  }
  return (await res.json()) as T;
}
