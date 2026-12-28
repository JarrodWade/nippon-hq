// Wait for a real page visit before redeeming an invitation or claiming
// a profile. A prefetched or prerendered page may never be opened.
export function whenVisible(run: () => void) {
  let cancelled = false;
  const cancel = () => {
    cancelled = true;
    document.removeEventListener("visibilitychange", start);
    document.removeEventListener("prerenderingchange", start);
  };
  function start() {
    if (cancelled || document.visibilityState !== "visible" ||
        ("prerendering" in document && document.prerendering)) return;
    cancel();
    run();
  }
  document.addEventListener("visibilitychange", start);
  document.addEventListener("prerenderingchange", start);
  queueMicrotask(start);
  return cancel;
}
