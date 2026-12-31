"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { Bootstrap } from "@/lib/contract";
import { participates } from "@/lib/flight-people";
import { activityDate, suggestTicketActivity } from "@/lib/ticket-activity";
import { TICKET_URL_MAX, ticketFileHints, ticketUrl, type TicketSuggestion } from "@/lib/ticket-suggestions";
import type { WalletTicket } from "@/lib/wallet-ticket";
import { apiJson } from "./api";
import { formatDateWithWeekday } from "./city-theme";
import { DocumentViewer, folderDocToViewable, type ViewableDocument } from "./DocumentViewer";
import { FormActions, FormGroup, FormInput, FormRow, FormSelect, iosField } from "./FormBits";
import { MemberAvatar } from "./MemberAvatar";
import { isPdfFile, walletPhotoFile } from "./photo";
import { ModalSheet } from "./StationBadge";
import { PlusIcon } from "./TripIcons";

type Props = {
  trip: string; user: string; data: Bootstrap;
  existing?: WalletTicket; suggestion?: TicketSuggestion;
  siblings: TicketSuggestion[];
  onDocuments?: () => void; onClose: () => void; onChanged: (message: string) => void;
};

async function uploadFile(file: File) {
  if (isPdfFile(file)) {
    if (file.size > 4_000_000) throw Error("For a PDF over 4 MB, add it to Documents first.");
    return file;
  }
  // Avoid re-encoding QR codes whenever the phone supplies a supported image.
  if (file.size <= 4_000_000 && /^image\/(png|webp|jpeg)$/.test(file.type)) return file;
  return new File([await walletPhotoFile(file, 1)], "ticket.jpg", { type: "image/jpeg" });
}

export function TicketEditor({ trip, user, data, existing, suggestion, siblings, onDocuments, onClose, onChanged }: Props) {
  const doc = data.documents.find(d => d.id === suggestion?.documentId);
  const activities = useMemo(() => data.ideas.map(i => ({
    id: i.id, title: i.title, scheduledDate: activityDate(i, data.cities),
    eligible: !i.isSample && participates(i, data),
  })), [data]);
  const initialIdea = activities.find(i => i.id === (existing ? existing.ideaId : doc?.attachedKind === "idea" ? doc.attachedId : null));
  const [ideaId, setIdeaId] = useState(initialIdea?.id || "");
  // A replacement file can change the suggested fields. Preserve manual edits.
  const [editedName, setName] = useState<string>();
  const [editedDate, setDate] = useState<string>();
  const [link, setLink] = useState(!!(existing?.url || suggestion?.url));
  const [url, setUrl] = useState(existing?.url || suggestion?.url || "");
  const [files, setFiles] = useState<File[]>([]);
  const [views, setViews] = useState<ViewableDocument[]>([]);
  const [preview, setPreview] = useState<ViewableDocument>();
  const [viewers, setViewers] = useState(existing?.viewerIds || []);
  const [others, setOthers] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const members = data.members.filter(m => m.id !== user);
  const headers = { "x-nippon-trip": trip, "x-wallet-owner": user };
  const batch = files.length > 1 || others.length > 0;
  const fileHints = useMemo(() => files.map(f => ticketFileHints(f.name)), [files]);
  const single = fileHints.length === 1 ? fileHints[0] : undefined;
  const name = editedName ?? existing?.name ?? suggestion?.name ?? single?.name ?? "";
  const date = editedDate ?? (existing ? existing.date || "" : suggestion?.date || initialIdea?.scheduledDate || single?.date || "");
  const sources = suggestion ? [suggestion, ...siblings.filter(s => others.includes(s.documentId))] : [];
  const hints = batch ? (sources.length ? sources : fileHints).map(h => ({
    name: editedName ?? h.name, date: editedDate ?? h.date,
  })) : [{ name, date }];
  const match = ideaId ? null : suggestTicketActivity(hints, activities.filter(a => a.eligible));
  function chooseActivity(id: string) {
    const idea = activities.find(i => i.id === id);
    setIdeaId(id);
    if (!name && idea) setName(idea.title.slice(0, 120));
    if (!date && idea?.scheduledDate) setDate(idea.scheduledDate);
  }
  useEffect(() => {
    const next = files.map((f, i) => ({
      id: String(i), url: URL.createObjectURL(f), name: f.name,
      mime: isPdfFile(f) ? "application/pdf" : f.type || "image/jpeg",
    }));
    setViews(next);
    return () => next.forEach(v => URL.revokeObjectURL(v.url));
  }, [files]);

  function chooseFiles(input: File[]) {
    if (!input.length) return;
    if (input.length > 8) return setError("Choose up to eight tickets at a time.");
    setError("");
    setFiles(input);
    if (input.length > 1) setViewers([]);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const source = link ? ticketUrl(url.trim()) : null;
    if (link && !source) return setError("Use the full https:// ticket link from the issuer.");
    if (!link && !existing && !suggestion && !files.length) return setError("Choose a photo or PDF first.");
    const details = {
      name: name.trim(), date: date || null, ideaId: ideaId || null, viewerIds: batch ? [] : viewers, url: source,
    };
    setBusy(true);
    setError("");
    let saved = 0;
    try {
      if (existing) {
        await apiJson("/api/tickets", { method: "PATCH", headers, body: JSON.stringify({
          ...details, id: existing.id, revision: existing.revision,
        }) });
        return onChanged("Ticket updated.");
      }
      const count = Math.max(files.length, sources.length, 1);
      for (let i = 0; i < count; i++) {
        const form = new FormData();
        const file = files[i];
        const hint = sources[i] || fileHints[i];
        const title = details.name || hint?.name || (source && new URL(source).hostname) || "Ticket";
        form.set("details", JSON.stringify({
          ...details, documentId: sources[i]?.documentId ?? null,
          date: details.date || (batch ? hint?.date : null) || null,
          name: batch ? title.slice(0, 112) + " · " + (i + 1) : title,
        }));
        if (file) form.set("file", await uploadFile(file));
        await apiJson("/api/tickets", { method: "POST", headers, body: form });
        saved++;
      }
      onChanged(batch ? saved + " tickets saved privately. Use ••• to share each one." : "Ticket saved.");
    } catch (err) {
      const reason = err instanceof Error ? err.message : "Please try again.";
      if (saved) onChanged("Saved the first " + saved + ". Add the remaining tickets separately. " + reason);
      else setError(reason);
    } finally { setBusy(false); }
  }

  async function remove() {
    if (!existing || busy || !confirm("Delete this ticket from Wallet for everyone with access? Downloaded copies may remain.")) return;
    setBusy(true);
    try {
      await apiJson("/api/tickets", { method: "DELETE", headers, body: JSON.stringify({ id: existing.id, revision: existing.revision }) });
      onChanged("Ticket removed from Wallet.");
    } catch (err) { setError(err instanceof Error ? err.message : "Couldn’t delete ticket."); }
    finally { setBusy(false); }
  }

  return <ModalSheet open title={existing ? "Edit ticket" : "New ticket"} dismissible={!busy} onClose={onClose} focusPanel>
    <form onSubmit={submit}>
      <fieldset className="min-w-0 space-y-4" disabled={busy}>
        {!existing && !suggestion && <>
          {!link && <label className="relative flex min-h-16 cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--surface)] text-sm font-bold">
            <PlusIcon className="size-4" /> {files.length ? "Change files" : "Choose photos or PDFs"}
            <input type="file" multiple accept="image/*,application/pdf,.pdf" className="absolute inset-0 w-full opacity-0"
              onChange={e => { chooseFiles(Array.from(e.target.files || [])); e.target.value = ""; }} />
          </label>}
          <div className="flex flex-wrap justify-between gap-2 text-sm">
            <button type="button" className="journey-action" onClick={() => {
              setLink(!link); setFiles([]); setError("");
            }}>{link ? "Use photos or PDFs" : "Use a ticket link"}</button>
            {onDocuments && <button type="button" className="journey-action" onClick={onDocuments}>From Documents ›</button>}
          </div>
        </>}
        {views.length > 0 && <div className="flex flex-wrap gap-2">{views.map((v, i) =>
          <button key={v.id} type="button" onClick={() => setPreview(v)} aria-label={"Preview ticket " + (i + 1)}
            className="grid size-16 place-items-center overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-bold">
            {v.mime === "application/pdf" ? "PDF " + (i + 1) : <img src={v.url!} className="size-full object-contain" alt="" />}
          </button>)}</div>}
        {doc && !link && <div>
          <button type="button" className="journey-action max-w-full" onClick={() => setPreview(folderDocToViewable(doc))}>
            <span className="truncate">Preview {doc.name}</span>
          </button>
          {suggestion?.live && <p className="text-sm text-[var(--danger)]">This email mentions a changing code or app-only entry. Check the issuer’s instructions before using a copy.</p>}
          {!!siblings.length && <details className="text-sm">
            <summary className="cursor-pointer py-3 font-semibold">More tickets from this email ({siblings.length})</summary>
            {siblings.map(s => {
              const file = data.documents.find(d => d.id === s.documentId)!;
              return <div key={s.documentId} className="flex items-center gap-2">
                <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2">
                  <input type="checkbox" className="size-5 shrink-0 accent-[var(--tokyo)]" checked={others.includes(s.documentId)}
                    onChange={e => {
                      setViewers([]);
                      setOthers(e.target.checked ? [...others, s.documentId] : others.filter(id => id !== s.documentId));
                    }} /><span className="truncate">{file.name}</span>
                </label>
                <button type="button" className="journey-action" onClick={() => setPreview(folderDocToViewable(file))}>Preview</button>
              </div>;
            })}
          </details>}
        </div>}
        {link && <p className="text-sm text-[var(--ink-muted)]">For changing QR codes, use the issuer’s link. Check the website before opening. Links need internet.</p>}
        <FormGroup>
          {link && <FormRow label="Ticket link"><FormInput {...iosField.url} required value={url} maxLength={TICKET_URL_MAX} placeholder="https://…"
            onChange={e => setUrl(e.target.value)} /></FormRow>}
          <FormRow label="Name"><FormInput value={name} maxLength={120} onChange={e => setName(e.target.value)} placeholder="e.g. teamLab Borderless" /></FormRow>
          <FormRow label="Date"><FormInput type="date" value={date} onChange={e => setDate(e.target.value)} /></FormRow>
          {!!activities.length && <FormRow label="Activity"><FormSelect value={ideaId} onChange={e => chooseActivity(e.target.value)}>
            <option value="">None</option>
            {activities.map(i => <option key={i.id} value={i.id}>{i.title}{i.scheduledDate && " · " + i.scheduledDate}</option>)}
          </FormSelect></FormRow>}
          {match && <button type="button" onClick={() => chooseActivity(match.id)}
            className="flex min-h-14 w-full items-center gap-3 bg-[var(--tokyo)]/5 px-3.5 py-2 text-left text-sm">
            <span className="min-w-0 flex-1">
              <span className="block text-xs text-[var(--ink-muted)]">Suggested activity · {formatDateWithWeekday(match.scheduledDate) || "Backlog"}</span>
              <strong className="block break-words">{match.title}</strong>
            </span>
            <span className="journey-action">Link</span>
          </button>}
        </FormGroup>
        {batch ? <p className="text-sm text-[var(--ink-muted)]">Each file becomes a private ticket. Share them individually after saving.</p> :
          !!members.length && <details open={!!existing?.viewerIds.length}>
            <summary className="cursor-pointer py-3 text-sm font-bold">Share with · {viewers.length ? viewers.length + " selected" : "Only me"}</summary>
            <p className="mb-2 text-xs text-[var(--ink-muted)]">Selected travelers can see the entire {link ? "link" : "file, including every page"}. Removing access can’t recall downloads or immediately erase offline copies.</p>
            <FormGroup>{members.map(m => <label key={m.id} className="flex min-h-12 items-center gap-2 px-3">
              <MemberAvatar {...m} size={26} /><span className="min-w-0 flex-1 truncate">{m.name}</span>
              <input type="checkbox" aria-label={m.name} className="size-5 accent-[var(--tokyo)]" checked={viewers.includes(m.id)}
                onChange={e => setViewers(e.target.checked ? [...viewers, m.id] : viewers.filter(id => id !== m.id))} />
            </label>)}</FormGroup>
          </details>}
        {error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}
        <FormActions saving={busy} onDelete={existing ? remove : undefined}
          saveLabel={batch ? "Save " + (files.length || others.length + 1) + " tickets" : "Save ticket"} />
      </fieldset>
    </form>
    {preview && <DocumentViewer documents={[preview]} onClose={() => setPreview(undefined)} />}
  </ModalSheet>;
}
