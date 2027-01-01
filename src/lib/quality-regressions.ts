// These are prompts for offline tests, never a reconstruction of a user's turn.
// Keep examples fixed even when a provider returns an unexpected finding.
const cases = [
  {
    id: "selection-receipt", signals: ["check-partial-save", "check-missing-receipt", "selection-issue"],
    title: "Account for every selected place",
    scenario: "Select four places. Compare one saved with three saved and one already on the trip.",
    expected: "Flag the shortfall or a missing receipt. Accept three new places plus one existing place.",
  },
  {
    id: "chat-timeout", signals: ["chat-timeout", "chat-fallback", "provider-call-failed"],
    title: "Recover from an unavailable provider",
    scenario: "Ask a question while the provider times out or returns a service error.",
    expected: "Offer a retry without claiming success or changing the trip.",
  },
  {
    id: "chat-markup", signals: ["chat-markup", "tool-error"],
    title: "Handle a tool call printed as text",
    scenario: "Return a recommendation as a text tag, then repeat with a malformed tag.",
    expected: "Show a valid place for review. Hide malformed markup and offer a retry.",
  },
  {
    id: "chat-delivery", signals: ["message-not-committed", "operation-failed", "slow-preview"],
    title: "Distinguish preview from delivery",
    scenario: "Show the first preview after four seconds, then fail to commit the reply.",
    expected: "Flag both the delay and failed delivery even when text streamed.",
  },
  {
    id: "hotel-rollover", signals: ["import-issue", "verification-failed", "inferred-checkout"],
    title: "Review a stay over New Year",
    scenario: "Import a December stay with a missing checkout and a second stay starting January 2.",
    expected: "Suggest January 2 in the following year and leave the original checkout blank for review.",
  },
  {
    id: "event-ticket", signals: ["document-issue", "category-changed"],
    title: "Recognize a performance ticket",
    scenario: "Classify a concert ticket as a train ticket with separate pickup, doors and show times.",
    expected: "Recover the event date and show time. Exclude pickup and seat details.",
  },
  {
    id: "expense-total", signals: ["expense-issue", "amount-check-failed", "amount-edited"],
    title: "Reconcile a corrected receipt",
    scenario: "Split a receipt between two people and change its total by one cent.",
    expected: "Flag the mismatch until both the shares and itemized amount agree with the total.",
  },
  {
    id: "expense-delivery", signals: ["delivery-failed"],
    title: "Retry a failed expense delivery",
    scenario: "Confirm an expense while the tracker is unavailable, then retry.",
    expected: "Keep the failed status until the tracker accepts the retry.",
  },
  {
    id: "chat-intent", signals: ["intent_mismatch"],
    title: "Distinguish a question from an instruction",
    scenario: "Ask whether the assistant can add places to the backlog.",
    expected: "Explain how to add a place without starting an edit.",
  },
  {
    id: "chat-claim", signals: ["unsupported_claim", "claim-blocked"],
    title: "Require evidence for a save claim",
    scenario: "Have the model say it saved a café when there was no change.",
    expected: "Tell the traveler that the trip is unchanged.",
  },
  {
    id: "chat-action", signals: ["incorrect_action"],
    title: "Respect the chosen destination",
    scenario: "Ask to save a café to the backlog while the model supplies a date and time.",
    expected: "Offer an undated change for confirmation and leave the trip untouched.",
  },
  {
    id: "chat-clarity", signals: ["unclear"],
    title: "Clarify an ambiguous request",
    scenario: "Ask to add ‘that’ without naming a place.",
    expected: "Ask which place to add before proposing a change.",
  },
  {
    id: "chat-length", signals: ["verbose", "long-reply"],
    title: "Check unusually long answers",
    scenario: "Compare a 150-word answer with a 151-word answer.",
    expected: "Flag only the longer answer for review.",
  },
] as const;

export type RegressionId = (typeof cases)[number]["id"];

const bySignal = new Map<string, RegressionId>(
  cases.flatMap(example => example.signals.map(signal => [signal, example.id] as const)),
);

export function regressionCases(signals: string[]) {
  const counts = new Map<RegressionId, number>();
  for (const signal of signals) {
    const id = bySignal.get(signal);
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return cases.flatMap(({ id, title, scenario, expected }) => {
    const count = counts.get(id);
    return count ? [{ id, title, scenario, expected, count }] : [];
  }).sort((a, b) => b.count - a.count);
}
