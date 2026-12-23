export function roundCoord(value: number): number {
  return Math.round(value * 100) / 100;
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

/** Ask now, and if the browser waits for a tap, ask again on the next pointer press. */
export function requestRoundedLocationWhenPossible(
  timeout = 12000,
  maximumAge = 0,
): Promise<{ latitude: number; longitude: number }> {
  return requestRoundedLocation(timeout, maximumAge).catch(
    () =>
      new Promise((resolve, reject) => {
        if (typeof window === "undefined") {
          reject(new Error("Location is unavailable."));
          return;
        }
        const retry = () => {
          void requestRoundedLocation(timeout, maximumAge).then(resolve, reject);
        };
        window.addEventListener("pointerdown", retry, { once: true });
      }),
  );
}
