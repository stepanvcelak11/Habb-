'use client';
import { Copy, Share } from 'lucide-react';
import { useEffect, useState } from 'react';
import { errorText } from '@/lib/errors';
import { disablePush, enablePush, isIOS, isStandalone, type PushState, pushState } from '@/lib/push';
import { store } from '@/lib/storage';
import { backend, refresh, signOut, toast, useApp } from '@/lib/store';
import { Guide } from './Guide';
import { useData } from './hooks';
import { Button, ConfirmButton, Field, Segmented, Sheet } from './ui';

type Theme = 'system' | 'light' | 'dark';
export function applyTheme(t: Theme) {
  document.documentElement.dataset.theme = t === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : t;
}
/** Chrome/Android nabídne instalaci událostí; musí se zachytit hned po startu. */
type InstallEvent = Event & { prompt(): Promise<void> };
let installEvent: InstallEvent | null = null;
if (typeof window !== 'undefined') window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e as InstallEvent; });

const PUSH: Record<PushState, string> = {
  on: 'Zprávy a pingy ti chodí na tohle zařízení.', off: 'Ať ti neuteče záchranný ping.', denied: 'Notifikace jsou pro Habb zakázané v nastavení telefonu nebo prohlížeče.',
  'needs-install': 'Na iPhonu fungují až po přidání Habb na plochu.', unavailable: backend.demo ? 'V ukázce notifikace nejsou.' : 'Tenhle prohlížeč notifikace neumí, nebo ještě nejsou na serveru nastavené.',
};

export function SettingsSheet({ onClose }: { onClose: () => void }) {
  const { queued } = useApp();
  const { snap, me, partner } = useData();
  const [name, setName] = useState(me.display_name);
  const [theme, setTheme] = useState<Theme>(store.get<Theme>('habb:theme') ?? 'system');
  const [push, setPush] = useState<PushState | null>(null);
  const [guide, setGuide] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { pushState().then(setPush, () => setPush('unavailable')); }, []);
  const attempt = async (fn: () => Promise<unknown>) => { setBusy(true); try { await fn(); } catch (e) { toast(errorText(e), true); } finally { setBusy(false); } };
  const link = `${location.origin}/?kod=${snap.pair?.invite_code}`;
  if (guide) return <Guide onClose={() => setGuide(false)} />;
  const h3 = 'mt-7 mb-2 font-bold';
  return (
    <Sheet title="Nastavení" onClose={onClose}>
      {!partner && snap.pair?.invite_code && (
        <section className="rounded-2xl bg-partner-soft p-4"><h3 className="font-bold">Pozvi parťáka</h3><p className="my-2 text-center text-3xl font-bold tracking-[.18em]">{snap.pair.invite_code}</p>
          <div className="flex gap-2"><Button className="flex-1" onClick={() => {
            const text = `Pojď se mnou do Habb. Kód dvojice: ${snap.pair!.invite_code}`;
            if (navigator.share) navigator.share({ text, url: link }).catch(() => {}); else navigator.clipboard.writeText(`${text} ${link}`).then(() => toast('Pozvánka je zkopírovaná.'), () => toast('Kopírování tu nefunguje.', true));
          }}>{'share' in navigator ? <Share size={19} /> : <Copy size={19} />}Poslat pozvánku</Button></div></section>)}
      <Button tone="soft" className="mt-3 w-full" onClick={() => setGuide(true)}>Jak Habb funguje</Button>
      <Field label="Moje jméno"><span className="flex gap-2"><input className="field-input min-w-0 flex-1" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        {name.trim() && name.trim() !== me.display_name && <Button disabled={busy} onClick={() => attempt(async () => { await backend.updateProfile({ display_name: name.trim() }); await refresh(); })}>Uložit</Button>}</span></Field>

      <h3 className={h3}>Notifikace</h3><p className="mb-2 text-[15px] text-muted">{push && PUSH[push]}</p>
      {push === 'off' && <Button disabled={busy} className="w-full" onClick={() => attempt(async () => setPush(await enablePush()))}>Zapnout notifikace</Button>}
      {push === 'on' && <Button tone="soft" disabled={busy} className="w-full" onClick={() => attempt(async () => { await disablePush(); setPush('off'); })}>Vypnout na tomhle zařízení</Button>}

      <h3 className={h3}>Vzhled</h3>
      <Segmented label="Vzhled" value={theme} onChange={(t) => { setTheme(t); store.set('habb:theme', t); applyTheme(t); }} options={[['system', 'Podle systému'], ['light', 'Světlý'], ['dark', 'Tmavý']]} />

      <h3 className={h3}>Freeze zpětně</h3><p className="mb-2 text-[15px] text-muted">Pravidlo platí pro vás oba. Kratší lhůta znamená méně pokušení.</p>
      <Segmented label="Freeze zpětně" value={String(snap.pair?.freeze_backdate_days ?? 7)} onChange={(v) => void attempt(async () => { await backend.setBackdateDays(Number(v)); await refresh(); })} options={[['0', 'Vůbec'], ['3', '3 dny'], ['7', '7 dní'], ['14', '14 dní']]} />

      {!isStandalone() && !backend.demo && <><h3 className={h3}>Přidat na plochu</h3>
        {installEvent ? <Button tone="soft" className="w-full" onClick={() => void installEvent!.prompt().then(() => { installEvent = null; })}>Nainstalovat Habb</Button>
          : <p className="text-[15px] text-muted">{isIOS() ? 'V Safari klepni na Sdílet a zvol Přidat na plochu.' : 'V nabídce prohlížeče zvol Nainstalovat aplikaci nebo Přidat na plochu.'}</p>}</>}
      {!backend.demo && <ConfirmButton className="mt-6 w-full" label="Odhlásit se" confirm={queued ? `Neodeslané změny (${queued}) se ztratí. Odhlásit?` : 'Opravdu odhlásit?'} onConfirm={() => void signOut()} />}
    </Sheet>
  );
}
