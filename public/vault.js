// Shared by the standalone reader and the signed-in app. No persisted keys.
export const DAY = 86400000;
const encode = (text) => new TextEncoder().encode(text);
const random = (size) => crypto.getRandomValues(new Uint8Array(size));

async function derive(password, salt) {
  const material = await crypto.subtle.importKey("raw", encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: 600000 },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

function params(record, part, iv) {
  const { user, trip, saved, version } = record;
  return { name: "AES-GCM", iv, additionalData: encode(JSON.stringify([1, user, trip, saved, version, part])) };
}

export async function seal(password, access, saved, data, qr) {
  const record = {
    user: access.user,
    trip: access.trip,
    saved,
    version: access.pass.updatedAt,
    salt: random(16),
    id: crypto.randomUUID(),
  };
  const key = await derive(password, record.salt);
  async function encrypt(part, content) {
    const iv = random(12);
    return {
      iv,
      bytes: await crypto.subtle.encrypt(params(record, part, iv), key, encode(JSON.stringify(content))),
    };
  }
  record.plan = await encrypt("plan", data);
  if (qr) record.qr = await encrypt("qr", qr);
  return record;
}

export function valid(record, days = 7) {
  const age = Date.now() - record.saved;
  return age >= 0 && age < days * DAY;
}

export async function unlock(password, record) {
  const key = await derive(password, record.salt);
  async function decrypt(part) {
    const { iv, bytes } = record[part];
    const result = await crypto.subtle.decrypt(params(record, part, iv), key, bytes);
    return JSON.parse(new TextDecoder().decode(result));
  }
  const plan = await decrypt("plan");
  const qr = record.qr && valid(record, 1) ? await decrypt("qr") : null;
  if (!valid(record)) throw Error("Expired");
  return { ...plan, qr: valid(record, 1) ? qr : null };
}

// Serialize writes. A removal/sign-out while a download is running invalidates
// the generation captured before preparation, even for a previously empty vault.
function transaction(change, generationOnly = false) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("nhq-offline", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("packs");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("packs", "readwrite");
      const store = tx.objectStore("packs");
      const read = generationOnly ? store.getAll("generation") : store.getAll();
      let result;
      read.onsuccess = () => {
        const records = read.result.filter((r) => r.trip);
        const generation = read.result.find((r) => !r.trip)?.generation || 0;
        const changed = change(store, records, generation);
        if (changed) store.put({ generation: generation + 1 }, "generation");
        result = { records, generation, changed };
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error);
      db.close();
    };
  });
}

export const revision = async () => (await transaction(() => false, true)).generation;
export const readVault = () => transaction(() => false);
export const save = (record, expected) =>
  transaction((store, records, generation) => {
    if (generation !== expected || !valid(record)) return false;
    for (const old of records) if (old.user !== record.user) store.delete(old.trip);
    store.put(record, record.trip);
    return true;
  });
export const clearVault = () =>
  transaction((store) => {
    store.clear();
    return true;
  });
export const forgetQr = (trip) =>
  transaction((store, records) => {
    const record = records.find((row) => row.trip === trip);
    if (record?.qr) {
      delete record.qr;
      store.put(record, trip);
    }
    return true;
  });
export const remove = (trip) =>
  transaction((store) => {
    store.delete(trip);
    return true;
  });

export async function accessFor(trip, prepare = false) {
  const response = await fetch("/api/offline" + (prepare ? "?prepare=1" : ""), {
    headers: { "x-nippon-trip": trip },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(6000),
  });
  if ([401, 403].includes(response.status)) await clearVault();
  else if (response.status === 404) await remove(trip);
  if (!response.ok) throw Error("Access unavailable");
  return response.json();
}

export function purgeLegacy() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key?.startsWith("nippon-hq:vjw:")) localStorage.removeItem(key);
    }
  } catch {
    /* Storage may be disabled. */
  }
}

export async function reconcile(owner) {
  const { records } = await readVault();
  await Promise.all(
    records.map(async (old) => {
      const access = valid(old) && !owner && navigator.onLine ? await accessFor(old.trip).catch(() => null) : null;
      await transaction((store, current) => {
        const record = current.find((row) => row.id === old.id);
        if (!record) return false;
        if (!valid(record) || (owner && owner !== record.user) || (access && access.user !== record.user)) {
          store.delete(record.trip);
          return true;
        }
        if (record.qr && (!valid(record, 1) || (access && access.pass.updatedAt !== record.version))) {
          delete record.qr;
          store.put(record, record.trip);
          return true;
        }
        return false;
      });
    }),
  );
}
