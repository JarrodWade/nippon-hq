import { bookingLinks, destination, safeTrip, searchTopics } from "./field-guide.js";

try {
  if (localStorage.getItem("nippon-hq:theme") === "light") {
    document.documentElement.dataset.theme = "light";
    document.querySelector('meta[name="theme-color"]').content = "#f2f2f7";
  }
} catch { /* Stick with the app default when storage is unavailable. */ }

const params = new URLSearchParams(location.hash.slice(1));
const trip = safeTrip(params.get("trip"));
const main = document.querySelector("main");
const input = document.querySelector("input");
const back = document.querySelector("#back");
const status = document.querySelector("#status");

if (document.referrer && new URL(document.referrer).origin === location.origin && history.length > 1) {
  back.addEventListener("click", event => {
    event.preventDefault();
    history.back();
  });
}

function append(parent, tag, text) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  parent.append(node);
  return node;
}

function connectivity() {
  const offline = !navigator.onLine;
  back.href = offline || params.has("reader") ? "/offline.html" : trip ? "/trips/" + trip : "/";
  for (const link of main.querySelectorAll("a")) {
    link.hidden = offline && link.pathname !== "/offline.html";
  }
  const count = main.children.length;
  status.textContent = (count === 0 ? "No results. Try “email”, “drive” or “receipt”." :
    count + (count === 1 ? " topic" : " topics")) +
    (offline ? " · Offline. Reconnect to open the app and make changes." : "");
}

function render(selected) {
  main.replaceChildren();
  for (const topic of searchTopics(input.value)) {
    const card = append(main, "details");
    append(card, "summary", topic.title);
    const steps = append(card, "ol");
    for (const step of topic.steps) append(steps, "li", step);
    const target = destination(topic.id, trip);
    append(card, "a", target.label + " →").href = target.href;
    if (topic.id === "bookings" && trip) {
      const links = append(card, "div");
      links.className = "booking-links";
      for (const { label, href } of bookingLinks(trip)) append(links, "a", label).href = href;
    }
    if (topic.id === selected) {
      card.open = true;
      requestAnimationFrame(() => card.scrollIntoView());
    }
  }
  connectivity();
}

input.addEventListener("input", () => { render(); window.scrollTo(0, 0); });
input.form.addEventListener("submit", event => { event.preventDefault(); input.blur(); });
main.addEventListener("click", () => input.blur());
window.addEventListener("offline", connectivity);
window.addEventListener("online", connectivity);
window.addEventListener("pageshow", connectivity);
render(params.get("topic"));
if (navigator.onLine && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("/offline-sw.js", { updateViaCache: "none" }).catch(() => {
    status.textContent = "Couldn’t save the guide offline. Try again online.";
  });
}
