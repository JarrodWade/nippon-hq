"use client";

import type { Member } from "@/lib/contract";
import { MemberAvatar } from "./MemberAvatar";

// null follows trip membership. A named selection, even when it includes every
// current traveler, stays explicit. An empty selection needs a decision.
export function ParticipantPicker({
  members, value, onChange, label = "Who’s traveling", meId, fixed = false,
}: {
  members: Member[];
  value: string[] | null;
  onChange: (ids: string[] | null) => void;
  label?: string;
  meId?: string | null;
  fixed?: boolean;
}) {
  const all = members.map(m => m.id);
  const selected = value ?? all;
  const me = members.find(m => m.id === meId);
  const button = "inline-flex min-h-11 max-w-full items-center justify-center gap-1.5 rounded-full border px-3 text-sm font-semibold";
  const style = (pressed: boolean) => button + (pressed
    ? " border-transparent bg-[var(--ink)] text-[var(--bg)]"
    : " border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)]");
  return <fieldset className="min-w-0">
    <legend className="mb-1 text-sm font-bold text-[var(--ink)]">{label}</legend>
    <div className="mb-1.5 flex flex-wrap items-center gap-2">
      <button type="button" className={style(fixed ? all.every(id => selected.includes(id)) : value === null)}
        aria-pressed={fixed ? all.every(id => selected.includes(id)) : value === null}
        onClick={() => onChange(fixed ? all : null)}>{fixed ? "All now" : "Everyone"}</button>
      {me && <button type="button" className={button + " border-[var(--border-strong)] text-[var(--ink)]"}
        onClick={() => onChange([me.id])}>You only</button>}
    </div>
    <div className="flex flex-wrap gap-1.5">
      {members.map(member => {
        const on = selected.includes(member.id);
        return <button type="button" key={member.id} aria-pressed={on}
          className={style(on)} onClick={() => onChange(on
            ? selected.filter(id => id !== member.id) : [...selected, member.id])}>
          <span className="shrink-0" aria-hidden="true">
            <MemberAvatar id={member.id} name={member.name} photoUrl={member.photoUrl} size={22} />
          </span>
          <span className="min-w-0 [overflow-wrap:anywhere]">{member.name}</span>
          {on && <span aria-hidden="true" className="shrink-0 text-xs">✓</span>}
        </button>;
      })}
    </div>
  </fieldset>;
}
