/** Keep scrolling while the finger rests near a visible edge, but stay in this day. */
export function dragScroll(y: number, top: number, bottom: number, first: number, last: number) {
  const edge = Math.min(60, (bottom - top) / 4);
  if (edge <= 0) return 0;
  if (y < top + edge && first < top) return -Math.min(top - first, 12, (top + edge - y) / 4);
  if (y > bottom - edge && last > bottom) return Math.min(last - bottom, 12, (y - bottom + edge) / 4);
  return 0;
}

export function beginJourneyDrag(
  start: PointerEvent, handle: HTMLButtonElement, list: HTMLElement, source: number,
  preview: (to: number | null) => void, drop: (to: number) => void,
) {
  const rows = Array.from(list.querySelectorAll<HTMLElement>("[data-position]"));
  const strip = document.getElementById("date-strip");
  const tabs = document.querySelector(".trip-bottom-tabs");
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  const id = start.pointerId;
  let frame = 0;
  let y = start.clientY;
  let moved = false;
  let previous = source;

  function destination() {
    const index = rows.findIndex(row => row.getBoundingClientRect().bottom > y);
    return index < 0 ? rows.length - 1 : index;
  }
  function paint() {
    frame = 0;
    const index = destination();
    if (index !== previous) preview(index);
    previous = index;
    const viewport = window.visualViewport;
    const offset = viewport?.offsetTop ?? 0;
    const top = Math.max(offset, strip?.getBoundingClientRect().bottom ?? 0);
    const bottom = Math.min(offset + (viewport?.height ?? window.innerHeight), tabs?.getBoundingClientRect().top ?? Infinity);
    const delta = dragScroll(y, top, bottom, rows[0].getBoundingClientRect().top, rows[rows.length - 1].getBoundingClientRect().bottom);
    if (delta) {
      window.scrollBy(0, delta);
      frame = requestAnimationFrame(paint);
    }
  }
  function cancel() {
    if (controller.signal.aborted) return;
    controller.abort();
    cancelAnimationFrame(frame);
    if (handle.hasPointerCapture?.(id)) handle.releasePointerCapture(id);
    preview(null);
  }
  function interrupted(event: PointerEvent) {
    if (event.pointerId === id) cancel();
  }

  // Keep listening outside the button if a browser cannot grant capture.
  try { handle.setPointerCapture?.(id); } catch { /* window listeners still track this pointer */ }
  handle.addEventListener("lostpointercapture", interrupted, options);
  window.addEventListener("pointercancel", interrupted, options);
  window.addEventListener("pointerdown", cancel, options);
  // A pointer press also blurs the previously focused button. Capturing
  // that child event would cancel the new drag before its first move.
  window.addEventListener("blur", cancel, { signal: controller.signal });
  document.addEventListener("visibilitychange", cancel, options);
  window.addEventListener("keydown", event => {
    if (event.key === "Escape") cancel();
  }, options);
  window.addEventListener("pointermove", event => {
    if (event.pointerId !== id) return;
    y = event.clientY;
    if (!moved && Math.abs(y - start.clientY) < 5) return;
    moved = true;
    if (!frame) frame = requestAnimationFrame(paint);
  }, options);
  window.addEventListener("pointerup", event => {
    if (event.pointerId !== id) return;
    y = event.clientY;
    const index = destination();
    cancel();
    if (moved && index !== source) drop(index);
  }, options);
  preview(source);
  return cancel;
}
