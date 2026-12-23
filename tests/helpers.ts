export const TEST_PASSWORD = "throwaway-gate-password";

export function mutateHeaders(cookie?: string): HeadersInit {
  return {
    "content-type": "application/json",
    "sec-fetch-site": "same-origin",
    ...(cookie ? { cookie } : {}),
  };
}

export function readHeaders(cookie?: string): HeadersInit {
  return cookie ? { cookie } : {};
}

export function cookieFrom(response: Response): string {
  const raw = response.headers.get("set-cookie") ?? "";
  return raw.split(";")[0] ?? "";
}
