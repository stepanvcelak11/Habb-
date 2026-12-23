import { backend } from './store';

export type PushState = 'unavailable' | 'needs-install' | 'off' | 'denied' | 'on';
export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export async function pushState(): Promise<PushState> {
  if (!backend.pushKey) return 'unavailable';
  if (!('PushManager' in window) || !('serviceWorker' in navigator)) return isIOS() && !isStandalone() ? 'needs-install' : 'unavailable';
  if (Notification.permission === 'denied') return 'denied';
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

const bytes = (b64: string) => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export async function enablePush(): Promise<PushState> {
  if ((await Notification.requestPermission()) !== 'granted') return 'denied';
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription())
    ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(backend.pushKey!) }));
  await backend.savePush(sub.toJSON());
  return 'on';
}
export async function disablePush() {
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (sub) { await backend.dropPush(sub.endpoint); await sub.unsubscribe(); }
}
