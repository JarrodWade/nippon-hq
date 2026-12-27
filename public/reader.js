import {
  DAY,
  accessFor,
  forgetQr,
  revision,
  purgeLegacy,
  readVault,
  reconcile,
  remove,
  save,
  seal,
  unlock,
  valid,
} from "./vault.js";

const main = document.querySelector("main");
const status = document.querySelector("output");
const target = location.pathname === "/offline.html" && new URLSearchParams(location.search).get("trip");
const stamp = (value) => new Date(value).toLocaleString();
let view = 0;
let timer;
let busy = false;
const urls = [];

function element(parent, tag, text = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  parent.append(node);
  return node;
}
function button(parent, text, action, primary = false) {
  const node = element(parent, "button", text);
  if (primary) node.className = "primary";
  node.onclick = () => run(action);
}
function password(parent, label) {
  const field = element(parent, "input");
  field.type = "password";
  field.autocomplete = "off";
  field.placeholder = label;
  field.setAttribute("aria-label", label);
  return field;
}
function reset(message) {
  clearTimeout(timer);
  view++;
  main.replaceChildren();
  status.textContent = message;
  urls.splice(0).forEach((url) => URL.revokeObjectURL(url));
  window.scrollTo(0, 0);
  return view;
}
async function run(action) {
  if (busy) return;
  busy = true;
  const previous = view;
  try {
    await action();
  } catch {
    if (previous === view || !main.children.length) {
      status.textContent = "Unavailable. Check your connection, access and device storage, then retry.";
      window.scrollTo(0, 0);
    }
  } finally {
    busy = false;
  }
}

async function home(message = "") {
  const screen = reset(message || "Checking this device…");
  await reconcile();
  const { records } = await readVault();
  if (view !== screen) return;
  status.textContent =
    message ||
    (records.length
      ? "Saved copies · Read only. Changes and revocations need a connection."
      : "No saved trips available. Copies expire after 7 days or may be cleared by iOS. Prepare from Journey while online.");
  if (!navigator.onLine) status.textContent = "Offline · " + status.textContent;
  if (target && !records.some((r) => r.trip === target)) {
    button(main, "Prepare this trip", () => prepare(target), true);
  }
  for (const [index, record] of records.entries()) {
    const card = element(main, "section");
    element(card, "h2", record.trip === target ? "This trip" : "Saved trip " + (index + 1));
    if (record.qr) element(card, "p", "QR expires " + stamp(record.saved + DAY));
    element(card, "p", "Synced " + stamp(record.saved) + "\nExpires " + stamp(record.saved + 7 * DAY));
    const field = password(card, "Offline passphrase");
    button(
      card,
      "Unlock",
      async () => {
        const secret = field.value;
        field.value = "";
        let data;
        try {
          data = await unlock(secret, record);
        } catch {
          if (screen === view) status.textContent = "Wrong passphrase, expired or damaged copy.";
          return;
        }
        if (screen !== view) return;
        await reconcile();
        const { records, generation } = await readVault();
        const current = records.find((r) => r.id === record.id);
        if (screen !== view) return;
        if (!current || !valid(current)) return home("Copy expired or access changed.");
        if (!current.qr || !valid(current, 1)) data.qr = null;
        display(current, data, generation);
      },
      true,
    );
    button(card, "Refresh online", () => prepare(record.trip));
    button(card, "Remove from device", async () => {
      if (confirm("Delete this offline copy, including any saved tickets and QR images?")) {
        await remove(record.trip);
        await home("Removed from this device.");
      }
    });
  }
  if (!target) button(main, "Check again", () => home());
  if (records.length) {
    const next = Math.min(...records.map((r) => r.saved + (r.qr ? DAY : 7 * DAY)));
    timer = setTimeout(() => run(() => home("A saved copy expired.")), Math.max(0, next - Date.now()));
  }
}

function choice(parent, text) {
  const label = element(parent, "label");
  const field = element(label, "input");
  field.type = "checkbox";
  label.append(text);
  return field;
}

async function download(path, access, qr) {
  const response = await fetch(path, {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: { "x-nippon-trip": access.trip, "x-offline-owner": access.user },
  });
  const blob = await response.blob();
  if (
    !response.ok ||
    !blob.size ||
    !(/^image\/(jpeg|png|webp)$/.test(blob.type) || (!qr && blob.type === "application/pdf"))
  )
    throw Error("Missing file");
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function prepare(trip) {
  const screen = view;
  status.textContent = "Checking trip access…";
  const generation = await revision();
  const access = await accessFor(trip, true);
  if (screen !== view) return;
  if (generation !== (await revision())) return home("Access changed. Prepare again.");
  const form = reset("Private device only · Prepare in the Home Screen app while connected.");
  // Hide file names if a different tab clears or replaces this vault.
  async function checkForm() {
    if (view !== form) return;
    const changed = generation !== (await revision());
    if (view !== form) return;
    if (changed) return home("Access or storage changed.");
    timer = setTimeout(() => checkForm().catch(() => reset("Locked")), 2000);
  }
  void checkForm().catch(() => reset("Locked"));
  const card = element(main, "section");
  element(card, "h2", access.plan.name);
  element(
    card,
    "p",
    "7 days · Journey, stay notes, confirmations and backlog. External links need internet. Refresh replaces the entire copy. Select files and QR images again each time.",
  );
  const selected = [];
  for (const kind of ["entry", "taxfree"]) {
    if (kind === "entry" ? access.pass.hasEntryQr : access.pass.hasTaxFreeQr) {
      const name = kind === "entry" ? "Entry QR" : "Tax-free QR";
      selected.push({ name, kind, field: choice(card, name + " · 24 hours") });
    }
  }
  if (access.choices.length)
    element(card, "p", "Optional tickets and documents · PDF or image · up to 18 MB total including QR");
  for (const file of access.choices) selected.push({ ...file, field: choice(card, file.name) });
  element(
    card,
    "p",
    "Use a unique passphrase of 12+ characters. Anyone with it can read this copy until expiry. There is no recovery. Sign-out clears all copies.",
  );
  const first = password(card, "New offline passphrase");
  const second = password(card, "Repeat passphrase");
  const notice = element(card, "output");
  button(
    card,
    "Save encrypted copy",
    async () => {
      const password = first.value;
      if (password.trim().length < 12 || password !== second.value) {
        notice.textContent = "Enter matching passphrases of at least 12 characters.";
        return;
      }
      first.value = second.value = "";
      const chosen = selected.filter((row) => row.field.checked);
      notice.textContent = "Preparing reader…";
      await navigator.serviceWorker.register("/offline-sw.js", { updateViaCache: "none" });
      await Promise.race([navigator.serviceWorker.ready, new Promise((_, reject) => setTimeout(reject, 15000))]);
      const shell = await Promise.all(
        ["/offline.html", "/reader.js", "/vault.js"].map((path) => caches.match(path)),
      );
      if (shell.some((response) => !response)) throw Error("Reader unavailable");
      if (form !== view) return;
      const saved = Date.now();
      const fresh = await accessFor(trip, true);
      if (fresh.user !== access.user || fresh.pass.updatedAt !== access.pass.updatedAt)
        return home("Access or QR changed. Prepare again.");
      const files = [],
        qr = [],
        missing = [];
      let remaining = 24 * 1024 * 1024;
      for (const file of chosen) {
        if (view !== form) return;
        notice.textContent = "Saving " + file.name + "…";
        try {
          if (!file.kind && !fresh.choices.some((row) => row.id === file.id)) throw Error("Removed");
          const path = file.kind
            ? "/api/visit-japan/qr?kind=" + file.kind
            : "/api/images/" + encodeURIComponent(file.id);
          const url = await download(path, fresh, file.kind);
          if (url.length > remaining) throw Error("Size limit");
          remaining -= url.length;
          (file.kind ? qr : files).push({ name: file.name, url });
        } catch {
          missing.push(file.name);
        }
      }
      notice.textContent = "Encrypting…";
      const record = await seal(
        password,
        fresh,
        saved,
        { plan: fresh.plan, files, missing, hadQr: !!qr.length },
        qr.length ? qr : null,
      );
      const check = await accessFor(trip);
      if (view !== form) return;
      if (
        check.user !== access.user ||
        check.pass.updatedAt !== access.pass.updatedAt ||
        !(await save(record, generation)).changed
      )
        return home("Access or storage changed. Prepare again.");
      if (form !== view) return;
      await home(
        missing.length
          ? "Partial copy. Unavailable: " + missing.join(", ")
          : "Saved. Test unlocking before you travel.",
      );
    },
    true,
  );
  button(card, "Cancel", () => home());
}

function display(record, data, generation) {
  const screen = reset(
    "Offline copy · Read only" +
      (valid(record, 1) ? "" : " · Stale, refresh online") +
      "\nSynced " +
      stamp(record.saved) +
      " · Expires " +
      stamp(record.saved + 7 * DAY),
  );
  const { plan, files, missing, qr, hadQr } = data;
  element(main, "h2", plan.name);
  button(main, "Lock", () => home());
  if (missing.length) element(main, "output", "Partial · Unavailable: " + missing.join(", "));
  if (plan.review)
    element(main, "p", plan.review + " incomplete booking(s). Check Journey online for missing dates or routes.");
  if (hadQr)
    element(
      main,
      "p",
      qr ? "QR expires " + stamp(record.saved + DAY) : "QR expired or removed. Prepare again online.",
    );
  if (qr)
    button(main, "Remove offline QR images", async () => {
      await forgetQr(record.trip);
      await home("QR images removed.");
    });
  for (const file of [...(qr || []), ...files]) {
    const panel = element(main, "details");
    element(panel, "summary", file.name);
    panel.ontoggle = () => {
      if (!panel.open || panel.children.length > 1) return;
      if (file.url.startsWith("data:application/pdf;")) {
        const binary = atob(file.url.split(",")[1]);
        const url = URL.createObjectURL(
          new Blob([Uint8Array.from(binary, (c) => c.charCodeAt(0))], { type: "application/pdf" }),
        );
        urls.push(url);
        element(panel, "iframe").src = url;
        element(panel, "p", "PDF preview depends on your browser. Check all pages before departure.");
      } else {
        const image = element(panel, "img");
        image.alt = file.name;
        image.onerror = () => element(panel, "output", "Image unavailable");
        image.src = file.url;
      }
    };
  }
  const rows = (parent, values) => {
    parent.replaceChildren();
    if (!values.length) element(parent, "p", "Nothing saved");
    for (const value of values) element(parent, "article", value);
  };
  const day = element(main, "section");
  element(day, "h2", "Journey");
  if (plan.days.length) {
    const select = element(day, "select");
    select.setAttribute("aria-label", "Travel date");
    const today = new Intl.DateTimeFormat("sv-SE").format(new Date());
    for (const item of plan.days) element(select, "option", item.date + (item.date === today ? " · Today" : ""));
    const index = plan.days.findIndex((item) => item.date >= today);
    select.selectedIndex = index < 0 ? plan.days.length - 1 : index;
    const items = element(day, "div");
    select.onchange = () => rows(items, plan.days[select.selectedIndex].rows);
    select.onchange();
  } else element(day, "p", "No dated plans");
  for (const [title, values] of [
    ["宿 · Hotels", plan.stays],
    ["Saved backlog", plan.backlog],
  ]) {
    const panel = element(main, "details");
    element(panel, "summary", title + " · " + values.length);
    rows(element(panel, "div"), values);
  }
  let lastCheck = Date.now();
  async function watch() {
    if (Date.now() - lastCheck >= 120000) {
      lastCheck = Date.now();
      void reconcile().catch(() => {});
    }
    const changed = generation !== (await revision());
    if (screen !== view) return;
    if (changed || !valid(record) || (qr && !valid(record, 1))) {
      return home("Locked. A copy expired or changed.");
    }
    const remaining = record.saved + (qr ? DAY : 7 * DAY) - Date.now();
    timer = setTimeout(() => watch().catch(() => reset("Storage unavailable.")), Math.min(2000, remaining));
  }
  void watch().catch(() => reset("Storage unavailable."));
}

purgeLegacy();
window.addEventListener("pagehide", () => reset("Locked"));
document.addEventListener("visibilitychange", () => {
  if (document.hidden) reset("Locked");
  else void home().catch(() => reset("Storage unavailable."));
});
window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});
window.addEventListener(
  "online",
  () => void home("Reconnected. Check for updates online.").catch(() => reset("Locked")),
);
void run(() => home());
