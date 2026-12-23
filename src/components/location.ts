export function roundCoord(value: number): number {
  return Math.round(value * 100) / 100;
}

export function locationErrorMessage(err: unknown): string {
  const code =
    typeof err === "object" && err !== null && "code" in err && typeof (err as { code: unknown }).code === "number"
      ? (err as { code: number }).code
      : null;
  if (code === 1) return "Location permission was denied.";
  if (code === 2) return "Location is unavailable.";
  if (code === 3) return "Location timed out.";
  if (err instanceof Error && err.message) return err.message;
  return "Could not get location.";
}

export async function locationAlreadyAllowed(): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.permissions?.query) return false;
  try {
    const status = await navigator.permissions.query({ name: "geolocation" });
    return status.state === "granted";
  } catch {
    return false;
  }
}

export function requestRoundedLocation(
  timeout = 12000,
  maximumAge = 0,
): Promise<{ latitude: number; longitude: number }> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new Error("Location is unavailable."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          latitude: roundCoord(pos.coords.latitude),
          longitude: roundCoord(pos.coords.longitude),
        });
      },
      (err) => reject(err),
      { enableHighAccuracy: false, timeout, maximumAge },
    );
  });
}
