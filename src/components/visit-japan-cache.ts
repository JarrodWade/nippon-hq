import type { VisitJapanQrKind } from "@/lib/visit-japan-prep";

const PREFIX = "nippon-hq:vjw:";
const DAY = 24 * 60 * 60 * 1000;
const IMAGE = /^data:image\/(?:png|jpeg|webp);base64,/;
export type QrCopy = { url: string; version: string; expires: number };

function userPrefix(userId: string) {
  return PREFIX + "v2:" + encodeURIComponent(userId) + ":";
}

function key(trip: string, user: string, kind: VisitJapanQrKind) {
  return userPrefix(user) + encodeURIComponent(trip) + ":" + kind;
}

function read(storage: Storage, id: string): QrCopy | null {
  const value = storage.getItem(id);
  if (!value) return null;
  try {
    const copy = JSON.parse(value) as QrCopy;
    const remaining = copy.expires - Date.now();
    if (remaining > 0 && remaining <= DAY && typeof copy.version === "string" && copy.version &&
        typeof copy.url === "string" && IMAGE.test(copy.url)) return copy;
  } catch {
    // Old or malformed copies must not be displayed.
  }
  storage.removeItem(id);
  return null;
}

/** Clear all QR copies on sign-out. On entry remove expired, legacy and other account copies. */
export function pruneQrCache(userId?: string) {
  try {
    const storage = window.localStorage;
    for (let i = storage.length - 1; i >= 0; i--) {
      const id = storage.key(i);
      if (!id?.startsWith(PREFIX)) continue;
      if (userId && id.startsWith(userPrefix(userId))) read(storage, id);
      else storage.removeItem(id);
    }
  } catch {
    // Storage can be unavailable in private browsing. Never block sign-out.
  }
}

export function readQrCopy(trip: string, user: string, kind: VisitJapanQrKind) {
  try {
    return read(window.localStorage, key(trip, user, kind));
  } catch {
    return null;
  }
}

export function saveQrCopy(trip: string, user: string, kind: VisitJapanQrKind, url: string, version: string) {
  if (!user || !trip || !version || !IMAGE.test(url)) return null;
  try {
    const copy: QrCopy = { url, version, expires: Date.now() + DAY };
    window.localStorage.setItem(key(trip, user, kind), JSON.stringify(copy));
    return copy;
  } catch {
    return null;
  }
}

export function removeQrCopy(trip: string, user: string, kind: VisitJapanQrKind) {
  try {
    window.localStorage.removeItem(key(trip, user, kind));
  } catch {
    // The server removal can still succeed when storage is blocked.
  }
}

/** Drop an open snapshot when its consent expires or another tab removes it. */
export function watchQrCopy(
  trip: string, user: string, kind: VisitJapanQrKind, expires: number, onInvalid: () => void,
) {
  let timer: ReturnType<typeof setTimeout>;
  const stop = () => {
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", check);
    window.removeEventListener("pageshow", check);
    window.removeEventListener("storage", changed);
  };
  const check = () => {
    clearTimeout(timer);
    const copy = readQrCopy(trip, user, kind);
    if (!copy || copy.expires !== expires) {
      stop();
      onInvalid();
      return;
    }
    timer = setTimeout(check, Math.max(0, expires - Date.now()));
  };
  const changed = (event: StorageEvent) => {
    if (event.key === null || event.key === key(trip, user, kind)) check();
  };
  document.addEventListener("visibilitychange", check);
  window.addEventListener("pageshow", check);
  window.addEventListener("storage", changed);
  check();
  return stop;
}
