export function remove(trip: string): Promise<unknown>;
export function clearVault(): Promise<unknown>;
export function forgetQr(trip: string): Promise<unknown>;
export function reconcile(owner?: string): Promise<void>;
export function purgeLegacy(): void;
export const DAY: number;
export function readVault(): Promise<{ records: Snapshot[]; wallets: Snapshot[]; generation: number }>;
export function revision(): Promise<number>;
export function forgetWallet(trip: string, expectedId?: string): Promise<unknown>;
export function saveWallet(user: string, trip: string, version: string, data: unknown,
  receipts: { id: string; photos: number }[], download: (id: string, index: number) => Promise<Blob>, expected: number): Promise<boolean>;
type Access = { user: string; trip: string; scope?: string[]; pass: { updatedAt: string | null } };
type Snapshot = {
  scope?: string[];
  user: string;
  trip: string;
  saved: number;
  version: string;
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
export function stillAllowed(saved?: string[], current?: string[]): boolean;
