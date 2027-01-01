# AI quality and activity

Open **My Profile → AI & privacy**. Every traveler can manage their own review setting. Only the verified app owner can open the dashboard or weekly report. Being a trip owner confers no extra access.

## Reading the numbers

The report compares two rolling seven-day windows. Member rows show the latest observed activity within 14 days, features used, and Grok and Maps quota reservations. A reservation and a provider attempt can differ. Daily feature counters track successful authenticated API interactions and can include initial page loads. Repeated sync, prefetch, summary checks and chat polling are filtered. These counts cannot measure time on screen or offline use.

The owner’s existing AI Health detail provides historical data and chat delivery timing. Other travelers contribute limited call and outcome metadata starting at rollout, with no text, trace IDs, itineraries or uploads in their metrics. Call latency and uptime describe individual attempts. A failed attempt can recover on retry. Cost covers only metered, supported model tokens at the rates in quality-report.ts. Search, hosting and unreported charges are excluded. The judge has a separate cost when reported. Treat small samples, incomplete periods and flagged [regression examples](quality-regressions.md) as leads.

## Daily review

Migration 053 enables the owner's requested review of future chats. Friends must enable **Allow AI chat review** individually. Turning it off deletes queued and scored samples. Clearing chat deletes its samples. A request already sent can finish. Re-enabling starts a fresh window. The queue references existing messages and stores counts only. A daily cleanup removes observations older than 14 days and drops unprocessed samples older than seven days.

Vercel schedules /api/quality/daily at 12 UTC. Set a production-only sensitive CRON_SECRET of at least 32 random characters. Vercel supplies the bearer header. Production uses Vercel OIDC for AI Gateway, or an explicitly configured AI_GATEWAY_API_KEY. Verify gateway access, scheduler status and last batch if reviews are missing. The same authenticated path with ?probe=1 tests a fixed fictional turn separately from daily reviews. A failed probe allows one recheck that UTC day. An unverified or blocked gateway must score a fictional example before the batch sends any real sample. Access failures leave unsent samples pending until the next daily attempt or their seven-day expiry. Never log either credential.

The batch reserves at most eight turns per UTC day, favoring a first sample per traveler and waiting at least 30 minutes. It rechecks consent, allowlist and trip membership. OpenAI GPT-4.1 mini through Vercel AI Gateway receives filtered text, sometimes the previous screened reply, and limited itinerary and action counts. No raw attachments are sent. Filtering can miss sensitive text. The model receives no tools and cannot modify trips. It scores intent, accuracy, action, clarity and brevity with respective weights 25, 25, 25, 15 and 10. Unknown dimensions are omitted from the weighted average. The result contains numbers and predefined flags only. This is a consistency check with limited evidence. Real-world facts can remain unverified.

## Monday brief

The existing local Codex automation runs at 8 a.m. Mondays on the owner's Mac. It only needs a signed-in owner Brave session at https://nipponhq.app/api/quality/weekly. The self-contained instructions read that aggregate page and report privately in Codex. No local repository files are required. A blocked or incomplete read should produce an explicit blocker. For a separate, authorized owner-only drill-down see [AI Health](ai-health-review.md).
