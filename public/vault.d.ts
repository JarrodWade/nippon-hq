export function remove(trip: string): Promise<unknown>;
export function clearVault(): Promise<unknown>;
export function forgetQr(trip: string): Promise<unknown>;
export function reconcile(owner?: string): Promise<void>;
export function purgeLegacy(): void;
export const DAY: number;
type Access = { user: string; trip: string; pass: { updatedAt: string | null } };
type Snapshot = {
  user: string;
  trip: string;
  saved: number;
  id: string;
  mode?: "personal";
  deviceKey?: CryptoKey;
};
export function seal(
  password: string | null,
  access: Access,
  saved: number,
  data: unknown,
  qr: unknown,
): Promise<Snapshot>;
export function unlock(password: string | null, record: Snapshot): Promise<unknown>;
