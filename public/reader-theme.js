// Both static readers load this before rendering, including on a cold offline start.
try {
  if (localStorage.getItem("nippon-hq:theme") === "dark") {
    document.documentElement.dataset.theme = "dark";
    document.querySelector('meta[name="theme-color"]').content = "#000000";
  }
} catch { /* Keep the light default when storage is unavailable. */ }
