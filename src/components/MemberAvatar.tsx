"use client";

const AVATARS: Record<string, string> = {
  jarrod: "/avatars/jarrod.jpg",
  robby: "/avatars/robby.jpg",
  sam: "/avatars/sam.jpg",
  joel: "/avatars/joel.jpg",
};

const AVATARS_BY_ID: Record<string, string> = {
  "m-jarrod": "/avatars/jarrod.jpg",
  "m-robby": "/avatars/robby.jpg",
  "m-sam": "/avatars/sam.jpg",
  "m-joel": "/avatars/joel.jpg",
};

export function avatarSrc(name: string | null | undefined, id?: string | null): string | null {
  if (id && AVATARS_BY_ID[id]) return AVATARS_BY_ID[id]!;
  if (!name) return null;
  return AVATARS[name.trim().toLowerCase()] ?? null;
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
