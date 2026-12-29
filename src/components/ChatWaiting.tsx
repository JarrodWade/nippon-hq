import { useEffect, useState } from "react";
import { chatStages } from "@/lib/chat-stages";
import type { Preview } from "./chat-stream-reader";
import { pendingStatusCopy, type ChatProgress } from "./chat-wait";
import { DarumaLoader } from "./icons/JapanUIElements";

function caption(stage: Preview["label"], progress: ChatProgress | null) {
  if (!stage || progress?.label === "Trip updated") return pendingStatusCopy(progress);
  if (stage === "Checking for a reply") return { label: stage, sublabel: "返信を確認中…" };
  // The document lookup searches metadata, never the original file.
  const label = stage === "Researching" ? "Searching the web" :
    stage === "Reading documents" ? "Finding documents" : stage;
  return { label, sublabel: chatStages[stage] };
}

// Only captions settle. Text and the final message replace this component
// immediately, cancelling both timers and leaving no queued announcements.
export function ChatWaiting({ stage, progress }: {
  stage: Preview["label"];
  progress: ChatProgress | null;
}) {
  const { label, sublabel } = caption(stage, progress);
  const [visible, setVisible] = useState(() => pendingStatusCopy(progress));
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const settle = setTimeout(() => {
      setVisible({ label, sublabel });
      setSlow(false);
    }, 220);
    const quiet = setTimeout(() => setSlow(true), 8000);
    return () => {
      clearTimeout(settle);
      clearTimeout(quiet);
    };
  }, [label, sublabel]);

  return (
    <DarumaLoader
      changingCaption
      label={slow ? "Still waiting for a reply" : visible.label}
      sublabel={slow ? "返信を待っています…" : visible.sublabel}
      size={22}
    />
  );
}
