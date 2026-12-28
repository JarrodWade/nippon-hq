// One opt-in record per turn. Keep identifiers, prompt data, tool names,
// arguments, model output and exception strings out of the timing payload.
type Stage = "accept" | "context" | "image" | "checks" | "model" | "tools" | "commit";

export class ChatTiming {
  private readonly start = performance.now();
  private readonly durations: Partial<Record<Stage, number>> = {};
  private calls = 0;
  private selectionOutcome?: "saved" | "no_change" | "failed";

  selection(outcome: NonNullable<ChatTiming["selectionOutcome"]>) {
    this.selectionOutcome = outcome;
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

  report(committed: boolean) {
    if (process.env.CHAT_TIMINGS === "1") {
      console.info("chat.timing", {
        committed, ...(this.selectionOutcome && { selection: this.selectionOutcome }), calls: this.calls, ms: this.durations, totalMs: Math.round(performance.now() - this.start),
      });
    }
  }
}
