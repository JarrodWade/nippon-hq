"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Pending, PersonCard } from "@/lib/friend-directory";
import type { FriendList, FriendRequest, TripInvitation } from "@/lib/friends";
import { apiJson } from "./api";

const button = "min-h-11 shrink-0 rounded-xl px-3 text-sm font-semibold text-[var(--ink)] border border-[var(--border)] disabled:opacity-50";
const primary = "min-h-11 shrink-0 rounded-xl px-3 text-sm font-bold bg-[var(--tokyo)] text-black disabled:opacity-50";
const row = "flex items-center justify-between gap-2 py-1.5";
const note = "text-xs leading-relaxed text-[var(--ink-muted)]";
const card = "rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 text-sm";

type Result = { tripId?: string };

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
      if (current === revision.current) { setData(undefined); setLoadingError(true); }
    }
  }, [path]);
  useEffect(() => {
    const resume = () => { if (!document.hidden && !active.current) void refresh(); };
    resume();
    const restored = (event: PageTransitionEvent) => { if (event.persisted) resume(); };
    const disconnect = () => {
      revision.current++;
      setData(undefined);
      setLoadingError(true);
    };
    window.addEventListener("offline", disconnect);
    window.addEventListener("online", resume);
    window.addEventListener("pageshow", restored);
    document.addEventListener("visibilitychange", resume);
    return () => {
      revision.current++;
      window.removeEventListener("offline", disconnect);
      window.removeEventListener("online", resume);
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
  return { data, send, busy, problem, refresh, clearError: () => setError("") };
}

function Avatar({ person }: { person: PersonCard }) {
  const [failed, setFailed] = useState<string | null>(null);
  const src = person.avatar;
  return src && src !== failed
    ? <img key={src} src={src} width={40} height={40} alt="" onError={() => setFailed(src)}
        className="size-10 shrink-0 rounded-full object-cover" />
    : <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-[var(--tokyo)]/15 font-bold text-[var(--ink)]">
        {Array.from(person.name.trim())[0]?.toUpperCase()}
      </span>;
}

function Incoming({ request, busy, decide }: {
  request: Pending; busy: boolean; decide: (choice: "acceptFriend" | "declineFriend") => void;
}) {
  return <section aria-label="Friend request" className={card + " mb-3"}>
    <div className="flex items-center gap-3">
      <Avatar person={request} />
      <p className="min-w-0 [overflow-wrap:anywhere]"><strong>{request.name}</strong> would like to be friends.</p>
    </div>
    <p className={note + " mt-2"}>You’ll choose which trips to share separately.</p>
    <div className="mt-3 flex gap-2">
      <button type="button" className={primary} disabled={busy} onClick={() => decide("acceptFriend")}>Accept</button>
      <button type="button" className={button} disabled={busy} onClick={() => decide("declineFriend")}>Decline</button>
    </div>
  </section>;
}

export function ProfileFriends({ expanded }: { expanded: boolean }) {
  const { data, send, busy, problem, refresh, clearError } = useFriends<FriendList>("/api/friends");
  const [open, setOpen] = useState(expanded);
  const [name, setName] = useState("");
  const [matches, setMatches] = useState<PersonCard[]>();
  const [notice, setNotice] = useState("");
  const search = useRef<AbortController | null>(null);
  const [searching, setSearching] = useState(false);
  useEffect(() => { if (expanded) setOpen(true); }, [expanded]);
  const reset = useCallback(() => {
    search.current?.abort();
    setSearching(false);
    setMatches(undefined);
    setNotice("");
  }, []);
  useEffect(() => {
    document.addEventListener("visibilitychange", reset);
    window.addEventListener("offline", reset);
    return () => {
      search.current?.abort();
      document.removeEventListener("visibilitychange", reset);
      window.removeEventListener("offline", reset);
    };
  }, [reset]);

  async function find() {
    if (!name.trim() || busy || searching) return;
    reset();
    clearError();
    const controller = new AbortController();
    search.current = controller;
    setSearching(true);
    try {
      const result = await apiJson<{ matches: PersonCard[] }>("/api/friends", {
        method:"POST", body:JSON.stringify({action:"search", name:name.trim()}), signal:controller.signal,
      });
      if (!controller.signal.aborted) setMatches(result.matches);
    } catch (err) {
      if (!controller.signal.aborted) setNotice(err instanceof Error ? err.message : "Couldn’t search. Try again.");
    } finally {
      if (!controller.signal.aborted) setSearching(false);
    }
  }

  return <section id="friends" aria-label="Friends" tabIndex={-1}
    style={{ scrollMarginTop: "calc(6rem + var(--app-safe-top, 0px))" }}
    className="mb-6 rounded-[20px] border border-[var(--border)] bg-[var(--surface)] px-4">
    <button className="flex min-h-14 w-full items-center justify-between gap-2 text-sm font-bold"
      type="button" aria-expanded={open} aria-controls="friend-list" onClick={() => {
        reset();
        if (!open && !busy) void refresh();
        setOpen(!open);
      }}>
      <span>Friends{data ? " · " + data.friends.length : ""}</span>
      <span aria-hidden="true" className="text-[var(--tokyo)]">友 {open ? "▴" : "▾"}</span>
    </button>
    <div hidden={!open} id="friend-list" className="space-y-3 pb-4">
      <form onSubmit={e => {
        e.preventDefault();
        e.currentTarget.querySelector("input")?.blur();
        void find();
      }}>
        <label className="text-sm font-semibold" htmlFor="friend-name">Find a friend</label>
        <div className={row}>
          <input className="min-h-11 w-full min-w-0 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-2 text-base"
            id="friend-name" type="search" autoComplete="off" autoCorrect="off" spellCheck={false}
            value={name} maxLength={40} disabled={busy} placeholder="Display name"
            onChange={e => { reset(); setName(e.target.value); }} />
          <button type="submit" className={button} disabled={busy || !name.trim() || searching}>Search</button>
        </div>
        <p className={note}>Only approved travelers can find your name and picture. Adding a friend doesn’t share your trips.</p>
      </form>
      <div role="status" className={note + " empty:hidden"}>
        {searching ? "Searching…" : matches?.length === 0 ? "No new matches. Check the name or your requests below." : notice}
      </div>
      {problem}
      {matches?.map(match => <div className={row} key={match.id}>
        <Avatar person={match} />
        <strong className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">{match.name}</strong>
        <button type="button" className={primary} disabled={busy} aria-label={"Add friend " + match.name} onClick={() => {
          reset();
          void send({ action:"requestFriend", id:match.id }, () => {
            setName("");
            setNotice("They can respond in All Trips.");
          });
        }}>Add friend</button>
      </div>)}
      {data?.requests?.map(r => r.outgoing ?
        <div key={r.id} className={row}>
          <Avatar person={r} />
          <span className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">{r.name}<span className={"block " + note}>Request sent</span></span>
          <button type="button" className={button} disabled={busy} aria-label={"Cancel request to " + r.name}
            onClick={() => { reset(); void send({action:"cancelFriend", id:r.id}); }}>Cancel</button>
        </div> :
        <Incoming key={r.id} request={r} busy={busy} decide={action => { reset(); void send({action,id:r.id}); }} />)}
      {!!data?.friends.length && <div className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
        {data.friends.map(friend => <div key={friend.id} className={row}>
          <Avatar person={friend} />
          <span className="min-w-0 flex-1 text-sm font-semibold [overflow-wrap:anywhere]">{friend.name}</span>
          <button type="button" className={button} disabled={busy} aria-label={"Remove friend " + friend.name}
            onClick={() => {
              if (window.confirm("Remove " + friend.name + " as a friend? Pending invites between you will be cancelled. Shared trips stay shared.")) {
                reset();
                void send({action:"remove", id:friend.id}, () => setNotice("Friend removed."));
              }
            }}>Remove</button>
        </div>)}
      </div>}
    </div>
  </section>;
}

export function InviteFriends({ trip }: { trip: string }) {
  const { data, busy, problem, send } = useFriends<FriendList>("/api/friends?trip=" + encodeURIComponent(trip));
  return <div className="space-y-1">
    <h3 className="font-semibold">Invite friends</h3>
    <p className={note}>Invitations appear in All Trips for 14 days. Your friend chooses whether to join.</p>
    {data?.friends.map(friend => <button key={friend.id} type="button" disabled={busy}
      className={row + " w-full text-left disabled:opacity-50"}
      aria-label={(friend.inviteId ? "Cancel invitation to " : "Invite ") + friend.name}
      onClick={() => void send(friend.inviteId ? {action:"cancel",id:friend.inviteId} : {action:"invite",trip,id:friend.id})}>
      <Avatar person={friend} />
      <span className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">{friend.name}
        {friend.inviteId && <span className="block text-xs text-[var(--ink-muted)]">Pending</span>}</span>
      <span className={button + " inline-flex items-center"}>{friend.inviteId ? "Cancel" : "Invite"}</span>
    </button>)}
    {data && !data.friends.length && <a href="/profile?section=friends" className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--tokyo)]">Add a friend in Profile →</a>}
    {problem}
  </div>;
}

export function TripInvitations() {
  const { data, send, busy, problem } = useFriends<{invitations:TripInvitation[];requests:Pending[]}>("/api/friends?inbox=1");
  return <>
    {problem}
    {data?.requests?.map(r => <Incoming key={r.id} request={r} busy={busy}
      decide={action => void send({action,id:r.id})} />)}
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
