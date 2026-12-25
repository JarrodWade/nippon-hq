/**
 * Clerk invite-only setup. Reads ALLOWED_EMAILS only.
 * Also applies the long web-session settings from clerk-session.ts.
 * Needs CLERK_SECRET_KEY in the environment. Never prints secret values.
 */
import { createClerkClient } from "@clerk/nextjs/server";
import { ALLOWED_EMAILS, isPlaceholderAllowlistEmail } from "../src/lib/allowlist";
import { CLERK_SESSION_SETTINGS } from "../src/lib/clerk-session";
import { LIVE_APP_ORIGIN } from "../src/lib/app-origin";

const secretKey = (process.env.CLERK_SECRET_KEY ?? "").trim();
if (!secretKey) {
  console.error("CLERK_SECRET_KEY is not set. Invite-only setup did not run.");
  process.exit(1);
}

const clerk = createClerkClient({ secretKey });
const origin = (process.env.NIPPON_APP_ORIGIN ?? LIVE_APP_ORIGIN).replace(/\/$/, "");

async function restrictSignUp(): Promise<void> {
  const response = await fetch("https://api.clerk.com/v1/instance", {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ sign_up_mode: "restricted" }),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Could not set Clerk invite-only mode (${response.status}): ${text.slice(0, 200)}`);
  }
}

async function applySessionSettings(): Promise<void> {
  const appId = (process.env.CLERK_APPLICATION_ID ?? "").trim();
  const instance = (process.env.CLERK_INSTANCE ?? "production").trim() || "production";
  if (!appId) {
    throw new Error(
      "CLERK_APPLICATION_ID is not set. Session settings were not applied. Set Clerk Sessions to maximum lifetime 10 years and inactivity timeout just under that.",
    );
  }
  const response = await fetch(
    `https://api.clerk.com/v1/platform/applications/${encodeURIComponent(appId)}/instances/${encodeURIComponent(instance)}/config`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ session_settings: CLERK_SESSION_SETTINGS }),
    },
  );
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Could not set Clerk session lifetime (${response.status}): ${text.slice(0, 200)}`);
  }
  console.log(
    `session lifetime ${CLERK_SESSION_SETTINGS.maximum_lifetime}s, inactivity ${CLERK_SESSION_SETTINGS.inactivity_timeout}s`,
  );
}

async function main() {
  await restrictSignUp();
  await applySessionSettings();
  for (const email of ALLOWED_EMAILS) {
    if (isPlaceholderAllowlistEmail(email)) {
      console.log(`skip placeholder invite for ${email}`);
      continue;
    }
    try {
      await clerk.invitations.createInvitation({
        emailAddress: email,
        redirectUrl: `${origin}/unlock`,
        notify: true,
        ignoreExisting: true,
      });
      console.log(`invited ${email}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "invite failed";
      console.error(`invite ${email}: ${message}`);
    }
  }
}

void main();
