import { isAiPilotActive, recordAiOutcome } from "./ai-health";
import type { AiEvidence, AiStatus } from "./ai-health-types";
import type { LiveEvent } from "./chat-stream";
import type { ChatAction } from "./contract";

type Stage = "accept" | "context" | "image" | "checks" | "model" | "tools" | "commit";
type Reply = { text: string; actions: ChatAction[]; isDemo: boolean };
export type SelectionCounts = { selected: number; saved: number; existing: number };

// Request-scoped, server only. No prompt, reply, arbitrary tool names, URLs,
// member data or errors enter the evidence object.
export class ChatTiming {
  private readonly durations: Partial<Record<Stage, number>> = {};
  private calls = 0;
  private selectionOutcome?: "proposed" | "saved" | "no_change" | "failed";
  private selectionCounts?: SelectionCounts;
  private requested?: number;
  private readonly pilot = isAiPilotActive();
  private readonly evidence: AiEvidence = {};
  private status: AiStatus = "ok";
  private plan?: { plannedDays: number; scheduledItems: number; stays: number };

  planCounts(plannedDays: number, scheduledItems: number, stays: number) {
    this.plan = { plannedDays, scheduledItems, stays };
  }

  excludeFromReview() {
    this.plan = undefined;
  }

  reviewContext() {
    if (!this.plan) return;
    return { ...this.plan, duplicate: !!this.selectionCounts?.existing, hasSources: this.evidence.hasSources === true,
      toolErrors: this.errors, clarification: this.evidence.clarification === true,
      saved: this.selectionCounts?.saved ?? 0 };
  }

  private tools = 0;
  private errors = 0;
  private emitted = false;

  constructor(private readonly start = performance.now()) {}

  // Know the size of the authorized batch even if the transaction rolls back.
  // Never infer a count from a model draft or a stale list.
  selectionIntent(requested: number) {
    this.requested = requested;
  }

  selection(outcome: NonNullable<ChatTiming["selectionOutcome"]>, counts?: SelectionCounts) {
    this.selectionOutcome = outcome;
    this.selectionCounts = counts;
  }

  check(evidence: AiEvidence, status?: AiStatus) {
    Object.assign(this.evidence, evidence);
    if (status) this.status = status;
  }

  tool(count = 1, errors = 0) {
    this.tools += count;
    this.errors += errors;
  }

  // Server emission, not provider TTFT or browser paint. A status is not content.
  published(event: LiveEvent) {
    if (!this.pilot) return;
    if (event.type === "reset" && this.emitted) this.evidence.reset = true;
    if ((event.type !== "delta" && event.type !== "schedule") || !/[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(event.text)) return;
    this.emitted = true;
    const elapsed = Math.round(performance.now() - this.start);
    this.evidence.firstTextMs ??= elapsed;
    if (event.type === "delta") this.evidence.firstDeltaMs ??= elapsed;
  }

  record(stage: Stage, since: number) {
    this.durations[stage] = (this.durations[stage] ?? 0) + Math.round(performance.now() - since);
    if (stage === "model") this.calls++;
  }

  async measure<T>(stage: Stage, work: () => Promise<T>): Promise<T> {
    const since = performance.now();
    try {
      return await work();
    } finally {
      this.record(stage, since);
    }
  }

  report(committed: boolean, requestId: string, reply?: Reply) {
    const elapsedMs = Math.round(performance.now() - this.start);
    if (process.env.CHAT_TIMINGS === "1" && (this.pilot || process.env.VITEST === "true")) {
      console.info("chat.timing", {
        committed, ...(this.selectionOutcome && { selection: this.selectionOutcome }), calls: this.calls, ms: this.durations, totalMs: elapsedMs,
      });
    }
    if (reply?.isDemo || reply?.actions.some(action => action.kind === "field-guide")) return;

    // A write's receipt commits independently before the final assistant message.
    const hasReceipt = reply?.actions.some(a => a.kind === "undo-change") ?? false;
    const proposal = this.selectionOutcome === "proposed" || !!reply?.actions.some(a => a.kind === "confirm-change");
    if (this.selectionOutcome || this.requested !== undefined) {
      const saved = this.selectionOutcome === "saved" && hasReceipt;
      const duplicate = !saved && !!this.selectionCounts?.existing;
      const failed = !this.selectionOutcome || this.selectionOutcome === "failed";
      const clarification = !proposal && !saved && !duplicate && !failed;
      this.check({ saveIntent: true, readOnly: false, clarification }, failed ? "failed" : clarification ? "blocked" : undefined);
      recordAiOutcome("selection", failed ? "failed" : proposal || saved ? "ok" : duplicate ? "skipped" : "blocked", {
        ...(this.requested !== undefined && { requested: this.requested }),
        ...this.selectionCounts, saveIntent: true, hasReceipt: saved, duplicate, clarification,
      }, requestId);
    }
    const answer = committed ? reply?.text ?? "" : "";
    const recommendations = answer.match(/^(?:\s*(?:[-*]|\d+[.)])\s+)?\*\*[^*\n]+\*\*\s*·\s*(?:sites|coffee|food|travel|events)\s*·/gim)?.length ?? 0;
    recordAiOutcome("chat", !committed ? "failed" : this.status === "ok" && this.errors ? "partial" : this.status, {
      ...this.evidence, elapsedMs, committed, rounds: this.calls, streamed: this.emitted,
      acceptMs: this.durations.accept, contextMs: this.durations.context, imageMs: this.durations.image,
      checksMs: this.durations.checks, modelMs: this.durations.model, toolsMs: this.durations.tools,
      commitMs: this.durations.commit,
      toolCalls: this.tools, toolErrors: this.errors, hasReceipt, proposal,
      recommendations, words: answer.match(/\S+/g)?.length ?? 0, characters: answer.length,
    }, requestId);
  }
}
