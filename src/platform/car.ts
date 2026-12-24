// The car reminder (Android only): a notification when your phone connects to your car or Android Auto starts.
import { registerPlugin } from '@capacitor/core';
import { platformKind } from './index';

export interface CarStatus {
  enabled: boolean;
  auto: boolean; // also when Android Auto starts
  devices: string[]; // Bluetooth addresses of your car(s)
  bluetooth: boolean; // Nearby devices permission
  notifications: boolean; // notification permission
  autoAccess: boolean; // Notification Access on (optional)
  canShow: boolean; // notifications aren't blocked for Pebbles
  unrestricted: boolean; // Android won't put Pebbles to sleep
  lastEvent?: string | null; // the last time your car was seen, and what Pebbles did
  lastEventAt?: number;
}
export interface PairedDevice {
  address: string;
  name: string;
}

interface CarPlugin {
  status(): Promise<CarStatus>;
  askPermissions(): Promise<CarStatus>;
  pairedDevices(): Promise<{ devices: PairedDevice[] }>;
  configure(o: { enabled?: boolean; auto?: boolean; devices?: string[]; loggedAt?: number }): Promise<void>;
  openAppSettings(): Promise<void>;
  test(): Promise<{ sent: boolean }>;
  takeAction(): Promise<{ action: string | null }>;
  addListener(event: 'action', fn: (e: { action: string | null }) => void): Promise<{ remove: () => void }>;
}

const Native = registerPlugin<CarPlugin>('PebblesCar');
export const carSupported = platformKind === 'android';
export const car = Native;

/** Tapping the reminder opens the app: call `open` with what to do (once at start, and whenever it comes in). */
export function onCarAction(open: (action: string) => void): () => void {
  if (!carSupported) return () => {};
  let off: (() => void) | null = null;
  void Native.takeAction()
    .then((r) => r.action && open(r.action))
    .catch(() => {});
  void Native.addListener('action', (e) => {
    if (e.action) {
      open(e.action);
      void Native.takeAction().catch(() => {});
    }
  })
    .then((h) => (off = h.remove))
    .catch(() => {});
  return () => off?.();
}

/** Keep the reminder quiet right after you've logged. */
export function syncCarLog(loggedAt: number | null): void {
  if (!carSupported) return;
  void Native.configure({ loggedAt: loggedAt ?? 0 }).catch(() => {});
}
