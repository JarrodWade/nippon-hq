"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FriendList, FriendRequest, TripInvitation } from "@/lib/friends";
import { apiJson } from "./api";

const button = "min-h-11 shrink-0 rounded-xl px-3 text-sm font-semibold text-[var(--ink)] border border-[var(--border)] disabled:opacity-50";
const primary = "min-h-11 shrink-0 rounded-xl px-3 text-sm font-bold bg-[var(--tokyo)] text-black disabled:opacity-50";
const row = "flex items-center justify-between gap-2 py-1.5";
const note = "text-xs leading-relaxed text-[var(--ink-muted)]";
const card = "rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 text-sm";

type Result = { name?: string; code?: string; codeId?: string; tripId?: string };

// Account-scoped components remount on identity changes. Ignore old reads when
// a decision starts, and refresh on return to the Home Screen app, without polling.
function useFriends<T>(path: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const [loadingError, setLoadingError] = useState(false);
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const revision = useRef(0);
  const refresh = useCallback(async () => {
    const current = ++revision.current;
    try {
      const next = await apiJson<T>(path);
      if (current === revision.current) { setData(next); setLoadingError(false); }
    } catch {
      if (current === revision.current) setLoadingError(true);
    }
  }, [path]);
  useEffect(() => {
    const resume = () => { if (!document.hidden && !active.current) void refresh(); };
    resume();
    const restored = (event: PageTransitionEvent) => { if (event.persisted) resume(); };
    window.addEventListener("pageshow", restored);
    document.addEventListener("visibilitychange", resume);
    return () => {
      revision.current++;
      window.removeEventListener("pageshow", restored);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [refresh]);
  async function send(request: FriendRequest, done?: (response: Result) => void) {
    if (active.current) return;
    active.current = true;
    revision.current++;
    setBusy(true);
    setError("");
    try {
      const result = await apiJson<Result>("/api/friends", { method: "POST", body: JSON.stringify(request) });
      done?.(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t confirm the change.");
    } finally {
      await refresh();
      setBusy(false);
      active.current = false;
    }
  }
  const problem = (error || loadingError) && <div role="alert" className="text-sm text-[var(--danger)]">
    {error || "Couldn’t load invitations. Check your connection."}
    <button type="button" className="min-h-11 px-2 underline" disabled={busy}
      onClick={() => { setError(""); void refresh(); }}>Refresh</button>
  </div>;
  return { data, send, busy, problem };
}

export function ProfileFriends({ expanded }: { expanded: boolean }) {
  const { data, send, busy, problem } = useFriends<FriendList>("/api/friends");
  const [created, setCreated] = useState<Result>();
  const [code, setCode] = useState("");
  const [preview, setPreview] = useState("");
  const [notice, setNotice] = useState("");
  const visibleCode = created?.codeId && data?.codeId === created.codeId ? created.code : null;
  const [open, setOpen] = useState(expanded);
  useEffect(() => { if (expanded) setOpen(true); }, [expanded]);
  return <section id="friends" aria-label="Friends" tabIndex={-1}
    style={{ scrollMarginTop: "calc(6rem + var(--app-safe-top, 0px))" }}
    className="mb-6 rounded-[20px] border border-[var(--border)] bg-[var(--surface)] px-4">
    <button className="flex min-h-14 w-full items-center justify-between gap-2 text-sm font-bold"
      type="button" aria-expanded={open} aria-controls="friend-list" onClick={() => setOpen(!open)}>
      <span>Friends{data ? " · " + data.friends.length : ""}</span>
      <span aria-hidden="true" className="text-[var(--tokyo)]">友 {open ? "▴" : "▾"}</span>
    </button>
    <div hidden={!open} id="friend-list" className="space-y-3 pb-4">
      <p className={note}>Friends can invite each other to trips. Joining a trip is always a separate choice.</p>
      {data?.friends.map(friend => <div key={friend.id} className={row}>
        <span className="min-w-0 break-words font-semibold">{friend.name}</span>
        <button type="button" className={button} disabled={busy} aria-label={"Remove friend " + friend.name}
          onClick={() => {
            if (window.confirm("Remove " + friend.name + " as a friend? Pending invites between you will be cancelled. Shared trips stay shared.")) {
              void send({action:"remove", id:friend.id}, () => setNotice("Friend removed."));
            }
          }}>Remove</button>
      </div>)}
      <div className="space-y-2 border-t border-[var(--border)] pt-3">
        <p className={note}>Share a private code with one person who has an approved account. The first person to accept becomes your friend. Codes expire after 48 hours.</p>
        {visibleCode && <div className="flex flex-wrap items-center gap-2">
          <code className="select-all break-all text-sm">{visibleCode}</code>
          <button type="button" className={button} onClick={async () => {
            try { await navigator.clipboard.writeText(visibleCode); setNotice("Code copied."); }
            catch { setNotice("Touch and hold the code to copy it."); }
          }}>Copy code</button>
        </div>}
        <div className="flex flex-wrap gap-2">
          {data && !visibleCode && <button type="button" className={button} disabled={busy}
            onClick={() => void send({action:"createCode"}, result => { setCreated(result); setNotice(""); })}>
            {data.codeId ? "Replace code" : "Create friend code"}
          </button>}
          {data?.codeId && <button type="button" className={button} disabled={busy}
            onClick={() => void send({action:"cancelCode",id:data.codeId!}, () => { setCreated(undefined); setNotice("Code cancelled."); })}>Cancel code</button>}
        </div>
      </div>
      <form className="space-y-2" onSubmit={e => {
        e.preventDefault();
        if (!code.trim() || preview) return;
        setNotice("");
        void send({action:"previewCode",code:code.trim()}, result => setPreview(result.name ?? ""));
      }}>
        <label className="text-sm font-semibold" htmlFor="friend-code">Have a friend code?</label>
        <div className={row}>
          <input className="min-h-11 w-full min-w-0 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-2 text-base"
            id="friend-code" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            value={code} maxLength={48} disabled={busy} placeholder="Paste code"
            onChange={e => { setCode(e.target.value); setPreview(""); setNotice(""); }} />
          <button type="submit" className={button} disabled={busy || !code.trim() || !!preview}>Check</button>
        </div>
        {preview && <>
          <p className="break-words text-sm">Become friends with <strong>{preview}</strong>?</p>
          <div className="flex gap-2">
            <button type="button" disabled={busy} className={primary}
              onClick={() => void send({action:"acceptCode",code:code.trim()}, () => {
                setNotice("Friend code accepted."); setCode(""); setPreview("");
              })}>Accept</button>
            <button type="button" className={button} disabled={busy} onClick={() => { setCode(""); setPreview(""); }}>Cancel</button>
          </div>
        </>}
      </form>
      {problem}
      <p role="status" className={note}>{notice}</p>
    </div>
  </section>;
}

export function InviteFriends({ trip }: { trip: string }) {
  const { data, busy, problem, send } = useFriends<FriendList>("/api/friends?trip=" + encodeURIComponent(trip));
  return <div className="space-y-1">
    <h3 className="font-semibold">Invite friends</h3>
    <p className={note}>Invitations appear in All Trips for 14 days. Your friend chooses whether to join.</p>
    {data?.friends.map(friend => <div key={friend.id} className={row}>
      <span className="min-w-0 break-words text-sm">{friend.name}
        {friend.inviteId && <span className="block text-xs text-[var(--ink-muted)]">Pending</span>}</span>
      <button type="button" disabled={busy} className={button}
        aria-label={(friend.inviteId ? "Cancel invitation to " : "Invite ") + friend.name}
        onClick={() => void send(friend.inviteId ? {action:"cancel",id:friend.inviteId} : {action:"invite",trip,id:friend.id})}>
        {friend.inviteId ? "Cancel" : "Invite"}
      </button>
    </div>)}
    {data && !data.friends.length && <a href="/profile?section=friends" className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--tokyo)]">Add a friend in Profile →</a>}
    {problem}
  </div>;
}

export function TripInvitations() {
  const { data, send, busy, problem } = useFriends<{invitations:TripInvitation[]}>("/api/friends?inbox=1");
  return <>
    {problem}
    {data?.invitations.map(invite => <section key={invite.id} aria-label="Trip invitation" className={card + " mb-3"}>
      <p className="break-words"><strong>{invite.sender}</strong> invited you to <strong>{invite.tripName}</strong>.</p>
      <p className={note + " mt-1"}>Joining shares your name and profile picture with trip members.</p>
      <div className="mt-3 flex gap-2">
        <button type="button" className={primary} disabled={busy} onClick={() => void send({action:"accept",id:invite.id}, result => {
          if (result.tripId) window.location.assign("/trips/" + encodeURIComponent(result.tripId));
        })}>Accept</button>
        <button type="button" className={button} disabled={busy} onClick={() => void send({action:"decline",id:invite.id})}>Decline</button>
      </div>
    </section>)}
  </>;
}
