# Replay a quality check

Run all checks from the repository root with `npm run test:quality`. To run one, copy its case ID from **Owner dashboard → Regression checks** into the test filter. For example, run `npm run test:quality -- -t hotel-rollover` to check a December stay with a missing checkout.

Each count is the number of matching flags. One request can trigger multiple flags. Broad flags such as a failed import suggest a related test. The dashboard always shows a fictional scenario, so a match does not establish what happened on a particular trip.

The tests use an in-memory database and stub network access. Semantic flags select deterministic checks for related behavior, such as withholding a save claim. The replay sends no messages to the judge and cannot assess the wording of a live answer.

To add coverage, map a known flag to a fixed example in `src/lib/quality-regressions.ts` and add its ID to the replay table in `tests/quality-regressions.test.ts`. Invent the fixtures. Keep actual conversations, documents, identifiers and provider errors out of the catalog and tests.
