// The car reminder (Android only): a notification when your phone connects to your car or Android Auto starts.
import { registerPlugin } from '@capacitor/core';
import { platformKind } from './index';

export interface CarStatus {
  enabled: boolean;
  auto: boolean; // also when Android Auto starts
  devices: string[]; // Bluetooth addresses of your car(s)
  bluetooth: boolean; // Nearby devices permission
  notifications: boolean; // notification permission
  autoAccess: boolean; // Notification Access on (needed to notice Android Auto)
}
export interface PairedDevice {
  address: string;
  name: string;
}

interface CarPlugin {
  status(): Promise<CarStatus>;
  askPermissions(): Promise<CarStatus>;
  pairedDevices(): Promise<{ devices: PairedDevice[] }>;
  configure(o: { enabled?: boolean; auto?: boolean; devices?: string[]; loggedDay?: string; note?: string }): Promise<void>;
  openAutoAccess(): Promise<void>;
  test(): Promise<void>;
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

/** Keep the reminder quiet on days you've already logged, and mention a gas charge waiting to be logged. */
export function syncCarDay(loggedDay: string | null, note: string): void {
  if (!carSupported) return;
  void Native.configure({ loggedDay: loggedDay ?? '', note }).catch(() => {});
}
