import {
  DAY,
  forgetWallet,
  walletPhoto,
  accessFor,
  forgetQr,
  personal,
  revision,
  purgeLegacy,
  readVault,
  reconcile,
  remove,
  save,
  stillAllowed,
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
  const { records, wallets } = await readVault();
  if (view !== screen) return;
  status.textContent =
    message ||
    (records.length || wallets.length
      ? "Saved copies · Read only. Access changes apply after a successful online check. Offline copies may remain readable for 7 days."
      : "No saved trips available. Copies expire after 7 days or may be cleared by iOS. Prepare from Journey while online.");
  if (!navigator.onLine) status.textContent = "Offline · " + status.textContent;
  for (const wallet of wallets) {
    const summary = await unlock(null, wallet).catch(() => null);
    if (screen !== view) return;
    const card = element(main, "section");
    element(card, "h2", "Receipt wallet");
    element(card, "p", (summary?.name ?? "Refresh online") + " · Expires " + stamp(wallet.saved + 7 * DAY));
    if (summary) button(card, "Open receipts (" + summary.items.length + ")", async () => {
      const { wallets, generation } = await readVault();
      if (screen !== view) return;
      if (!valid(wallet) || !wallets.some(row => row.id === wallet.id)) return home("Copy expired or changed.");
      displayWallet(wallet, summary, generation);
    }, true);
    button(card, "Remove offline receipts", async () => {
      if (confirm("Remove the wallet from this device? Your online receipts will stay saved.")) {
        await forgetWallet(wallet.trip, wallet.id);
        await home("Removed offline receipts.");
      }
    });
  }
  if (target && !records.some((r) => r.trip === target)) {
    button(main, "Prepare this trip", () => prepare(target), true);
  }
  for (const [index, record] of records.entries()) {
    const card = element(main, "section");
    element(card, "h2", record.trip === target ? "This trip" : "Saved trip " + (index + 1));
    if (record.qr) element(card, "p", "QR expires " + stamp(record.saved + DAY));
    element(card, "p", "Synced " + stamp(record.saved) + "\nExpires " + stamp(record.saved + 7 * DAY));
    const field = personal(record) ? null : password(card, "Offline passphrase");
    if (!field) element(card, "p", "Personal phone · No extra passphrase");
    button(
      card,
      field ? "Unlock" : "Open trip",
      async () => {
        const secret = field ? field.value : null;
        if (field) field.value = "";
        let data;
        try {
          data = await unlock(secret, record);
        } catch {
          if (screen === view)
            status.textContent = field
              ? "Wrong passphrase, expired or damaged copy."
              : "Cannot open this device copy. Prepare again online.";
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
      if (confirm("Delete this offline copy, including any saved tickets, receipts and QR images?")) {
        await remove(record.trip);
        await home("Removed from this device.");
      }
    });
  }
  if (!target) button(main, "Check again", () => home());
  if (records.length || wallets.length) {
    const next = Math.min(...[...records, ...wallets].map((r) => r.saved + (r.qr ? DAY : 7 * DAY)));
    timer = setTimeout(() => run(() => home("A saved copy expired.")), Math.max(0, next - Date.now()));
  }
}

function displayWallet(record, data, generation) {
  const screen = reset("Private receipts · Read only · Expires " + stamp(record.saved + 7 * DAY));
  element(main, "h2", data.name);
  if (data.total) element(main, "p", data.total);
  button(main, "Close wallet", () => home());
  for (const row of data.items) {
    const panel = element(main, "details");
    element(panel, "summary", row.label);
    panel.ontoggle = async () => {
      if (!panel.open || panel.children.length > 1) return;
      const photos = element(panel, "div");
      try {
        for (let i = 0; i < row.photos; i++) {
          const blob = await walletPhoto(record, row.id, i);
          if (screen !== view) return;
          const image = element(photos, "img");
          image.alt = row.label + " · " + (i + 1);
          image.src = URL.createObjectURL(blob);
          urls.push(image.src);
        }
      } catch { element(photos, "output", "Photo unavailable. Reopen Wallet online."); }
    };
  }
  let lastCheck = Date.now();
  async function watch() {
    if (Date.now() - lastCheck >= 120000) {
      lastCheck = Date.now();
      await reconcile();
    }
    const changed = await revision() !== generation;
    if (screen !== view) return;
    if (changed || !valid(record)) return home("Copy expired or changed.");
    timer = setTimeout(() => watch().catch(() => reset("Storage unavailable.")), 2000);
  }
  void watch().catch(() => reset("Storage unavailable."));
}

function choice(parent, text) {
  const label = element(parent, "label");
  const field = element(label, "input");
  field.type = "checkbox";
  label.append(text);
  return field;
}

const ticketPrefix = "wallet-ticket:";
const walletTicket = file => file.id?.startsWith(ticketPrefix);

function filePath(file) {
  if (file.kind) return "/api/visit-japan/qr?kind=" + file.kind;
  if (walletTicket(file)) return "/api/tickets?id=" + encodeURIComponent(file.id.slice(ticketPrefix.length));
  return "/api/images/" + encodeURIComponent(file.id);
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
  const { records, wallets, generation } = await readVault();
  const previous = records.find((record) => record.trip === trip);
  const protectedCopy = previous && !personal(previous);
  const access = await accessFor(trip, true);
  if (screen !== view) return;
  if (generation !== (await revision())) return home("Access changed. Prepare again.");
  if (previous && previous.user !== access.user) {
    await reconcile(access.user);
    return home("Account changed. Prepare again.");
  }
  const form = reset("Prepare in the Home Screen app while connected.");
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
  if (wallets.some(r => r.trip === trip))
    element(card, "p", "Choosing a passphrase removes the separate receipt wallet from this device.");
  element(
    card,
    "p",
    "7 days · Journey, stay notes, confirmations and backlog. Revoked tickets may remain readable offline until expiry or a successful online check. Live ticket links need internet. Refresh replaces the entire copy. Check your selections each time.",
  );
  const selected = [];
  for (const kind of ["entry", "taxfree"]) {
    if (kind === "entry" ? access.pass.hasEntryQr : access.pass.hasTaxFreeQr) {
      const name = kind === "entry" ? "Entry QR" : "Tax-free QR";
      selected.push({ name, kind, field: choice(card, name + " · 24 hours") });
    }
  }
  if (access.choices.length) element(card, "p", "PDF or image · up to 18 MB total including QR");
  const tickets = access.choices.filter(walletTicket);
  if (tickets.length) element(card, "h3", "Wallet tickets");
  for (const ticket of tickets) {
    const field = choice(card, ticket.name);
    field.checked = true;
    selected.push({ ...ticket, field });
  }
  const other = access.choices.filter(file => !walletTicket(file));
  if (other.length) element(card, "h3", "Other documents");
  for (const file of other) selected.push({ ...file, field: choice(card, file.name) });
  const extra = choice(card, "Require an extra passphrase");
  extra.checked = Boolean(protectedCopy);
  const explanation = element(card, "p");
  const fields = element(card, "div");
  const first = password(fields, "New offline passphrase");
  const second = password(fields, "Repeat passphrase");
  function showMode() {
    fields.hidden = !extra.checked;
    first.value = second.value = "";
    explanation.textContent = extra.checked
      ? "Use a unique passphrase of 12+ characters. You’ll need it each time you open this copy. There is no recovery."
      : "Personal phone · Anyone with access to your unlocked phone can view this copy, including saved tickets and QR images.";
  }
  extra.onchange = showMode;
  showMode();
  const notice = element(card, "output");
  button(
    card,
    "Save encrypted copy",
    async () => {
      const password = extra.checked ? first.value : null;
      if (password !== null && (password.trim().length < 12 || password !== second.value)) {
        notice.textContent = "Enter matching passphrases of at least 12 characters.";
        return;
      }
      const downgrade = protectedCopy && password === null;
      if (
        downgrade &&
        !confirm(
          "Replace your passphrase-protected copy? Anyone with access to your unlocked phone will be able to view the new copy without a passphrase.",
        )
      )
        return;
      first.value = second.value = "";
      card.inert = true;
      try {
        const chosen = selected.filter((row) => row.field.checked);
        notice.textContent = "Preparing reader…";
        await navigator.serviceWorker.register("/offline-sw.js", { updateViaCache: "none" });
        await Promise.race([navigator.serviceWorker.ready, new Promise((_, reject) => setTimeout(reject, 15000))]);
        const shell = await Promise.all(
          ["/field-guide.html", "/field-guide.js", "/guide-reader.js", "/offline.html", "/reader-theme.js", "/reader.js", "/vault.js"].map((path) => caches.match(path)),
        );
        if (shell.some((response) => !response)) throw Error("Reader unavailable");
        if (form !== view) return;
        const saved = Date.now();
        const fresh = await accessFor(trip, true);
        if (fresh.user !== access.user || !stillAllowed(access.scope, fresh.scope) || fresh.pass.updatedAt !== access.pass.updatedAt)
          return home("Access or QR changed. Prepare again.");
        const files = [],
          qr = [],
          missing = [];
        // Unselected tickets do not affect this copy. Selected tickets
        // include their private label even when a download fails.
        const omitted = new Set(fresh.choices.filter(walletTicket).map(file => file.scopeKey));
        let remaining = 24 * 1024 * 1024;
        for (const file of chosen) {
          if (view !== form) return;
          notice.textContent = "Saving " + file.name + "…";
          if (walletTicket(file)) omitted.delete(file.scopeKey);
          try {
            if (!file.kind && !fresh.choices.some((row) => row.id === file.id)) throw Error("Removed");
            const url = await download(filePath(file), fresh, file.kind);
            if (url.length > remaining) throw Error("Size limit");
            remaining -= url.length;
            if (walletTicket(file)) files.push({ name: file.name, url, ticket: true });
            else (file.kind ? qr : files).push({ name: file.name, url });
          } catch {
            missing.push(file.name);
          }
        }
        notice.textContent = "Encrypting…";
        let record;
        try {
          record = await seal(
            password,
            { ...fresh, scope: fresh.scope?.filter(key => !omitted.has(key)) },
            saved,
            { plan: fresh.plan, files, missing, hadQr: !!qr.length },
            qr.length ? qr : null,
          );
        } catch {
          notice.textContent =
            password === null
              ? "Secure device key unavailable. Try an extra passphrase."
              : "Encryption unavailable. Nothing saved.";
          return;
        }
        const check = await accessFor(trip);
        if (view !== form) return;
        if (check.user !== access.user || !stillAllowed(fresh.scope, check.scope) || check.pass.updatedAt !== access.pass.updatedAt)
          return home("Access or QR changed. Prepare again.");
        try {
          const result = await save(record, generation, downgrade ? previous.id : null);
          if (!result.changed) return home("Access or storage changed. Prepare again.");
        } catch {
          notice.textContent =
            password === null
              ? "Couldn’t store the encrypted copy. Check storage or try an extra passphrase."
              : "Couldn’t store the encrypted copy. Check device storage.";
          return;
        }
        if (form !== view) return;
        await home(
          missing.length
            ? "Partial copy. Unavailable: " + missing.join(", ")
            : "Saved. Test opening the copy before you travel.",
        );
      } finally {
        card.inert = false;
      }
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
  button(main, personal(record) ? "Close trip" : "Lock", () => home());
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
  const tickets = files.filter(file => file.ticket);
  const other = [...(qr || []), ...files.filter(file => !file.ticket)];
  for (const file of [...tickets, ...other]) {
    if (file === tickets[0]) element(main, "h3", "Wallet tickets");
    if (tickets.length && file === other[0]) element(main, "h3", "QR and documents");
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
        const preview = element(panel, "iframe");
        preview.title = file.name;
        preview.src = url;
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
      return home("A copy expired or changed.");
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
