export function roundCoord(value: number): number {
  return Math.round(value * 100) / 100;
}

export function locationErrorMessage(err: unknown): string {
  if (typeof GeolocationPositionError !== "undefined" && err instanceof GeolocationPositionError) {
    if (err.code === err.PERMISSION_DENIED) return "Location permission was denied.";
    if (err.code === err.POSITION_UNAVAILABLE) return "Location is unavailable.";
    if (err.code === err.TIMEOUT) return "Location timed out.";
  }
  if (err instanceof Error && err.message) return err.message;
  return "Could not get location.";
}

export function requestRoundedLocation(): Promise<{ latitude: number; longitude: number }> {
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
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 0 },
    );
  });
}
