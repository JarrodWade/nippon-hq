// A React callback ref limits the work to the mounted Chat loader. On a
// phone, paint the drawing directly even when CSS animation is suspended.
export function animateChatDaruma(element: HTMLSpanElement | null) {
  const drawing = element?.querySelector("svg > g");
  if (!element || !drawing) return;
  const touch = matchMedia("(pointer: coarse)");
  const standalone = Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  if (!touch.matches && !standalone) return;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  element.style.animation = "none";
  let inView = false;
  let frame = 0;
  let timer = 0;
  let disposed = false;

  function paint(now: number) {
    const phase = now / 1400 * 2 * Math.PI;
    const angle = -10 * Math.cos(phase);
    const rise = -2 * Math.sin(phase) ** 2;
    drawing!.setAttribute("transform", `rotate(${angle.toFixed(2)} 20 35.2) translate(0 ${rise.toFixed(2)})`);
    // Keep even a high-refresh display below 30 updates/s. No React renders.
    timer = window.setTimeout(() => { frame = requestAnimationFrame(paint); }, 34);
  }

  function stop() {
    cancelAnimationFrame(frame);
    window.clearTimeout(timer);
    drawing!.removeAttribute("transform");
  }

  function sync() {
    stop();
    if (!disposed && inView && !reduced.matches && document.visibilityState === "visible") {
      frame = requestAnimationFrame(paint);
    }
  }

  const observer = new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    sync();
  });
  observer.observe(element);
  reduced.addEventListener("change", sync);
  document.addEventListener("visibilitychange", sync);
  window.addEventListener("pagehide", stop);
  window.addEventListener("pageshow", sync);
  return () => {
    disposed = true;
    stop();
    observer.disconnect();
    reduced.removeEventListener("change", sync);
    document.removeEventListener("visibilitychange", sync);
    window.removeEventListener("pagehide", stop);
    window.removeEventListener("pageshow", sync);
    element.style.removeProperty("animation");
  };
}
