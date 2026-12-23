"use client";

import { useState } from "react";
import { getCityTheme } from "./city-theme";

export function CityPhoto({ name, size = 36 }: { name: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  const theme = getCityTheme(name);
  if (failed) {
    return (
      <span
        className="inline-flex shrink-0 items-center justify-center rounded-full text-[10px] font-extrabold text-white"
        style={{ width: size, height: size, background: theme.cssVar }}
        aria-hidden="true"
      >
        {theme.code}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/api/city-photo?name=${encodeURIComponent(name)}`}
      alt=""
      width={size}
      height={size}
      onError={() => setFailed(true)}
      className="shrink-0 rounded-full object-cover"
      style={{ width: size, height: size, boxShadow: `0 0 0 2px ${theme.cssVar}` }}
    />
  );
}
