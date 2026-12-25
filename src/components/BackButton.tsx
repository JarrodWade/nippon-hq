"use client";

import Link from "next/link";

export function BackButton({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      aria-label={`Back to ${label}`}
      className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-full border border-white/[0.09] bg-[#1C1C1E] py-1.5 pl-2 pr-3.5 text-sm font-bold tracking-tight text-white active:scale-95"
    >
      <svg
        viewBox="0 0 24 24"
        className="h-5 w-5 shrink-0"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M15 6l-6 6 6 6" />
      </svg>
      <span>{label}</span>
    </Link>
  );
}
