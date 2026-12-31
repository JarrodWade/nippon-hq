import { DAY, forgetWallet, readVault, saveWallet } from "../../public/vault.js";
import { price, runningTotal, type Wallet } from "@/lib/wallet";
import { apiJson, apiResponse } from "./api";

async function prepareReader() {
  const registration = await navigator.serviceWorker.register("/offline-sw.js", { updateViaCache: "none" });
  // ready can point to the previous worker while an upgrade is installing.
  // Wait for the reader that actually understands wallet records.
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const cache = (await caches.keys()).find(key => Number(/^nhq-reader-(\d+)$/.exec(key)?.[1]) >= 17);
    if (registration.active && !registration.installing && !registration.waiting && cache &&
      await caches.match("/reader.js", { cacheName: cache }) &&
      await caches.match("/offline.html", { cacheName: cache })) return;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw Error("Reader unavailable");
}

export function walletClient(user: string, trip: string, name: string) {
  const headers = { "x-nippon-trip": trip, "x-wallet-owner": user };
  const photo = async (id: string, index: number | "preview", signal?: AbortSignal) => {
    const res = await apiResponse("/api/wallet?id=" + encodeURIComponent(id) + "&photo=" + index, { headers, cache: "no-store", signal });
    return res.blob();
  };
  const list = () => apiJson<Wallet>("/api/wallet", { headers, cache: "no-store" });

  async function sync(wallet: Wallet, enable: boolean, generation: number, uploaded?: { id: string; files: Blob[] }) {
    const { records, wallets } = await readVault();
    const old = wallets.find(r => r.trip === trip && r.user === user);
    if (!wallet.receipts.length) {
      if (old) await forgetWallet(trip, old.id);
      return "";
    }
    if (records.some(r => r.trip === trip && r.mode !== "personal")) {
      return "Receipts stay online while this trip uses an offline passphrase.";
    }
    if (!enable && !old) return "";
    try {
      await prepareReader();
      if (old?.version === wallet.version && Date.now() - old.saved < DAY && !enable) return "Available offline";
      const items = wallet.receipts.map(r => ({
        id: r.id, photos: r.photos,
        label: [r.shop || "Receipt", r.purchased, r.amount === null ? "" : price(r.amount, r.currency),
          r.taxFree ? "Tax-free" : ""].filter(Boolean).join(" · "),
      }));
      const saved = await saveWallet(user, trip, wallet.version, { name, total: runningTotal(wallet), items }, items,
        (id, i) => uploaded?.id === id ? Promise.resolve(uploaded.files[i]) : photo(id, i), generation);
      if (!saved) throw Error("Storage changed");
      return "Available offline";
    } catch {
      if (old && old.version !== wallet.version) await forgetWallet(trip, old.id);
      return "Saved online. Couldn’t refresh this device.";
    }
  }
  return { headers, list, photo, sync };
}
