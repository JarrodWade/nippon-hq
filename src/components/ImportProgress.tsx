import { useEffect, useRef, useState } from "react";
import type { TripFolderDocument } from "@/lib/contract";
import { SittingNekoIcon } from "./icons/JapanUIElements";

export function processingDocument(doc: TripFolderDocument) {
  const status = doc.extractionStatus ?? "idle";
  return status === "idle" || status === "queued" || status === "reading";
}

export function interruptedRead(doc: TripFolderDocument, now: number) {
  return doc.extractionStatus === "reading" && (!doc.extractionStartedAt ||
    now - Date.parse(doc.extractionStartedAt) >= 5 * 60_000);
}

function RunningNeko() {
  return (
    <svg className="import-neko" width="44" height="32" viewBox="0 0 56 40" fill="none"
      stroke="#312D32" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <g className="neko-stride">
        <path d="M19 26l-7 6q-3 4 2 5h3l5-8m9-3 3 8q1 4 6 2l3-2-7-9" fill="#D9D6D2" />
      </g>
      <g className="neko-hop">
        <g className="neko-tail">
          <path d="M18 24Q5 25 5 12" strokeWidth="7" />
          <path d="M18 24Q5 25 5 12" stroke="#fff" strokeWidth="3.6" />
          <path d="M6 17Q5 15 5 12" stroke="#F4A23D" strokeWidth="3.6" />
        </g>
        <rect x="12" y="16" width="28" height="15" rx="7.5" fill="white" />
        <path d="M15 18q5-3 10-1c-1 8-9 8-10 1" fill="#F4A23D" stroke="none" />
        <g className="neko-stride neko-near">
          <path d="M14 24q-1 5-6 7c-4 2-1 7 3 5l9-6m9-2 6 8q4 4 8 0c1-2 0-4-4-4l-4-6" fill="white" />
        </g>
        <path d="M32 21l5 7" stroke="#F05A46" strokeWidth="4" />
        <circle cx="39" cy="29" r="2.5" fill="#F5B82E" strokeWidth="1.2" />
        <path d="M30 14l1-10q0-2 2-1l7 5h4l6-4q2-1 2 1v10c4 8-4 12-11 12-10 0-15-6-11-13Z" fill="white" />
        <path d="M31 14l1-10 7 5q-2 5-8 5" fill="#F4A23D" stroke="none" />
        <path d="M45 9l6-4v8q-4 0-6-4" fill="#312D32" />
        <path d="M38 16v1m11-1v1" strokeWidth="2.6" />
        <path d="M42 20q1 2 2 0 1 2 2 0m-13 0h3m-2 3 2-1" strokeWidth="1.4" />
        <path d="M38 20h1" stroke="#F28A7B" strokeWidth="2.5" />
      </g>
    </svg>
  );
}

// Direct previews return one response. Only folder reads have per-file progress.
export function ImportProgress({ done, total, stopped = false, failed = 0 }: {
  done?: number;
  total?: number;
  stopped?: boolean;
  failed?: number;
}) {
  const measured = done !== undefined && total !== undefined && total > 0;
  const finished = measured && done === total;
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The preview replaces a shorter button at the bottom of the upload sheet.
    if (!measured) panel.current?.scrollIntoView({ block: "nearest" });
  }, [measured]);
  const label = stopped ? "Reading interrupted" : finished && failed ? `${failed} failed to read` :
    finished ? "Processing complete" :
    measured ? "Processing documents" : "Reading your plans…";
  const count = measured ? `${done} of ${total}` : "";
  const position = measured ? `${done / total * 100}%` : undefined;
  return (
    <div ref={panel} className={`import-progress${measured ? "" : " import-pending"}${stopped || (finished && failed > 0) ? " import-warning" : ""}`}>
      <div role="status" aria-atomic="true" className="flex items-baseline justify-between gap-2 text-sm font-bold">
        <span>{label}</span>
        {measured && <span className="shrink-0 tabular-nums">{count}<span className="sr-only"> processed</span></span>}
      </div>
      <div role="progressbar" aria-label="Document processing" aria-valuenow={done} aria-valuemax={total}
        aria-valuetext={measured ? count + " processed" : undefined} className="relative mt-1 pt-8">
        <div className="import-runner" style={{ left: position && `clamp(22px, ${position}, 100% - 22px)` }}>
          {finished || stopped ? <SittingNekoIcon size={35} /> : <RunningNeko />}
        </div>
        <div className="import-track">
          <div className="import-fill" style={{ width: position }} />
        </div>
      </div>
    </div>
  );
}

// Show the finish only for a batch the traveler actually watched. Keep the
// controls below it in place when the last document finishes.
export function ReviewProgress({ documents, pending, now }: {
  documents: TripFolderDocument[];
  pending: TripFolderDocument[];
  now: number;
}) {
  const remaining = pending.length;
  const [watched, setWatched] = useState(remaining > 0);
  useEffect(() => {
    if (remaining > 0) setWatched(true);
  }, [remaining]);
  if (!remaining && !watched) return null;
  return <ImportProgress done={documents.length - remaining} total={documents.length}
    stopped={remaining > 0 && pending.every(doc => interruptedRead(doc, now))}
    failed={documents.filter(doc => doc.extractionStatus === "failed").length} />;
}
