import { createRequire } from "node:module";
import { parseProfileEmails, isPlaceholderAllowlistEmail } from "../src/lib/allowlist.ts";
import { LIVE_APP_ORIGIN } from "../src/lib/app-origin.ts";

type InviteClient = {
  instance: { get(): Promise<{ id: string; environmentType: string }> };
  invitations: { createInvitation(input: { emailAddress: string; redirectUrl: string; notify: boolean }): Promise<unknown> };
};

// Keep instance-wide configuration separate from sending invitations. Validate
// every local input and verify the target instance before the first email.
export async function runInvites(
  env: Record<string, string | undefined>,
  args: string[],
  getClient: (secretKey: string) => InviteClient = (secretKey) => {
    const { createClerkClient } = createRequire(import.meta.url)("@clerk/nextjs/server");
    return createClerkClient({ secretKey });
  },
) {
  const profiles = parseProfileEmails(env.ALLOWED_EMAILS);
  if (!profiles) throw new Error("Invalid ALLOWED_EMAILS. Check the named profile assignments.");
  const instanceId = env.CLERK_INSTANCE_ID?.trim();
  const instance = env.CLERK_INSTANCE?.trim() || "production";
  const key = env.CLERK_SECRET_KEY?.trim();
  if (!key || !instanceId || !["production", "development"].includes(instance)) {
    throw new Error("Check CLERK_SECRET_KEY, CLERK_INSTANCE_ID and CLERK_INSTANCE.");
  }
  const origin = (env.NIPPON_APP_ORIGIN?.trim() || LIVE_APP_ORIGIN).replace(/\/$/, "");
  const url = URL.parse(origin);
  if (!url || url.origin !== origin || (instance === "production"
    ? origin !== LIVE_APP_ORIGIN
    : origin === LIVE_APP_ORIGIN || !(url.protocol === "https:" || (url.protocol === "http:" && url.hostname === "localhost")))) {
    throw new Error("Check NIPPON_APP_ORIGIN for the selected Clerk instance.");
  }
  const ids = args.filter(arg => arg !== "--send");
  if (args.includes("--send") && !ids.length) {
    throw new Error("Select the profile IDs to invite before sending.");
  }
  const available = Object.entries(profiles).filter(([, email]) => !isPlaceholderAllowlistEmail(email));
  if (!available.length || ids.some(id => !available.some(([profile]) => profile === id))) {
    throw new Error("Select configured profile IDs only. Placeholder accounts cannot be invited.");
  }
  const targets = available.filter(([id]) => !ids.length || ids.includes(id));
  if (!args.includes("--send")) {
    console.log("Dry run. Would invite profiles:", targets.map(([id]) => id).join(", "));
    return;
  }
  const clerk = getClient(key);
  const current = await clerk.instance.get().catch(() => { throw new Error("Clerk instance check failed."); });
  if (current.id !== instanceId || current.environmentType !== instance) {
    throw new Error("The Clerk key belongs to a different instance.");
  }
  const failed: string[] = [];
  for (const [id, emailAddress] of targets) {
    try {
      await clerk.invitations.createInvitation({ emailAddress, redirectUrl: origin + "/unlock", notify: true });
      console.log("Invited", id);
    } catch {
      failed.push(id);
    }
  }
  if (failed.length) throw new Error("Invitation failed. Check existing accounts and pending invitations for " + failed.join(", "));
}

if (import.meta.main) {
  runInvites(process.env, process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : "Clerk invitation setup failed.");
    process.exitCode = 1;
  });
}
