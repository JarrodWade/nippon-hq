"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { clearVault, purgeLegacy, reconcile } from "../../public/vault.js";

export function OfflineGuard() {
  const path = usePathname();
  useEffect(() => {
    purgeLegacy();
    const check = () => {
      if (!document.hidden)
        void (["/closed", "/sign-out", "/unlock"].includes(path) ? clearVault() : reconcile()).catch(() => {});
    };
    check();
    window.addEventListener("online", check);
    window.addEventListener("pageshow", check);
    document.addEventListener("visibilitychange", check);
    const timer = setInterval(check, 120000);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", check);
      window.removeEventListener("pageshow", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [path]);
  return null;
}
