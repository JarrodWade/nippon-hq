"use client";

const AVATARS: Record<string, string> = {
  jarrod: "/avatars/jarrod.jpg",
  robby: "/avatars/robby.jpg",
  sam: "/avatars/sam.jpg",
  joel: "/avatars/joel.jpg",
};

export function avatarSrc(name: string | null | undefined): string | null {
  if (!name) return null;
  return AVATARS[name.trim().toLowerCase()] ?? null;
}

export function MemberAvatar({
  name,
  photoUrl,
  size = 20,
  fallback = "?",
}: {
  name?: string | null;
  photoUrl?: string | null;
  size?: number;
  fallback?: string;
}) {
  const src = photoUrl || avatarSrc(name);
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
