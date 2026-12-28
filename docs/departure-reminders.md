# Optional departure reminders

Disabled by default. This branch adds no schedule or environment settings. Merge migration 037 with the other additive migrations, renumbering before first use if needed. Keep the DepartureReminders mount in Journey → Trip tools or move the same keyed component to trip settings. Keep the existing root worker and its offline assets together.

## Before enabling in a separate rollout

1. Use a dedicated persistent Postgres database, configured Clerk, HTTPS and a stable origin. Protect database access and backups. Subscription endpoints, session IDs and encryption material are sensitive. Never log request bodies, headers, provider errors or device rows.
2. Supply a matching unpadded base64url P-256 VAPID pair as VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY, a monitored mailto address as VAPID_SUBJECT, and a random CRON_SECRET of at least 32 characters through the server secret manager. Keep private values out of the client, repository and preview deployments. The status API returns only the public key and this trip’s status.
3. Arrange an authenticated HTTPS GET to /api/reminders/dispatch every minute with Authorization set to Bearer followed by a space and CRON_SECRET. Never put the secret in the URL. A future Vercel Cron entry would use the path above and schedule `* * * * *`. [Vercel’s scheduling guidance](https://vercel.com/kb/guide/background-workers-on-vercel) limits Hobby to daily runs. Use an existing trusted minute scheduler or leave this off. Review function, database and Clerk usage costs before enabling.
4. Set REMINDERS_ENABLED to 1 only for an approved rollout. A completed tick for that public key within five minutes is required for enrollment. Monitor tick frequency, non-200 responses and aggregate failed counts. A 200 can include failed attempts. Acceptance by Apple does not confirm display. A stale clock pauses enrollment and existing subscriptions can resume when scheduling recovers. Never use the dispatch route as a dry run.
5. Removing the flag stops dispatch and enrollment. Existing opt-ins can still be turned off. For permanent retirement, remove stored device rows and the clock under an approved data change, since scheduled cleanup also stops. Changing VAPID keys clears previous devices on the next tick and requires fresh enrollment.

## Experience and limits

[WebKit requires a Home Screen app on iOS 16.4+ and direct interaction](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/). Open the installed app, sign in, then use Journey → Trip tools → Departure reminders. Only the explicit Turn on button requests permission. Only the exact web.push.apple.com HTTPS token form is supported. Blocked permission is managed in iOS Settings. No silent push or browser background timers.

Each opt-in covers the whole trip’s booked flights and Japanese trains on that installation, for up to 90 days. No passenger inference, estimated connections, live delay tracking or daily digest. Flights use the saved departure airport’s bundled time zone and a three-hour lead. Trains use Japan time and a 45-minute lead. Missing, ambiguous or unsupported clocks and unknown flight airports are skipped. Only enter Japanese trains. Notification taps open the signed-in app entry point. Generic alerts disclose a departure is approaching, without destinations, names, times, IDs or booking references.

Turning off the last trip removes the device. Sign-out attempts local unsubscribe and server deletion before leaving. Dispatch checks Clerk session activity when due, the stored allowlisted identity, ready profile and active trip membership. Membership deletion cascades and scheduled runs prune expired or deleted trips. Apple 404/410 removes the device. Browser permission changes and session expiry may only be discovered on the next attempted send. Sign in again and opt back in if the installation or session changes. In-flight notifications cannot be recalled.

Each minute the dispatcher reads nearby saved departures for opted-in trips. An atomic two-minute lease limits overlapping attempts per opt-in, booking and scheduled instant. Rescheduling can create a new alert. Three attempts maximum within 15 minutes of the intended reminder, with transient backoff, Retry-After handling and a maximum five-minute provider TTL. A crash after provider acceptance can still duplicate delivery despite matching topic and notification tag. Designed for this small private group. Long provider delays or missed ticks can skip alerts. Keep separate alarms for critical travel.

## Local verification

Run `npm test -- tests/reminders.test.ts`, `npm run typecheck` and `npm run build:check`. Tests use ephemeral fixture material, in-memory Postgres, mocked Clerk and mocked transport. Request construction stays local. No physical device or live delivery has been verified.
