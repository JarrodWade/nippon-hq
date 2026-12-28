"use client";

import { bundledAvatar } from "@/lib/bundled-avatar";

export function avatarSrc(name: string | null | undefined, id?: string | null): string | null {
  // Legacy traveler labels may have no account ID.
  return bundledAvatar(id || (name ? "m-" + name.trim().toLowerCase() : null));
}

export function MemberAvatar({
  name,
  id,
  photoUrl,
  size = 20,
  fallback = "?",
}: {
  name?: string | null;
  id?: string | null;
  photoUrl?: string | null;
  size?: number;
  fallback?: string;
}) {
  const src = photoUrl || avatarSrc(name, id);
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
      style={{ width: size, height: size, background: name ? "var(--tokyo)" : "var(--ink-muted)" }}
    >
      {(name?.trim().slice(0, 1) || fallback).toUpperCase()}
    </span>
  );
}
