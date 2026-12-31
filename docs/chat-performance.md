# Chat delivery and timing

The composer opts in with `Accept: application/x-ndjson`. The POST sends one line acknowledging the saved user message. Stream closure prompts a fresh, permission-checked GET by request ID. Clients sending `x-chat-stream: 1` can additionally receive request-bound preview text, tool status and reset frames. Only the authorized GET supplies a saved reply, interactive links and actions. A lost connection may also close the stream, so closure alone never means a tool succeeded. The original JSON contract remains available for older clients and duplicate requests.

For exact questions such as “What time is my next train?” or “When is my next flight?”, the server can send an initial Journey time, date and origin zone from the already loaded trip. This temporary schedule preview works even when the provider omits a final phase. It excludes arbitrary booking text, assigned passengers, unresolved times or origins, ties and lists over 100 rides. The first answer token or tool reset replaces it. It adds no lookup or model request. All normal read and research tools remain available. Other tool-enabled replies can show activity alone until completion.

Foreground progress checks run after one second and then every two seconds while connected. After a disconnect or JSON acknowledgement, checks back off to 1.5 seconds. Suspended pages check on return. The acknowledgment has a 30-second timeout. The server expires a turn after 180 seconds. Keep chat endpoints outside offline caches and replay queues.

## Progressive replies

The [xAI Responses stream](https://docs.grok.com/developers/model-capabilities/text/streaming) sends `response.output_text.delta` events. Only `response.completed` supplies final model output and function calls. Simple standalone conversation, translation and explanation prompts can omit tools so that unphased answer text can stream. On tool-capable rounds the preview requires an explicit `final_answer` phase, which may be absent. Changes, documents, photos and shared location stay buffered. Search and tool labels indicate actual activity. A preview holds unfinished words, rechecks pending access at intervals and stops on suspicious credentials or action claims. Losing the reader never replays the turn.

Run `npm test -- tests/chat-stream.test.ts tests/xai-stream.test.ts tests/chat-gap.test.ts tests/trip-preferences.test.ts` with local loopback available. With Playwright and browsers installed, run `node scripts/chat-stream-smoke.mjs --webkit` and `node scripts/trip-preferences-smoke.mjs --webkit`, omitting the flag for Chromium. The chat smoke holds synthetic SSE completion until the browser renders intermediate Markdown. Its timings demonstrate ordering only.

Questions about free time before a commitment reuse the loaded itinerary and shared Trip Preferences. The gap is an upper bound before travel and boarding time. Same-city suggestions use keyword matching and require verification of distance, hours and suitability. This adds no separate ranking request.

## Measuring a turn

The private AI Health review records numeric timings for the pilot account. Call latency starts at the provider request. `headersMs` measures time until response headers and `firstEventMs` measures time until the first parsed stream event, which can be a status. `firstSearchMs` and `searchMs` measure the start and total duration of observed search activity. Overlapping searches count once. An interrupted search is measured up to interruption. Missing events are inconclusive, and provider HTTP 200 alone does not establish completion.

For each turn, `modelMs` includes all model calls and their hosted searches. Never add search time to model time. Compare it with `contextMs`, `toolsMs`, and `commitMs` to locate delays. A committed failure message is still a failed answer. The provider deadline is 60 seconds per call. The private review packet includes a turn after 30 minutes.

Short, standalone requests for place recommendations near a saved hotel use the viewer’s stays, saved place names and preferences. The model can search the web and return place choices. The hosted search budget is two turns. Each turn can contain multiple parallel searches. Timing, itinerary and multi-part questions keep the normal budget and app tools. An exact manual retry omits the repeated unanswered question and error from the model input but keeps both in the conversation.

Run `CHAT_COMPARE_DRY_RUN=1 npm test -- tests/chat-stream.test.ts -t "bounds a restaurant" --reporter verbose` to inspect the synthetic request size, tool count and search budget. A smaller request does not demonstrate faster live search. Compare completed replies, citations and saved choices in addition to latency before widening the scope.

Both optional logging settings default to off. Set `CHAT_TIMINGS=1` on a test server to emit one `chat.timing` record per processed turn for the pilot. The record includes elapsed milliseconds, model call count and whether a reply committed. Stage durations aggregate across rounds. The total ends before memory compaction.

Build with `NEXT_PUBLIC_CHAT_TIMINGS=1` to log `chat.delivery` in the browser. It measures from the POST attempt through acknowledgement and the last read, excluding location acquisition, React rendering and subsequent refreshes. Optional `firstTextMs` measures first preview delivery (including a Journey time) before browser paint. Neither record includes IDs, prompts, coordinates, tool arguments or response text.

## Reproducing the comparison

Run `npm test -- tests/chat-delivery.test.ts --reporter=verbose`. Virtual time compares the release's serial one-second polling with the current client for ten simulated commit delays and two round-trip times. Both observe the same commit at each GET midpoint. The stream signal takes half a round trip. Counts include only status GETs. The simulation assumes unbuffered delivery and does not measure Grok, database speed, real network behavior or rendering.

Before release, verify response flushing through the target host on a synthetic account. Check iPhone Home Screen background and resume during a slow turn, duplicate submission, a permission change, and a confirmation followed by Undo. Preserve the offline branch's vault removal on a missing trip in the shared API error handler. No schema or model change is required.

## Local follow-up checks

A status GET that starts before stream closure now has 300 ms after closure to finish. A longer stall aborts only that GET and triggers a fresh authorized read. The ordinary ten-second timeout still covers a silent connection. Fresh turn checks read status and deadline together. Expired turns still reconcile saved changes before returning. Document reads skip an unrelated city lookup.

Run `npm test -- tests/chat-delivery.test.ts tests/chat-progress.test.ts` to check both timing flags, permissions, lost connections, foregrounding and expired receipts. In the stalled-read fixture, the first check starts at 1,000 ms, completion arrives at 1,500 ms and a new GET takes 60 ms. The expected finish is 1,860 ms instead of waiting for the previous timeout at 11,000 ms. This is deliberately a failure case.

## Offline model comparison

Run `CHAT_COMPARE_DRY_RUN=1 npm test -- tests/chat-comparison.test.ts --reporter=verbose`. This opt-in test disables fetch, uses an in-memory synthetic trip and mocks the model boundary. It exercises translation, itinerary and document lookups, a proposed change and an unauthorized write. It verifies timing payloads, tool schemas, call IDs, persisted outcomes and the absence of unintended plan changes.

The test pairs the app's default Grok inputs with one common [Bedrock Converse](https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_Converse.html) text and function fixture for evaluating Haiku and GPT candidates. It does not select an AWS region, model ID or inference profile. It makes no claim that a given model supports these requests. The fixture omits hosted search from the candidate tool list and checks the original exclusion policy separately. Search, source attribution, location consent and vision require separate parity checks before any live comparison.

A future authorized model trial would need approved region-specific model IDs, access and a spending limit. Replay the same synthetic turns in randomized order. Score correct answers blind, track median and p95 first usable answer and completion times, cost and tool rounds, and reject any candidate with missing confirmation, unauthorized writes, privacy leaks or broken recovery. Synthetic timings alone cannot establish model performance.
