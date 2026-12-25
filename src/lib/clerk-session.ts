/**
 * Clerk web-session settings for the Safari home-screen app.
 * Native session lifetime does not apply: this is a web app, not iOS native.
 *
 * Maximum lifetime is Clerk's 10-year cap (365-day years, 315360000 seconds).
 * Inactivity timeout is Clerk's sliding window: opening the app refreshes the
 * token and keeps the session alive. The timeout sits just under the maximum
 * so closing the home-screen app does not force a new sign-in.
 *
 * Apply with Clerk Dashboard Sessions, or:
 * clerk config patch --json '{"session_settings":{"maximum_lifetime":315360000,"inactivity_timeout":315359700}}'
 */
export const CLERK_SESSION_MAX_SECONDS = 315_360_000;
export const CLERK_SESSION_INACTIVITY_SECONDS = CLERK_SESSION_MAX_SECONDS - 5 * 60;

export const CLERK_SESSION_SETTINGS = {
  maximum_lifetime: CLERK_SESSION_MAX_SECONDS,
  inactivity_timeout: CLERK_SESSION_INACTIVITY_SECONDS,
} as const;
