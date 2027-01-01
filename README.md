# Nippon HQ

A private itinerary planner for invited travelers. Clerk authenticates each traveler. After verification, the app links the invited account to its assigned profile automatically. Old PIN and reset links are retired. New profiles cannot be created from the sign-in screen.

## Local development

Use Node 26 and the checked-in npm lockfile. Run `npm ci`, then `npm run dev`. Without a database URL, local development uses PGlite in `.pglite/`. Use a development Clerk instance and synthetic emails in `.env.local` for interactive sign-in. Keep credentials out of the repository.

Run `npm run typecheck`, `npm test`, and `npm run build:check` before merging. Tests use synthetic identities and in-memory PGlite. The build check compiles the app without running the migration script.

## AI quality

See [activity, consent, daily scoring and the weekly report](docs/quality.md) and [offline regression checks](docs/quality-regressions.md).

## Configuration

Set these values in the relevant Vercel environment. Use separate test accounts for development and previews.

| Setting | Purpose |
| --- | --- |
| `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Matching keys for the selected Clerk instance. Enable email and password sign-in, invite-only enrollment and email verification for new devices. Review session settings in Clerk. iOS can clear local site data. |
| `ALLOWED_EMAILS` | One verified primary email per assigned profile, including independently invited travelers. Use the named JSON format below. |
| `DATABASE_URL`, `DATABASE_URL_UNPOOLED` | Production Postgres connection and optional direct migration connection to the same database. |
| `BLOB_READ_WRITE_TOKEN` | Server credential for a private Vercel Blob store. Keep the live credential production-only. Use separate private stores for development or previews. |
| `PREVIEW_DATABASE_URL` | Dedicated, isolated Postgres database for previews only. Use a separate database or Neon branch with synthetic data. Never point this at production. |
| `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET` | Sending and receiving email. Register the email.received event at `https://nipponhq.app/api/inbound/resend`. |
| `BOOKING_FORWARD_ADDRESS` | Optional for unambiguous receiving domains. Set the exact intended mailbox if discovery is ambiguous or unavailable. |
| `XAI_API_KEY`, `GOOGLE_PLACES_API_KEY` | Optional assistant, enhanced booking extraction, and place lookup. |

Use this shape for `ALLOWED_EMAILS`, replacing the example addresses privately.

```json
{"m-jarrod":"one@example.test","m-joel":"two@example.test","m-robby":"three@example.test","m-sam":"four@example.test"}
```

The previous comma-separated format is accepted in Jarrod, Joel, Robby, Sam order for migration. Preserve that order when converting. Missing required keys, unsupported keys, invalid addresses and duplicates invalidate the configuration. Addresses ending in `@placeholder.com` cannot sign in or receive invitations. Switching the mapping does not transfer an already claimed profile.

### First sign-in

A friend opens their Clerk invitation, completes verification and signs in using the invited primary address. The first visible setup page sends an authenticated request to link the existing profile. Neither the browser nor a trip invitation selects a profile. Names, photos, historical PIN hashes and existing trip memberships are untouched. A removed traveler stays removed. Trip links require a signed-in profile before preview and an explicit Join to accept.

An existing Clerk binding takes precedence over a historical Grok subject. An incompatible identity, a missing seeded profile or conflicting stored email blocks automatic setup. In that case, sign out, verify the invited primary address and have the owner check the mapping and prior account before any recovery. Changing the allowlist cannot rebind a profile.

### Independent travelers

Keep the four original assignments unchanged. Keep `m-fifth` if configured. Each additional traveler gets a separate permanent key such as `m-guest-a6`. Use `m-guest-` followed by 1–32 lowercase letters, digits or hyphens, starting with a letter or digit. IDs are visible to trip members, so use an opaque label without personal details. The keys are independent of position and do not require filling the fifth slot.

Example private JSON shape with synthetic addresses only

```json
{
  "m-jarrod": "one@example.test",
  "m-joel": "two@example.test",
  "m-robby": "three@example.test",
  "m-sam": "four@example.test",
  "m-fifth": "five@example.test",
  "m-guest-a6": "six@example.test"
}
```

Deploy the code that recognizes guest keys before extending the production allowlist. Check existing users and pending invitations in the correct Clerk instance. Add just the new entry privately, redeploy and verify the build before sending an invitation. Do not store real values in source control. When rolling back to older code, restore the prior compatible mapping first.

A fifth or additional traveler verifies their invited primary email, picks a unique display name and starts with an empty trip list. They can create their own trip. To share an existing trip, its owner sends a direct friend invite or a separate trip link, which the traveler must accept. A link is reusable until expiry or revocation, so share it privately. Removing an optional mapping and redeploying blocks online access without removing memberships or erasing history. Never reuse a claimed ID or reassign a prior email. For permanent removal also revoke pending invitations and sessions in Clerk and remove trip memberships as appropriate.

## Inviting travelers

Configure invite-only enrollment and session settings separately in the Clerk dashboard. The invitation command does not modify instance settings. Export `CLERK_SECRET_KEY`, `CLERK_INSTANCE_ID`, and `ALLOWED_EMAILS` in your shell. For development, also set `CLERK_INSTANCE=development` and `NIPPON_APP_ORIGIN` to the development app origin. Production uses `https://nipponhq.app`.

Run `npm run clerk:invite -- m-guest-a6` to validate just that selection locally. A dry run without IDs lists all eligible IDs. To send one approved invitation, run `npm run clerk:invite -- m-guest-a6 --send`. Sending requires explicit profile IDs. The command checks the instance ID and environment first. On partial failure, check pending invitations and existing accounts in Clerk, then retry only the failed profile IDs.

## Friends and direct trip invitations

Admission, friendship and trip membership are separate. Migration 043 keeps existing friendships and invitations from 042. It replaces private codes with consent-based requests. Previous codes no longer work. No setup script or external message is needed.

For owner-approved introductions at signup, set the optional server-only `SIGNUP_FRIEND` in production to a private JSON object with `guestId`, `guestEmail`, `friendId`, `friendEmail` and the existing traveler’s verified Clerk `friendSub`. For multiple guests, use an array of these objects, one per guest. Both assignments in each pair must match the allowlist. Only the new guest’s first profile creation links the pair. This skips the friend request, grants no trips and never restores a removed friendship on sign-in. Remove each entry after that guest signs up.

In Profile → Friends, search by display name and tap Add friend. Only signed-in approved travelers can search. Up to eight active matches are shown, with display name and a small metadata-free picture or initial. Original photos retain their existing access rules. Search selections expire after 10 minutes. The app stores no search text. It limits each account to 40 searches and 10 request attempts per 15 minutes.

Requests appear in All Trips, including for travelers without trips. Accept, decline or wait for expiry after 14 days. Cancel sent requests in Profile → Friends. A second search and a fresh request are required after cancellation, expiry or decline. Pending requests never grant trip access.

An owner opens Journey → Trip members and taps Invite beside a friend. The recipient sees only the sender and trip name in All Trips until accepting. Direct invitations expire after 14 days. Owners can cancel a pending invitation. Removing a friendship cancels pending direct invitations in both directions. Existing members and separately shared trip links remain in place. Remove an existing member from Trip members to end their access. Revoke reusable links separately.

### Optional one-time setup for the original group

Skip this step when identity or authorization is uncertain. Friends works without it. There is no automatic setup on build, migration, login or signup.

1. In the intended Clerk instance, independently verify the original five people and their user IDs. Check the corresponding database and private allowlist. The script checks the four named legacy profiles and requires that Sean’s **verified Clerk ID and email** match the already-established fifth account. A display name or position alone is insufficient. If a binding differs or was created after migration 042, use individual friend requests instead.
2. In a private operator shell only, provide that database’s connection and matching `ALLOWED_EMAILS` along with `FRIENDS_JARROD_SUB`, `FRIENDS_JOEL_SUB`, `FRIENDS_ROBBY_SUB`, `FRIENDS_SAM_SUB` and `FRIENDS_SEAN_SUB`. Use Clerk user IDs, never session tokens. Keep these out of source control, command arguments and deployment settings.
3. Run `npm run friends:setup` for a read-only dry run. After independent authorization, `npm run friends:setup -- --apply` checks again, creates any missing pairs among those five and marks setup complete in one transaction. It never creates accounts, sends messages or grants trip access. Later runs decline to restore removed friendships. Clear the private shell values after use.

## Shared information and recovery

- Manual import review sends the selected material to the configured reader. It retains no originals in the trip until a reviewer explicitly checks them. An original remains in your private Documents after undo. Delete it there separately if needed. Use the WhatsApp file picker for exported TXT or ZIP files. It rejects unsupported headers. Pasted text relies on automatic detection, so remove private details before review.
- Before rollout, check the forwarding address in Documents → Add documents. An explicit `BOOKING_FORWARD_ADDRESS` takes precedence. Discovery uses `bookings@` on the receiving domain nipponhq.app, then a single managed Resend domain, then a sole enabled custom domain. Set an explicit address for multiple custom domains or if the key cannot list all domains. A malformed override or unresolved domain disables forwarding and returns 503 to signed deliveries. Both the signed event and received envelope must include the intended recipient. In Profile → Forwarding Emails, confirm the address before forwarding. The app checks the sender and return path against a confirmed address on an admitted profile. The sender must approve sharing the email and files with a trip they belong to. Approval makes them visible to that trip’s members.
- Unknown, unverified and conflicting senders are skipped. Only a delivery marker is saved for deduplication, with no message text or files. Earlier unmatched records stay inaccessible. Confirm the address and forward a new copy if needed. If the mail service rewrites the return path, use manual upload. These checks control routing and do not prove a booking is authentic. The mail provider may retain messages under its own policy.
- Keep the receiving webhook enabled for immediate delivery. If forwarding is unavailable, verify the receiving domain, API key permissions, exact mailbox and webhook secret. After correcting the settings, reopen All Trips or Profile to check recent mail. Check provider delivery history for gaps and retry missed deliveries while available. Older messages may need forwarding again. A repeat delivery with the same provider email ID is deduplicated.
- Open the trip name menu → Trip Settings → Trip Preferences to share a preference with everyone on the trip. Existing shared notes remain there. Each preference includes the author’s name and only the author or trip owner can remove it. The profile avatar → My Profile → Your Grok usage shows your own rolling 24-hour usage across trips and imports. Confirmation previews expire after 15 minutes or another plan edit. Clearing private chat removes its private photos. Migration 036 restricts historical unattributed photos with no shared references and marks private photos from older workers during rollout.
- Entry QR device copies require an explicit choice, expire after 24 hours and are cleared on sign-out. Keep a separate secure backup for offline airport use. Prepare the installed app before departure.
- Reload an already-open app after upgrading. Older clients lack the revision information required to reorder, restore or edit expense drafts safely.

## Tickets

Journey → Wallet → Tickets accepts images and PDFs up to 4 MB per direct upload or a live HTTPS link. Save a separate copy of an existing private Document, including PDFs up to 8 MiB. The copy remains until removed from Wallet. Forwarded email suggestions use approved attachments, existing extractions, filenames and one recognized ticket link per message. Externally hosted QR images are never fetched. Save a screenshot of static codes or open the issuer’s site for changing codes.

Migration 050 stores private files and grants in Postgres. Migration 051 keeps recognized email links separate from extraction text. Linking an activity adds a shortcut only for authorized viewers. Each grant covers the whole file or link. Leaving the trip revokes grants. Previously saved copies can remain available until the next successful check or expiry. Offline essentials preselects ticket files when preparing a trip. Confirm the selection and save to the device. Live links need internet.

## Receipt wallet

Journey → Wallet stores personal purchases outside shared Expenses, Documents and AI processing. Migration 049 holds metadata in Postgres. Photos use private Vercel Blob paths, streamed through an owner- and trip-checked endpoint. Up to four photos (4 MB combined after compression) count as one purchase. Enter whole yen or USD. Missing amounts are excluded. A USD estimate appears for yen totals when the existing exchange rate cache is fresh.

The first save offers a personal-device copy. Save offline also enables it later. Reopen Wallet online to refresh the seven-day copy before travel. It is separate from the Journey download and is unavailable with a passphrase-protected trip. Remove offline receipts in Offline essentials. Sign-out clears device copies. Delete receipts from Wallet to remove them online. Delete them before leaving a trip if you no longer want the online copies. A failed Blob deletion is retried on later wallet visits. Verify with `npm test -- tests/wallet.test.ts` and `node scripts/wallet-smoke.mjs --webkit` with Playwright Core available.

## Offline essentials

On your private iPhone, install Nippon HQ on the Home Screen and open **that icon** while connected. In Journey choose **Offline essentials → Prepare this trip**. Select any tickets, reservation files and Entry or Tax-Free QR images. Check the partial-copy warning, then test in airplane mode by closing the app and reopening the icon. Check each ticket and keep a separate secure backup. Safari and the installed app may have separate storage. iOS can evict the reader or its data.

- **Personal phone** is the default for a new copy. Tap **Open trip** to read it. Anyone with access to your unlocked phone can view the saved copy, including tickets and QR images. Closing the trip or hiding the app clears the view, but anyone can reopen it. The app does not perform a biometric check.
- For extra protection select **Require an extra passphrase** and use a unique phrase of at least 12 characters. You need it each time you open the copy. There is no recovery. Older passphrase copies stay protected. Refreshing one keeps the option selected and requires setting a passphrase for the new copy. Switching to personal phone requires explicit confirmation and a fresh online download. Cancelling keeps the previous copy.
- The read-only snapshot opens on the current or next travel day by device date. It includes dated Journey rows, stays, confirmations in booking fields and notes, and the unscheduled backlog. Japanese text in saved hotel notes and supported Google Maps queries is preserved. Add missing addresses to stay notes before preparing. No external lookups, linked websites, mailbox, chat or expense data are included.
- Select PDF, PNG, JPEG or WebP files explicitly. The approximate combined limit is 18 MB including QR images. Browser PDF support varies, especially for multiple pages. A failed or unsupported file appears as unavailable. **Refresh online** replaces the entire copy including attachments, even if only some files succeeded. Select them again. **Remove from device** deletes one trip. The unlocked reader can remove just the QR images.
- The copy becomes stale after a day and expires after seven days. QR images expire after 24 hours or when the app learns either QR has changed. For passphrase copies, lock before sharing the screen. Hiding the reader also locks those copies. Sign-out clears all trips in this storage context. A different account, denied session or revoked trip removes affected copies when detected. Revocation cannot be detected while disconnected. Changes to individual bookings or files require a refresh.
- The service worker handles the manifest start URL `/` and app document navigations on network failure, server errors or a 6.5-second timeout. It caches only public reader and Field Guide assets. Maintain guide steps and internal destinations in `public/field-guide.js`, shared by Chat and the standalone guide. Bump the version in `public/offline-sw.js` when changing those assets. The reader is also reachable at `/offline.html`. Authentication, API calls and writes are never served from its cache.
- IndexedDB holds encrypted data and unencrypted identifiers, timestamps, QR version, salts and IVs. Personal phone copies use a fresh, nonextractable AES-GCM key stored alongside the encrypted copy in IndexedDB. Scripts running on this origin can use that key. If secure key storage fails, the save fails without a plaintext fallback. Try the passphrase option instead. For passphrase copies, Web Crypto derives a nonpersistent AES-GCM key using PBKDF2-SHA256 with 600,000 iterations. Expiration uses the device clock. Cleanup occurs when the app runs. This cannot protect against a compromised browser, copied storage plus a guessed passphrase, or a manipulated device clock. Clear website data if storage errors prevent removal.

For synthetic mobile checks, run from the repo root with Chrome installed. The test starts a loopback fixture without Clerk or external providers. Set `SHOTS` to an existing directory to capture previews.

```sh
tmp=$(mktemp -d)
npm install --prefix "$tmp" playwright-core
NODE_PATH="$tmp/node_modules" node scripts/offline-smoke.mjs
NODE_PATH="$tmp/node_modules" node scripts/profile-setup-smoke.mjs
PLAYWRIGHT_BROWSERS_PATH="$tmp/browsers" "$tmp/node_modules/.bin/playwright-core" install webkit
PLAYWRIGHT_BROWSERS_PATH="$tmp/browsers" NODE_PATH="$tmp/node_modules" node scripts/offline-smoke.mjs --webkit
```

## Deploying and checking a release

1. Open a pull request to main. GitHub Actions runs checks without production secrets. Vercel builds a preview. Without a dedicated preview URL, migrations are skipped and persistent data access is unavailable. Configure separate development Clerk credentials, test addresses and an isolated database for a signed-in preview.
2. Merge after checks pass. Vercel deploys main using `npm run build`, which runs migrations after the Next.js build. Keep migrations compatible with the previous release. A code rollback does not undo schema changes.
3. Check the deployed commit and migration logs. Test a new invitation, a returning sign-in from an iPhone Home Screen app, and a return to the intended trip after setup. Verify a forwarded booking with attachments, a trip spanning months, and chat with the keyboard open.

Document review handles up to eight documents at once. The remaining documents stay in the queue. Undo reverts the imported itinerary changes together and retains the source files.

## Journey

The Trip tab uses local calendar dates. Activities can have a date without a city, and undated activities share one backlog. Drag an untimed activity or use the arrow controls to place it between bookings. The app saves the order independently of clock times. Transit links open Maps and do not create bookings.

Migration 032 copies valid city-relative days to calendar dates and retains the original day for compatibility. Migration 033 allows hotel bookings without a city. Verify placement, history and import review with `npm test -- tests/journey.test.ts tests/journey-persistence.test.ts tests/journey-import.test.ts`.

### Journey travel estimates and Japan rail

Turn on **Transit** beside Weather to see suggested routes between adjacent stops. Migration 048 saves this choice for each trip member, initially off. Booked travel and map pins stay visible. For timed destinations, use **Leave by**, enter travel and extra minutes, then tap **Save estimate**. Untimed connections show just the Maps link unless you already saved an estimate, which you can still edit. Estimates are private to the signed-in member and trip. **Reset** clears the saved value. If the stops, dates, endpoints or relevant clocks change, the estimate stops matching. Migration 035 adds personal estimates and an aggregate daily lookup counter. Apply migrations through the normal build before serving the new routes.

Rail lookup is off by default. Configure both server-only variables to enable it.

| Variable | Purpose |
| --- | --- |
| `EKISPERT_API_KEY` | A key licensed for [Ekispert timetable route searches](https://docs.ekispert.com/v1/api/search/course/extreme.html) and display in this app. Confirm the display terms and [transport operator licenses and charges for Standard Plan timetable data](https://docs.ekispert.com/v1/faq/) before enabling. |
| `EKISPERT_DAILY_LIMIT` | Maximum lookup attempts per Japan calendar day across the database, from 1 to 9999. Start small. Missing, zero or invalid values disable lookup. Timeouts and unsuccessful searches count. |

**Check timetable** makes one request for the selected stations, date and time in Japan. Browsing, editing and saving estimates do not call Ekispert. The curated rail list accepts Japanese and English station names. Check the terminal and operator, especially at Haneda. Narita T3 uses the T2/3 station. Select the nearest stations for a hotel or activity. Allow time for walking, airport formalities and reaching the platform. The timetable excludes live delays, cancellations and availability. Maps remains available for other routes. Tap the suggested transit link even when timetable lookup is disabled. Train results are temporary and separate from personal estimates. Check station signs for platform changes.

Journey checks run locally for upcoming stops. They compare known transit times and saved transfer minutes, flag likely duplicate tickets and show isolated single-night gaps between stays. They skip uncertain clocks, hotel arrival windows and other travelers’ assigned legs. Dismissals apply on this device per member and trip. No booking is changed.

The app discards provider results on a changed query, closing the transfer panel, departure or after five minutes. It stores only personal inputs and a digest for the connection, plus the aggregate counter. Avoid logging external request URLs because the provider uses a query-string key. No real key is needed to run `npm test -- tests/ekispert.test.ts tests/journey-estimate.test.ts tests/journey-drag.test.ts`.

On an installed iPhone app, drag only from the dotted grip of an untimed item. Check that swiping the card still scrolls, dragging near the visible edges scrolls within the day, interrupting a drag leaves order unchanged, and the new order survives reopening the trip. Arrow buttons and keyboard controls remain available.

### Import follow-up after Journey validation

- Reproduce the Asian Kung-Fu Generation concert ticket misclassified as a train and review Grok classification separately.
- Review related documents together for a Taipei checkout, KIX arrival and Kyoto hotel. Show evidence for an editable “Getting to Kyoto” suggestion. Treat Haruka as optional unless a ticket confirms it, and avoid inferring an Osaka stay from the airport.

## Joel's payment tracker

Set `TRACKER_TOKEN_ENCRYPTION_KEY` on the server to a stable, random 32-byte value encoded as base64. Keep it separate for each environment and out of source control. Changing it requires everyone to reconnect. Without this key, travelers can still log expenses locally and copy a note.

Each traveler creates their own token in the matching tracker trip under **Payments → Paste from notes → Let it send drafts here**. Paste it only into **Expenses → Connect** in Nippon HQ. Tokens are encrypted per traveler and trip. For an existing member-only token, select **Use saved token** on the matching trip to move it into encrypted storage. Revoke old tokens in the tracker before replacing them. Disconnecting here removes the saved connection without revoking it there.

Review the exact note and select **Log & send draft**. The server sends the full JPY bill with the date, description and names. Check the payer and split under **Paste from notes** before adding the payment. Failed deliveries remain logged here. Retry from the same expense to reuse its request ID. Tests use simulated responses and never need a live tracker token.

### Group reservations and upgrading from 043

The public schedule uses trip member IDs. Everyone includes future members. A reservation has its own fixed passenger list and optional car, seat or room assignments. Only the signed-in booker manages it. The booker must explicitly select ticket holders or other viewers before they see confirmations, links, notes and directly attached files. Removal from the trip clears those extra grants. Rejoining restores a booker’s own reservations only. Changing the public roster never grants ticket access.

Keep personal information out of shared titles, map links, room labels and activity notes. An imported original can contain several unrelated tickets, so it stays with its uploader in Documents. To share one boarding pass, attach just that file to its reservation. Revoking access stops future server reads. It cannot retract screenshots, downloads, exports or previously saved offline copies. History can restore public schedules and undo creations but cannot replay private edits or access changes.

Migration 044 is additive and transactional. It preserves old schedule fields, unparsed passenger names, ticket columns and file bytes. Earlier shared rows have no reliable ticket owner. The trip owner at upgrade acts as custodian of those legacy details and can grant access. Existing folder originals remain with the recorded uploader. A missing uploader defaults to the existing trip owner. Never assign a private grant by matching a traveler name. Verify with `npm test -- tests/group-booking-migration.test.ts tests/group-booking-access.test.ts`.

Before release, verify the database recovery point and retain the migration-compatible deployment. The in-app JSON export is a viewer-specific copy of live bookings. It excludes raw historical snapshots and file bytes and cannot restore a database. Avoid routing traffic back to a pre-044 build after migration. Old routes predate attachment access checks and new reservation storage. Roll forward with a compatible build, or coordinate a full database and code restore with writes paused. Reload open apps after upgrading.
