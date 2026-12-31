"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { price, type Purchase } from "@/lib/wallet";
import { enterModal } from "./modal-stack";
import { ReceiptIcon } from "./TripIcons";
import type { walletClient } from "./wallet-offline";

type Client = ReturnType<typeof walletClient>;

function usePhoto(client: Client, id: string, index: number | "preview", enabled = true) {
  const [url, setUrl] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let current: string | undefined;
    client.photo(id, index, controller.signal).then(blob => {
      if (controller.signal.aborted) return;
      current = URL.createObjectURL(blob);
      setUrl(current);
    }).catch(() => { if (!controller.signal.aborted) setUrl("failed"); });
    return () => {
      controller.abort();
      if (current) URL.revokeObjectURL(current);
    };
  }, [client, id, index, enabled, attempt]);
  return {
    url, fail: () => setUrl("failed"),
    retry: () => { setUrl(undefined); setAttempt(a => a + 1); },
  };
}

export function ReceiptThumbnail({ client, id }: { client: Client; id: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  const { url, fail } = usePhoto(client, id, "preview", visible);
  useEffect(() => {
    if (!window.IntersectionObserver) { setVisible(true); return; }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        observer.disconnect();
        setVisible(true);
      }
    }, { rootMargin: "160px" });
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  return <span ref={ref} className="grid h-14 w-12 shrink-0 place-items-center overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--tokyo)]/5">
    {url && url !== "failed" ? <img src={url} onError={fail} alt="" className="size-full object-cover" /> :
      <ReceiptIcon className="size-5 text-[var(--tokyo)]" />}
  </span>;
}

type Frame = { receipt: Purchase; index: number };

function Photo({ client, frame, active, move }: {
  client: Client; frame: Frame; active: boolean; move: (step: number) => void;
}) {
  const { receipt, index } = frame;
  const { url, fail, retry } = usePhoto(client, receipt.id, index);
  const [zoom, setZoom] = useState(false);
  const start = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => { if (!active) setZoom(false); }, [active]);
  if (!active) return null;
  return <div className="min-h-0 flex-1 overflow-auto overscroll-contain" style={{ touchAction: zoom ? "auto" : "pan-y pinch-zoom" }}
    onTouchStart={e => {
      const t = e.touches[0];
      start.current = !zoom && e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null;
    }}
    onTouchCancel={() => { start.current = null; }}
    onTouchEnd={e => {
      const origin = start.current;
      start.current = null;
      if (!origin || e.touches.length) return;
      const dx = e.changedTouches[0].clientX - origin.x;
      const dy = e.changedTouches[0].clientY - origin.y;
      if (Math.abs(dx) > 52 && Math.abs(dx) > 1.5 * Math.abs(dy)) move(-Math.sign(dx));
    }}>
    {!url || url === "failed" ? <div className="grid h-full place-items-center text-sm" role="status">
      {!url ? "Loading photo…" : <button className="min-h-11" onClick={retry}>Couldn’t open photo · Retry</button>}
    </div> :
      <button aria-label={zoom ? "Zoom out" : "Zoom in"} onClick={() => setZoom(!zoom)}
        className={zoom ? "block w-[220%] min-h-[200%] cursor-zoom-out" : "block size-full cursor-zoom-in"}>
        <img className={zoom ? "w-full" : "size-full object-contain"} draggable={false}
          alt={(receipt.shop || "Receipt") + " photo " + (index + 1)} src={url} onError={fail} />
      </button>}
  </div>;
}

type GalleryProps = {
  client: Client; rows: Purchase[]; initial: Purchase; syncing: boolean;
  onClose: () => void; onEdit: (r: Purchase) => void;
};

export function WalletGallery({ client, rows, initial, syncing, onClose, onEdit }: GalleryProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const frames = rows.flatMap(receipt => Array.from({ length: receipt.photos }, (_, index) => ({ receipt, index })));
  const [position, setPosition] = useState(() => frames.findIndex(f => f.receipt.id === initial.id));
  const { receipt } = frames[position];
  const date = new Date(receipt.purchased + "T12:00:00").toLocaleDateString("en-US", { dateStyle: "medium" });
  const move = (step: number) => setPosition(p => Math.min(frames.length - 1, Math.max(0, p + step)));
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const modal = enterModal(dialog);
    dialog.showModal();
    return () => { dialog.close(); modal.leave(); };
  }, []);
  return <dialog ref={ref} aria-label="Receipt photos" onCancel={e => { e.preventDefault(); onClose(); }}
    onKeyDown={e => {
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        move(e.key === "ArrowRight" ? 1 : -1);
      }
    }}
    className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden bg-black p-0 text-white">
    <div className="safe-x flex h-full flex-col" style={{ paddingTop: "max(8px, var(--app-safe-top))", paddingBottom: "max(8px, var(--app-safe-bottom))" }}>
      <div className="flex items-center gap-2 py-2 text-sm">
        <button className="min-h-11 min-w-11 font-bold" onClick={onClose}>Done</button>
        <div className="min-w-0 flex-1 text-center" aria-live="polite">
          <h2 className="truncate font-bold">{receipt.shop || "Receipt"}</h2>
          <p className="text-xs text-white/75">{date}{receipt.amount !== null && " · " + price(receipt.amount, receipt.currency)}</p>
        </div>
        <button aria-label="Edit receipt" className="min-h-11 min-w-11 font-bold disabled:opacity-40" disabled={syncing} onClick={() => onEdit(receipt)}>Edit</button>
      </div>
      {/* Keep only adjacent downloads warm. Mount the visible image alone. */}
      {frames.map((frame, i) => Math.abs(position - i) <= 1 &&
        <Photo key={frame.receipt.id + "/" + frame.index} client={client} frame={frame} active={i === position} move={move} />)}
      <div className="flex items-center justify-between gap-2 py-2 text-sm">
        <button className="min-h-11 w-20 text-left font-semibold disabled:opacity-35" disabled={!position} onClick={() => move(-1)}>Previous</button>
        <span aria-live="polite" className="tabular-nums text-white/75">Photo {position + 1} of {frames.length}</span>
        <button className="min-h-11 w-20 text-right font-semibold disabled:opacity-35" disabled={position === frames.length - 1} onClick={() => move(1)}>Next</button>
      </div>
    </div>
  </dialog>;
}
