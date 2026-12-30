"use client";

import { useEffect } from "react";

function readEnvInsetTop(): number {
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:absolute;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top,0px)";
  document.body.appendChild(probe);
  const value = Number.parseFloat(getComputedStyle(probe).paddingTop) || 0;
  probe.remove();
  return value;
}

function isStandaloneDisplay(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
  );
}

function isIPhone(): boolean {
  return /iPhone|iPod/.test(navigator.userAgent);
}

function fallbackIPhoneInset(): number {
  const longSide = Math.max(window.screen.width, window.screen.height);
  return longSide >= 812 ? 59 : 20;
}

function applySafeAreaInsets() {
  const envTop = readEnvInsetTop();
  let top = envTop;
  // A zero inset is normal when iOS already reserved the status bar.
  // Only older edge-to-edge installs may need our portrait fallback.
  const fullHeight = window.innerHeight >= window.screen.height - 1;
  if (top < 1 && fullHeight && window.innerHeight > window.innerWidth && isIPhone() && isStandaloneDisplay()) {
    top = fallbackIPhoneInset();
  }
  document.documentElement.style.setProperty("--app-safe-top", `${top}px`);
}

export function SafeAreaInsets() {
  useEffect(() => {
    applySafeAreaInsets();
    window.addEventListener("resize", applySafeAreaInsets);
    window.visualViewport?.addEventListener("resize", applySafeAreaInsets);
    return () => {
      window.removeEventListener("resize", applySafeAreaInsets);
      window.visualViewport?.removeEventListener("resize", applySafeAreaInsets);
    };
  }, []);

  return <div className="app-status-fill" aria-hidden="true" />;
}
