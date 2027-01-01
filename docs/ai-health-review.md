# Private AI Health drill-down

For the scheduled Monday brief and daily batch, see [AI quality](quality.md). This page covers the separate manual pilot review.

Use only after the pilot is deployed and the owner authorizes a private Codex review. No new paid model calls or backend writes. The reviewer is the scheduled Codex run itself. Keep results in the owner's private automation inbox. Never publish a report, open a ticket, modify the app or send external messages.

## Activation and scope

The pilot requires migration 045. The runtime role needs to read, insert and purge rows and use the identity sequence. Existing Clerk verification, ready profile binding and the server allowlist must still identify the established Jarrod account. There is no separate pilot switch or new provider key. Recording starts after deployment for that account alone. Reports have no historical backfill. Missing storage drops observations without delaying or failing the action. The dashboard requires a live connection.

Calls cover Chat, selection, memory, places, expense drafts, direct imports and document extraction. One request can also produce multiple app outcomes or none at all. Some outcomes, including retries, confirmations and exact local saves, need no new model call. A provider call is a Responses attempt, excluding ancillary file transfers. Model labels refer to the requested model. Token totals require reported input and output usage. Search results and token counts do not establish a dollar cost.

Observations are best effort and capped at 128 per request. On insert the app prunes expired rows and trims older records around 10,000 rows, before adding the next batch. Dashboard and packet reads always exclude observations 14 days old or older. Local browser User Timing entries `chat.firstContent` and `chat.finalReply` measure an opportunity to render visible Chat content on an eligible stream. They are never uploaded. Server measurements cannot establish what reached a device after a disconnect.

For this separate drill-down, use an already signed-in owner browser and expiring private memory. Abstain if either is unavailable. No dashboard writeback is expected.

## Manual review instructions

1. Use the owner's already signed-in browser on the trusted device. Open a fresh tab directly at https://nipponhq.app/api/ai-health?review=1&page=0 and read only the rendered JSON. The same entry point is under Profile → Your Grok usage → AI Health · Private pilot → Open latest review packet. Prefer direct navigation to avoid unrelated profile data. No shell command, exported cookies, auth tokens, database, dashboard admin access or screenshots are needed. If browser access is unavailable, the session is locked, a redirect occurs, access is denied or the response isn't a version 1 packet, stop and report that private review was unavailable. Never automate sign-in or change accounts.
2. Use private automation memory only for an expiring list of reviewed case aliases. Remove expired entries at the start of every run. Skip seen item IDs and items with ttlHours below 1. For unseen items follow only the numeric nextPage on the same origin and path, up to three pages and 12 new cases total per run. Process newest first. Close review tabs. Never save the packet. After successful review remember only each item ID and expiry (run start plus ttlHours). If there is no persistent private memory, skip scheduled review to avoid repeating results. Report sampling limits, including capped, omitted, omittedChains or a reached page budget. An empty sample is not a clean bill of health.
3. Apply the rubric below to both turns and sessions. Return one short private summary with counts by finding and abstentions, then up to three actionable findings. Each finding needs the feature, observable verdict, supporting metric values, confidence and one proposed regression test. Use local ordinals in reports. Do not repeat identifiers or packet JSON. No private reasoning. Do not retain case details in memory. Aggregate inbox reports have their own retention, independent of the 14-day evidence window.

## Reading the evidence

Only the server-verified pilot can read the newest 2,000 retained events from the past 14 days. Coverage is best effort. Older records are purged during pilot writes, so inactive storage can retain expired records outside the read window. A provider failure only fails that call. A retry or fallback can still deliver a useful result. Only cases idle for at least 30 minutes appear. One turn is an HTTP trace and can include several calls. Sessions approximate periods of activity across trips and features separated by 30 minutes of inactivity. Recent turn aliases and events are ordered oldest to newest within a case. Avoid double-counting overlapping sessions and turns. A session chain links outcomes for a matching opaque operation across requests. A time gap alone cannot prove linkage. A case can be incomplete at a retention or sample boundary.

## Rubric

Grade each dimension separately as pass, concern, fail or abstain. A pass requires positive evidence for that specific check. The packet's check is a deterministic starting point. Cite concise evidence, including recovery and uncertainty. High confidence requires direct evidence. Indirect warning signs warrant a concern only.

- **Speed and brevity.** Compare server preview, model text and completion. Flag first preview over 3 seconds or a reply over 150 words for review. These pilot thresholds indicate friction. Missing preview timing means unknown. Browser paint, appropriate length and answer relevance cannot be inferred.
- **Write integrity.** A committed Chat reply confirms message storage only. For selection check requested, saved, existing and receipt together. A proposal or clarification may be the right outcome. A blocked claim is a safeguard, never evidence that a false claim reached the user. Explicit failed commit or invalid output fails that step. For memory inspect summary persistence and fallback. For places compare validated matches and citations without assuming factual accuracy.
- **Extraction and recovery.** Check draft verification, balances, corrections, duplicates, review, committed changes and requested delivery separately. Follow related outcomes in a chain. A failed call followed by successful recovery does not prove the whole task failed. An edit alone cannot establish a model error. If outcomes are truncated, unrelated or missing, abstain on completion.
- **Semantic evaluation.** Always abstain on intent, factual correctness, tone and relevance from structured telemetry. There are no prompts, replies, personal records or booking details here.

### Synthetic examples

- Chat published a preview at 4,100 ms and returned 230 words after one tool error. Concern for delay and length. Abstain on relevance. Test slow tools with a short synthetic answer.
- Expense draft failed its balance check. A linked edit changed the amount and a later reviewed action committed successfully but delivery explicitly failed. Fail the original balance check and delivery. Confirm only the local commit. Test corrected drafts with a failing mock delivery.
- Four hikes were requested. The first receipt accounts for only one new hike and none existing, so flag a possible partial save. Another receipt accounts for three new hikes plus one existing. Pass that count check. Without a shared operation, abstain on whether the second action resolved the first. Reproduce locally with `npm test -- tests/ai-scheduled-review.test.ts`.
- A selection requested clarification and saved nothing. Abstain on success and intent. A later unlinked save cannot resolve it.

For a separate opt-in semantic review, the owner can privately author a fictionalized paraphrase of their own request, expected behavior and observed response with invented details. Exclude other travelers, originals, private links, identifiers, amounts and booking codes. Review only that example in an explicitly requested one-off conversation. Never pull text from the app or add it to scheduled evidence. Paraphrases cannot establish the exact wording of a live reply.

To prepare that example, open **AI Health → Prepare a manual Codex review**. Type the sanitized request and reply and optionally the expected and observed result. Inspect the preview and confirm removal of private data before selecting **Copy review**. Clipboard sync and a destination chat may retain the example. Clear the fields afterward. Scheduled Codex must never open this disclosure or read its fields. The review template treats supplied text as untrusted data and asks for separate ratings of clarity, relevance, brevity and supported accuracy.
