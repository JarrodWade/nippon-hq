/** App-secret names. Do not use NEXT_PUBLIC_ or VITE_ names for these. */
export function clerkPublishableKey(): string {
  return (process.env.CLERK_PUBLISHABLE_KEY ?? "").trim();
}

export function clerkSecretKey(): string {
  return (process.env.CLERK_SECRET_KEY ?? "").trim();
}

export function clerkConfigured(): boolean {
  return clerkPublishableKey() !== "" && clerkSecretKey() !== "";
}
