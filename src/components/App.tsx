'use client';
import { ChartNoAxesColumn, CloudOff, ListChecks, MessageCircle, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';
import { plural } from '@/lib/format';
import { backend, refresh, start, useApp } from '@/lib/store';
import { store } from '@/lib/storage';
import { Auth, NewPassword, Pairing } from './Auth';
import { Chat } from './Chat';
import { Manage } from './Manage';
import { applyTheme, SettingsSheet } from './SettingsSheet';
import { Stats } from './Stats';
import { Today } from './Today';
import { Button, cx } from './ui';

const TABS = [['dnes', 'Dnes', Sun], ['chat', 'Chat', MessageCircle], ['statistiky', 'Statistiky', ChartNoAxesColumn], ['vyzvy', 'Cíle', ListChecks]] as const;
type Tab = (typeof TABS)[number][0];
const fromUrl = (search: string): Tab => { const t = new URLSearchParams(search).get('tab'); return TABS.find((x) => x[0] === t)?.[0] ?? 'dnes'; };

export function App() {
  const { phase, snap, queued, online, toast, quote } = useApp();
  const [tab, setTab] = useState<Tab>('dnes');
  const [settings, setSettings] = useState(false);
  useEffect(() => {
    setTab(fromUrl(location.search));
    const pop = () => setTab(fromUrl(location.search));
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const theme = () => applyTheme(store.get('habb:theme') ?? 'system');
    const sw = (e: MessageEvent) => { if (e.data?.open) setTab(fromUrl(new URL(e.data.open, location.origin).search)); };
    window.addEventListener('popstate', pop);
    dark.addEventListener('change', theme);
    navigator.serviceWorker?.addEventListener('message', sw);
    if (process.env.NODE_ENV === 'production' && !process.env.NEXT_PUBLIC_STATIC_PREVIEW) navigator.serviceWorker?.register('/sw.js').catch(() => {});
    const stop = start();
    return () => { stop(); window.removeEventListener('popstate', pop); dark.removeEventListener('change', theme); navigator.serviceWorker?.removeEventListener('message', sw); };
  }, []);
  const unread = snap?.unread ?? 0;
  useEffect(() => { const n = navigator as Navigator & { setAppBadge?(n: number): Promise<void> }; n.setAppBadge?.(unread).catch(() => {}); }, [unread]);
  const go = (t: string) => {
    if (t === tab) return;
    setTab(t as Tab);
    if (!process.env.NEXT_PUBLIC_STATIC_PREVIEW) history.pushState(null, '', t === 'dnes' ? '/' : `/?tab=${t}`);
  };

  useEffect(() => { if (quote) go('chat'); }, [quote]); // eslint-disable-line

  if (phase === 'auth') return <><Auth /><Toast toast={toast} /></>;
  if (phase === 'recovery') return <><NewPassword /><Toast toast={toast} /></>;
  if (phase === 'error') return <div className="grid h-full place-content-center gap-4 p-6 text-center text-on-field"><p>Nejde se spojit se serverem.</p><Button tone="soft" onClick={() => void refresh()}>Zkusit znovu</Button></div>;
  if (!snap) return <div className="grid h-full place-items-center" role="status"><span className="sr-only">Načítám</span><span className="flex animate-pulse" aria-hidden><i className="size-14 rounded-full bg-[#35b88d]" /><i className="-ml-5 size-14 rounded-full bg-[#ee8a4c] mix-blend-screen" /></span></div>;
  if (!snap.pair) return <><Pairing /><Toast toast={toast} /></>;
  return (
    <div className="flex h-full flex-col md:flex-row-reverse">
      <main className="relative min-h-0 min-w-0 flex-1">
        {tab === 'dnes' && <Today openSettings={() => setSettings(true)} />}
        {tab === 'chat' && <Chat />}
        {tab === 'statistiky' && <Stats />}
        {tab === 'vyzvy' && <Manage />}
      </main>
      {(!online || queued > 0 || backend.demo) && (
        <p role="status" className="flex items-center justify-center gap-2 bg-field-2 px-3 py-1 text-center text-[13px] text-on-field md:fixed md:bottom-0 md:left-0 md:z-1 md:w-52 md:py-3">
          {backend.demo && online ? 'Ukázka s vymyšlenými daty' : <><CloudOff size={15} />{queued ? `${queued} ${plural(queued, 'změna čeká', 'změny čekají', 'změn čeká')} na odeslání` : 'Offline, plnit návyky můžeš dál'}</>}</p>)}
      <nav aria-label="Hlavní" className="border-t border-line bg-bg pb-[env(safe-area-inset-bottom)] md:w-52 md:border-t-0 md:border-r md:pt-6">
        <ul className="mx-auto flex max-w-lg md:flex-col md:gap-1 md:px-3">{TABS.map(([id, label, Icon]) => (
          <li key={id} className="flex-1"><button type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => go(id)}
            className={cx('relative flex h-15 w-full flex-col items-center justify-center gap-0.5 text-[13px] font-semibold md:h-12 md:flex-row md:justify-start md:gap-3 md:rounded-xl md:px-3 md:text-base', tab === id ? 'text-ink md:bg-surface' : 'text-muted')}>
            <span className={cx('relative grid h-7 w-13 place-items-center rounded-full md:w-7', tab === id && 'bg-me-soft text-me md:bg-transparent')}><Icon size={22} strokeWidth={tab === id ? 2.4 : 2} />
              {id === 'chat' && unread > 0 && <span className="absolute -top-1 right-1 min-w-5 rounded-full bg-partner px-1 text-center text-[12px] leading-5 font-bold text-[#1d0c03] md:-right-3">{unread > 99 ? '99+' : unread}</span>}</span>
            {label}{id === 'chat' && unread > 0 && <span className="sr-only">, nepřečtené</span>}</button></li>))}</ul>
      </nav>
      {settings && <SettingsSheet onClose={() => setSettings(false)} />}
      <Toast toast={toast} />
    </div>
  );
}

function Toast({ toast }: { toast: { text: string; bad: boolean; id: number } | null }) {
  return <div role="status" className="pointer-events-none fixed inset-x-4 top-[max(12px,env(safe-area-inset-top))] z-50 flex justify-center">
    {toast && <p key={toast.id} className={cx('rounded-2xl px-4 py-3 text-[15px] font-semibold shadow-lg', toast.bad ? 'bg-[#7d1f16] text-white' : 'bg-ink text-bg')}>{toast.text}</p>}</div>;
}
