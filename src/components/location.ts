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
export function requestRoundedLocationWhenPossible({
  timeout = 12000,
  maximumAge = 0,
  signal,
}: {
  timeout?: number;
  maximumAge?: number;
  signal?: AbortSignal;
} = {}): Promise<{ latitude: number; longitude: number }> {
  if (signal?.aborted) return Promise.reject(signal.reason);

  return new Promise((resolve, reject) => {
    const finish = () => {
      signal?.removeEventListener("abort", cancel);
      if (typeof window !== "undefined") window.removeEventListener("pointerdown", retry);
    };
    const onSuccess = (coords: { latitude: number; longitude: number }) => {
      finish();
      resolve(coords);
    };
    const onError = (error: unknown) => {
      finish();
      reject(error);
    };
    const cancel = () => onError(signal?.reason);
    const retry = () => {
      void requestRoundedLocation(timeout, maximumAge).then(onSuccess, onError);
    };

    signal?.addEventListener("abort", cancel, { once: true });
    void requestRoundedLocation(timeout, maximumAge).then(onSuccess, (error) => {
      if (signal?.aborted || typeof window === "undefined" || !navigator.geolocation) {
        onError(error);
      } else {
        window.addEventListener("pointerdown", retry, { once: true });
      }
    });
  });
}
