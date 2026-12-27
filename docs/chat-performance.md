# Chat delivery and timing

The composer opts in with `Accept: application/x-ndjson`. The POST sends one line acknowledging the saved user message. Stream closure prompts a fresh, permission-checked GET by request ID. Only stored messages and verified progress can reach the UI. A lost connection may also close the stream, so closure alone never means a tool succeeded. The original JSON contract remains available for older clients and duplicate requests.

Foreground progress checks run after one second and then every two seconds while connected. After a disconnect or JSON acknowledgement, checks back off to 1.5 seconds. Suspended pages check on return. The POST still has a 30-second client timeout and the server still expires a turn after 180 seconds. Keep chat endpoints outside offline caches and replay queues.

## Measuring a turn

Both settings default to off. Set `CHAT_TIMINGS=1` on a test server to emit one `chat.timing` record per processed turn. The record includes elapsed milliseconds, model call count and whether a reply committed. A stored failure message also counts as a commit. Stage durations aggregate across rounds. Model time includes provider-side search. The total ends before memory compaction.

Build with `NEXT_PUBLIC_CHAT_TIMINGS=1` to log `chat.delivery` in the browser. It measures from the POST attempt through acknowledgement and the last read, excluding location acquisition, React rendering and subsequent refreshes. Neither record includes IDs, prompts, coordinates, tool arguments or response text.

## Reproducing the comparison

Run `npm test -- tests/chat-delivery.test.ts --reporter=verbose`. Virtual time compares the release's serial one-second polling with the current client for ten simulated commit delays and two round-trip times. Both observe the same commit at each GET midpoint. The stream signal takes half a round trip. Counts include only status GETs. The simulation assumes unbuffered delivery and does not measure Grok, database speed, real network behavior or rendering.

Before release, verify response flushing through the target host on a synthetic account. Check iPhone Home Screen background and resume during a slow turn, duplicate submission, a permission change, and a confirmation followed by Undo. Preserve the offline branch's vault removal on a missing trip in the shared API error handler. No schema or model change is required.
