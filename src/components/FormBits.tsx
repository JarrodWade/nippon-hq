"use client";

import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

export const formControlClass =
  "apple-form-control w-full bg-transparent text-left text-base text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)]";

/** Keyboard and capitalization hints that match iPhone field types. */
export const iosField = {
  words: {
    type: "text" as const,
    autoCapitalize: "words",
    autoCorrect: "on",
    autoComplete: "off",
    spellCheck: true,
    enterKeyHint: "next" as const,
  },
  sentences: {
    autoCapitalize: "sentences",
    autoCorrect: "on",
    autoComplete: "off",
    spellCheck: true,
  },
  characters: {
    type: "text" as const,
    autoCapitalize: "characters",
    autoCorrect: "off",
    autoComplete: "off",
    spellCheck: false,
    enterKeyHint: "next" as const,
  },
  url: {
    type: "url" as const,
    inputMode: "url" as const,
    autoCapitalize: "none",
    autoCorrect: "off",
    autoComplete: "url",
    spellCheck: false,
    enterKeyHint: "next" as const,
  },
  tel: {
    type: "tel" as const,
    inputMode: "tel" as const,
    autoComplete: "tel",
    enterKeyHint: "next" as const,
  },
  email: {
    type: "email" as const,
    inputMode: "email" as const,
    autoCapitalize: "none",
    autoCorrect: "off",
    autoComplete: "email",
    spellCheck: false,
    enterKeyHint: "next" as const,
  },
  numeric: {
    type: "text" as const,
    inputMode: "numeric" as const,
    pattern: "[0-9]*",
    autoComplete: "off",
    enterKeyHint: "next" as const,
  },
  date: {
    type: "date" as const,
  },
  time: {
    type: "time" as const,
  },
};

export function FormGroup({
  title,
  icon,
  mark,
  children,
}: {
  title?: string;
  icon?: ReactNode;
  mark?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div>
      {title ? (
        <p className="mb-1.5 flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
          {icon ? <span className="inline-flex text-[var(--ink)]">{icon}</span> : null}
          <span>{title}</span>
          {mark ? <span className="ml-auto inline-flex">{mark}</span> : null}
        </p>
      ) : null}
      <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">{children}</div>
    </div>
  );
}

export function FormRow({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <label htmlFor={htmlFor} className="flex min-h-[48px] items-center gap-3 px-3.5 py-1.5">
      <span className="w-[6.75rem] shrink-0 text-[15px] text-[var(--ink)]">{label}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </label>
  );
}

export function FormStack({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="px-3.5 py-2.5">
      <label htmlFor={htmlFor} className="block text-[15px] text-[var(--ink)]">
        {label}
      </label>
      <div className="mt-1.5">{children}</div>
    </div>
  );
}

export function FormInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${formControlClass} ${props.className ?? ""}`} />;
}

export function FormSelect(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={`${formControlClass} ${props.className ?? ""}`} />;
}

export function FormTextarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={`apple-form-control w-full bg-transparent text-base text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)] ${props.className ?? ""}`}
    />
  );
}

export function FormActions({
  saving,
  deleting,
  onDelete,
  saveLabel = "Save",
}: {
  saving: boolean;
  deleting?: boolean;
  onDelete?: () => void;
  saveLabel?: string;
}) {
  return (
    <div className="flex gap-2.5 pt-1">
      {onDelete ? (
        <button
          type="button"
          disabled={saving || deleting}
          onClick={onDelete}
          className="min-h-[48px] rounded-xl px-4 text-sm font-semibold text-[var(--danger)] disabled:opacity-50"
        >
          {deleting ? "..." : "Delete"}
        </button>
      ) : null}
      <button
        type="submit"
        disabled={saving || deleting}
        className="min-h-[48px] flex-1 rounded-xl bg-[var(--tokyo)] text-sm font-semibold text-white disabled:opacity-50"
      >
        {saving ? "Saving..." : saveLabel}
      </button>
    </div>
  );
}
