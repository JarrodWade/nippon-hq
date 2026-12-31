// Shared by the standalone reader and the signed-in app. Only personal-phone copies persist a nonextractable CryptoKey.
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

// The shipped format has no mode field and always requires a passphrase.
export const personal = (record) => record.mode === "personal";

function usable(key) {
  return (
    key instanceof CryptoKey &&
    !key.extractable &&
    key.algorithm.name === "AES-GCM" &&
    key.algorithm.length === 256 &&
    key.usages.includes("decrypt")
  );
}

function params(record, part, iv) {
  const { user, trip, saved, version } = record;
  return {
    name: "AES-GCM",
    iv,
    additionalData: encode(JSON.stringify([personal(record) ? 2 : 1, user, trip, saved, version, part])),
  };
}

export async function seal(password, access, saved, data, qr, walletKey) {
  const record = {
    user: access.user,
    trip: access.trip,
    saved,
    version: access.pass.updatedAt,
    scope: access.scope,
    id: crypto.randomUUID(),
  };
  let key;
  if (password === null) {
    record.mode = "personal";
    key = walletKey ?? await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    if (!usable(key)) throw Error("Secure device storage unavailable");
    record.deviceKey = key;
  } else {
    if (typeof password !== "string" || password.trim().length < 12) throw Error("Passphrase required");
    record.salt = random(16);
    key = await derive(password, record.salt);
  }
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
  if (!valid(record)) throw Error("Expired");
  if (personal(record) ? !usable(record.deviceKey) : typeof password !== "string") throw Error("Key unavailable");
  const key = personal(record) ? record.deviceKey : await derive(password, record.salt);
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
      // String keys are Journey packs, [0, trip] a wallet index, [1, trip, ...]
      // encrypted photos. Never load the photo collection for an access check.
      const read = generationOnly ? store.getAll("generation") : store.getAll(IDBKeyRange.upperBound([1], true));
      let result;
      read.onsuccess = () => {
        const records = read.result.filter((r) => r.trip && !r.wallet);
        const wallets = read.result.filter((r) => r.wallet);
        const generation = read.result.find((r) => !r.trip)?.generation || 0;
        let changed;
        try {
          changed = change(store, records, generation, wallets);
        } catch (error) {
          tx.abort();
          reject(error);
          return;
        }
        if (changed) store.put({ generation: generation + 1 }, "generation");
        result = { records, wallets, generation, changed };
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error);
      db.close();
    };
  });
}

export const revision = async () => (await transaction(() => false, true)).generation;
export const readVault = () => transaction(() => false);
export const save = (record, expected, replaceProtectedId = null) =>
  transaction((store, records, generation, wallets) => {
    if (generation !== expected || !valid(record)) return false;
    const previous = records.find((old) => old.trip === record.trip);
    if (personal(record) && previous && !personal(previous) && previous.id !== replaceProtectedId) return false;
    for (const old of records) if (old.user !== record.user) store.delete(old.trip);
    for (const wallet of wallets) {
      if (wallet.user !== record.user || (!personal(record) && wallet.trip === record.trip)) eraseWallet(store, wallet.trip);
    }
    store.put(record, record.trip);
    // A browser that cannot clone CryptoKey through IndexedDB must roll back
    // the entire refresh, retaining the last usable copy.
    if (personal(record)) {
      const check = store.get(record.trip);
      check.onsuccess = () => {
        if (!usable(check.result?.deviceKey)) store.transaction.abort();
      };
    }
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
    eraseWallet(store, trip);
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

// Adding an unrelated booking should not erase a previously authorized copy.
// An older copy has no scope and must be prepared again after reconnecting.
export function stillAllowed(saved, current) {
  if (!Array.isArray(saved) || !Array.isArray(current)) return saved === current;
  const allowed = new Set(current);
  return saved.every(key => allowed.has(key));
}

export async function reconcile(owner) {
  const { records, wallets } = await readVault();
  await Promise.all(wallets.map(async old => {
    let revoke = !valid(old) || (owner && owner !== old.user);
    if (!revoke && !owner && navigator.onLine) {
      try {
        const res = await fetch("/api/wallet?check=1", {
          headers: { "x-nippon-trip": old.trip, "x-wallet-owner": old.user },
          cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000),
        });
        revoke = [401, 403, 404].includes(res.status) || (res.ok && (await res.json()).version !== old.version);
      } catch { /* Keep an unexpired copy through network outages. */ }
    }
    if (revoke) await forgetWallet(old.trip, old.id);
  }));
  await Promise.all(
    records.map(async (old) => {
      const access = valid(old) && !owner && navigator.onLine ? await accessFor(old.trip).catch(() => null) : null;
      await transaction((store, current) => {
        const record = current.find((row) => row.id === old.id);
        if (!record) return false;
        if (!valid(record) || (owner && owner !== record.user) || (access && (access.user !== record.user || !stillAllowed(record.scope, access.scope)))) {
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

function eraseWallet(store, trip) {
  store.delete([0, trip]);
  store.delete(IDBKeyRange.bound([1, trip], [1, trip, []]));
}

export const forgetWallet = (trip, expectedId) =>
  transaction((store, records, generation, wallets) => {
    if (expectedId && !wallets.some(r => r.trip === trip && r.id === expectedId)) return false;
    eraseWallet(store, trip);
    return true;
  });

// Receipt photos are immutable. Bind their ciphertext to the account,
// trip and photo, so refreshing the index only downloads new photos.
function photoParams(record, id, index, iv) {
  return { name: "AES-GCM", iv, additionalData: encode(JSON.stringify(["wallet", record.user, record.trip, id, index])) };
}

export async function saveWallet(user, trip, version, data, receipts, download, expected) {
  const { records, wallets, generation } = await readVault();
  if (generation !== expected || records.some(r => r.trip === trip && !personal(r))) return false;
  const previous = wallets.find(r => r.user === user && r.trip === trip && valid(r));
  const record = await seal(null, { user, trip, pass: { updatedAt: version } }, Date.now(), data, null, previous?.deviceKey);
  record.wallet = true;
  record.photoIds = receipts.map(r => r.id);
  const pending = [];
  for (const row of receipts) {
    if (previous?.photoIds.includes(row.id)) continue;
    for (let index = 0; index < row.photos; index++) {
      const file = await download(row.id, index);
      const iv = random(12);
      const bytes = await crypto.subtle.encrypt(photoParams(record, row.id, index, iv), record.deviceKey, await file.arrayBuffer());
      pending.push({ key: [1, trip, row.id, index], value: { iv, bytes, type: file.type } });
    }
  }
  const result = await transaction((store, plans, current, saved) => {
    if (current !== expected || !valid(record)) return false;
    for (const plan of plans) if (plan.user !== user) store.delete(plan.trip);
    for (const old of saved) if (old.user !== user || (old.trip === trip && !previous)) eraseWallet(store, old.trip);
    for (const id of previous?.photoIds ?? []) {
      if (!record.photoIds.includes(id)) store.delete(IDBKeyRange.bound([1, trip, id], [1, trip, id, []]));
    }
    for (const { key, value } of pending) store.put(value, key);
    store.put(record, [0, trip]);
    const check = store.get([0, trip]);
    check.onsuccess = () => { if (!usable(check.result?.deviceKey)) store.transaction.abort(); };
    return true;
  });
  return result.changed;
}

export async function walletPhoto(record, id, index) {
  if (!valid(record) || !record.photoIds.includes(id)) throw Error("Expired");
  let request;
  await transaction((store, plans, generation, wallets) => {
    if (wallets.some(row => row.id === record.id)) request = store.get([1, record.trip, id, index]);
    return false;
  });
  const { iv, bytes, type } = request.result;
  const plain = await crypto.subtle.decrypt(photoParams(record, id, index, iv), record.deviceKey, bytes);
  return new Blob([plain], { type });
}
