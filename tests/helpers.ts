import { POST as claim } from "../src/app/api/claim/route";
import { POST as unlock } from "../src/app/api/unlock/route";
import { MAY_TRIP_ID } from "../src/lib/trip-context";

export const TEST_PASSWORD = "throwaway-gate-password";
export const TEST_PIN = "13572468";
export const TEST_TRIP = MAY_TRIP_ID;

export function mutateHeaders(cookie?: string, tripId = TEST_TRIP): HeadersInit {
  return {
    "content-type": "application/json",
    "sec-fetch-site": "same-origin",
    "x-nippon-trip": tripId,
    ...(cookie ? { cookie } : {}),
  };
}

export function readHeaders(cookie?: string, tripId = TEST_TRIP): HeadersInit {
  return {
    "x-nippon-trip": tripId,
    ...(cookie ? { cookie } : {}),
  };
}

export function cookieFrom(response: Response): string {
  const raw = response.headers.get("set-cookie") ?? "";
  return raw.split(";")[0] ?? "";
}

export async function claimMember(userId: string, pin = TEST_PIN): Promise<string> {
  const claimed = await claim(
    new Request("http://local/api/claim", {
      method: "POST",
      headers: mutateHeaders(),
      body: JSON.stringify({ password: TEST_PASSWORD, userId, pin }),
    }),
  );
  if (claimed.status === 200) return cookieFrom(claimed);
  if (claimed.status === 409) {
    const signed = await unlock(
      new Request("http://local/api/unlock", {
        method: "POST",
        headers: mutateHeaders(),
        body: JSON.stringify({ name: userId === "m-jarrod" ? "Jarrod" : userId === "m-joel" ? "Joel" : "Robby", pin }),
      }),
    );
    return cookieFrom(signed);
  }
  throw new Error(`Could not claim ${userId}: ${claimed.status} ${await claimed.text()}`);
}

export async function openTestSession(name = "Jarrod", pin = TEST_PIN): Promise<string> {
  const userId = name === "Jarrod" ? "m-jarrod" : name === "Joel" ? "m-joel" : name === "Robby" ? "m-robby" : name === "Sam" ? "m-sam" : "";
  if (userId) {
    try {
      return await claimMember(userId, pin);
    } catch {
      // already claimed with this pin, or claim failed; try sign-in
    }
  }
  const signed = await unlock(
    new Request("http://local/api/unlock", {
      method: "POST",
      headers: mutateHeaders(),
      body: JSON.stringify({ name, pin }),
    }),
  );
  if (signed.status !== 200) {
    throw new Error(`Could not sign in as ${name}: ${signed.status} ${await signed.text()}`);
  }
  return cookieFrom(signed);
}
