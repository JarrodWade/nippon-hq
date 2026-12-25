export const RESEND_COOLDOWN_MS = 60_000;

export function resendSecondsLeft(until: number, now: number): number {
  return Math.max(0, Math.ceil((until - now) / 1000));
}
