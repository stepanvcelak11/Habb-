import { useSyncExternalStore } from 'react';
import { applyLocal, type Backend, type Op, patchRow, RetryLater } from './backend';
import { demoBackend } from './demo-backend';
import { errorText } from './errors';
import { store as disk } from './storage';
import { supabaseBackend } from './supabase-backend';
import type { Card, Media, Message, Snapshot } from './types';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
export const backend: Backend = url && key ? supabaseBackend(url, key, process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || null) : demoBackend();

export interface Chat { messages: Message[]; hasOlder: boolean; hasNewer: boolean; ready: boolean }
export interface State {
  phase: 'loading' | 'auth' | 'recovery' | 'ready' | 'error';
  snap: Snapshot | null;     // server + ještě neodeslané změny
  chat: Chat;
  quote: Card | null;        // poznámka druhého, na kterou se právě odpovídá v chatu
  queued: number;
  online: boolean;
  toast: { text: string; bad: boolean; id: number } | null;
}
const emptyChat: Chat = { messages: [], hasOlder: true, hasNewer: false, ready: false };
let state: State = { phase: 'loading', snap: null, chat: emptyChat, quote: null, queued: 0, online: true, toast: null };
const subs = new Set<() => void>();
const set = (p: Partial<State>) => { state = { ...state, ...p }; subs.forEach((f) => f()); };
const listen = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useApp = () => useSyncExternalStore(listen, () => state, () => state);
export const getState = () => state;

export const setQuote = (quote: Card | null) => set({ quote });

let toastTimer: ReturnType<typeof setTimeout>;
export function toast(text: string, bad = false) {
  clearTimeout(toastTimer);
  set({ toast: { text, bad, id: Date.now() } });
  toastTimer = setTimeout(() => set({ toast: null }), bad ? 6000 : 3000);
}

// ───────────── Offline fronta ─────────────
// `server` je poslední známý stav serveru; obrazovka = server + fronta. Díky tomu se odmítnutá změna sama vrátí zpět.

let user: string | null = null;
let server: Snapshot | null = null;
let queue: Op[] = [];
let flushing = false;
let retry: ReturnType<typeof setTimeout> | undefined;
let saveTimer: ReturnType<typeof setTimeout> | undefined;

function render() { set({ snap: server && queue.reduce(applyLocal, server), queued: queue.length }); }
function persistQueue() { if (!backend.demo && user) disk.set(`habb:queue:${user}`, queue); }
function persistCache() {
  if (backend.demo || !user) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (user) disk.set(`habb:cache:${user}`, { server, messages: state.chat.hasNewer ? [] : state.chat.messages.filter((m) => !m.pending).slice(-60) });
  }, 500);
}

export function dispatch(op: Op) {
  queue.push(op);
  persistQueue();
  render();
  void flush();
}

export async function flush() {
  if (flushing || !user) return;
  flushing = true;
  clearTimeout(retry);
  const forUser = user;
  try {
    while (queue.length && user === forUser) {
      const op = queue[0];
      try {
        await backend.apply(op);
        if (user !== forUser) return;
        if (server) server = applyLocal(server, op);
        if (op.t === 'send') await onMessage(op.id); // vyměnit čekající bublinu za skutečnou bez probliknutí
      } catch (e) {
        if (e instanceof RetryLater) { retry = setTimeout(() => void flush(), 10_000); return; }
        toast(errorText(e), true);
        if (op.t === 'send') dropMessage(op.id);
      }
      queue.shift();
      persistQueue();
      render();
    }
    persistCache();
  } finally { flushing = false; }
}

// ───────────── Načítání a realtime ─────────────

let loading: Promise<void> | null = null;
let stale = false; // během načítání přišla změna, kterou už rozběhnutý dotaz nemusí obsahovat
export function reload(): Promise<void> {
  if (loading) { stale = true; return loading; }
  return (loading = (async () => {
    const forUser = user;
    try {
      let s: Snapshot;
      do { stale = false; s = await backend.load(); if (user !== forUser) return; } while (stale);
      server = s;
      set({ phase: state.phase === 'recovery' ? 'recovery' : 'ready', online: true });
      render();
      persistCache();
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (!backend.demo && tz && tz !== s.me.timezone) void backend.updateProfile({ timezone: tz }).catch(() => {});
    } catch (e) {
      if (user !== forUser) return;
      set({ online: false });
      if (!server) set({ phase: 'error' });
      if (!(e instanceof RetryLater)) toast(errorText(e), true);
    } finally { loading = null; }
    if (user && user !== forUser) return reload(); // mezitím se přihlásil někdo jiný
  })());
}

let unsubscribe: (() => void) | null = null;
let subscribedPair: string | null = null;
function connect() {
  const pair = server?.pair?.id ?? null;
  if (pair === subscribedPair) return;
  unsubscribe?.();
  subscribedPair = pair;
  unsubscribe = pair ? backend.subscribe({
    row(table, type, row) { if (loading) stale = true; if (server) { server = patchRow(server, table, type, row); render(); persistCache(); } },
    message: (id) => void onMessage(id),
    messageGone: dropMessage,
    reload: () => void refresh(),
  }) : null;
}

/** Po návratu do appky / obnovení spojení dožene vše, co mezitím uteklo. */
export async function refresh() {
  if (!user) return;
  await reload();
  connect();
  void flush();
  if (state.chat.ready && !state.chat.hasNewer) await openLatest().catch(() => {});
}

export function start(): () => void {
  const off = backend.onAuth(({ userId, recovery }) => {
    if (userId === user && state.phase !== 'loading') {
      if (recovery) set({ phase: 'recovery' });
      else if (state.phase === 'recovery') set({ phase: 'ready' });
      return;
    }
    user = userId;
    server = null; queue = [];
    unsubscribe?.(); unsubscribe = null; subscribedPair = null;
    if (!userId) { set({ phase: 'auth', snap: null, chat: emptyChat, quote: null, queued: 0 }); return; }
    if (!backend.demo) {
      queue = disk.get<Op[]>(`habb:queue:${userId}`) ?? [];
      const c = disk.get<{ server: Snapshot; messages: Message[] }>(`habb:cache:${userId}`);
      if (c?.server) { server = { ...c.server, day_comments: c.server.day_comments ?? [] }; set({ phase: 'ready', chat: { ...emptyChat, messages: c.messages } }); render(); }
    }
    if (recovery) set({ phase: 'recovery' });
    void refresh();
  });
  const wake = () => { if (document.visibilityState === 'visible') void refresh(); };
  const online = () => { set({ online: true }); void refresh(); };
  const offline = () => set({ online: false });
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('online', online);
  window.addEventListener('offline', offline);
  if (!navigator.onLine) offline();
  return () => {
    off(); unsubscribe?.(); unsubscribe = null; subscribedPair = null; user = null;
    document.removeEventListener('visibilitychange', wake);
    window.removeEventListener('online', online);
    window.removeEventListener('offline', offline);
  };
}

export async function signOut() {
  const u = user;
  try {
    const sub = await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription();
    if (sub) { await backend.dropPush(sub.endpoint); await sub.unsubscribe(); }
  } catch { /* odhlášení nesmí viset na notifikacích */ }
  await backend.signOut();
  clearTimeout(saveTimer);
  if (u) { disk.del(`habb:cache:${u}`); disk.del(`habb:queue:${u}`); }
}

// ───────────── Chat ─────────────

const PAGE = 40;
const setChat = (p: Partial<Chat>) => { set({ chat: { ...state.chat, ...p } }); persistCache(); };

function merge(...lists: Message[][]): Message[] {
  const by = new Map<string, Message>();
  for (const l of lists) for (const m of l) by.set(m.id, m);
  return [...by.values()].sort((a, b) => a.seq - b.seq);
}
/** Neodeslané zprávy z fronty, ať je po restartu appky pořád vidět, že čekají. */
export function pendingMessages(): Message[] {
  return queue.flatMap((o, i) => (o.t === 'send' ? [{
    id: o.id, seq: Number.MAX_SAFE_INTEGER - queue.length + i, sender_id: user!, kind: o.kind, body: o.body, card: o.card,
    created_at: o.at, media: o.media, reactions: [], pending: true }] : []));
}

let epoch = 0; // skok jinam v historii zneplatní rozběhnuté stránkování
export async function openLatest() {
  const e = ++epoch;
  const page = await backend.messages({ limit: PAGE });
  if (e !== epoch) return;
  // Navazuje nová stránka na to, co už máme? Pokud ano, neztrácej načtenou historii.
  const old = state.chat.hasNewer ? [] : state.chat.messages;
  const joined = old.length > 0 && page.length > 0 && old[old.length - 1].seq >= page[0].seq;
  const kept = joined ? old.filter((m) => m.seq < page[0].seq) : [];
  setChat({ messages: merge(kept, page), hasOlder: kept.length ? state.chat.hasOlder : page.length === PAGE, hasNewer: false, ready: true });
}
export async function loadOlder() {
  const { messages, hasOlder } = state.chat;
  if (!hasOlder || !messages.length) return;
  const e = epoch;
  const page = await backend.messages({ before: messages[0].seq, limit: PAGE });
  if (e === epoch) setChat({ messages: merge(page, state.chat.messages), hasOlder: page.length === PAGE });
}
export async function loadNewer() {
  const { messages, hasNewer } = state.chat;
  if (!hasNewer || !messages.length) return;
  const e = epoch;
  const page = await backend.messages({ after: messages[messages.length - 1].seq, limit: PAGE });
  if (e === epoch) setChat({ messages: merge(state.chat.messages, page), hasNewer: page.length === PAGE });
}
export async function jumpTo(seq: number) {
  if (state.chat.messages.some((m) => m.seq === seq)) return;
  const e = ++epoch;
  const [a, b] = await Promise.all([backend.messages({ before: seq + 1, limit: PAGE / 2 }), backend.messages({ after: seq, limit: PAGE / 2 })]);
  if (e === epoch) setChat({ messages: merge(a, b), hasOlder: a.length === PAGE / 2, hasNewer: b.length === PAGE / 2, ready: true });
}

async function onMessage(id: string) {
  const m = await backend.message(id).catch(() => null);
  if (!m) return;
  const { messages, hasNewer } = state.chat;
  const known = messages.some((x) => x.id === id);
  if (known || (!hasNewer && m.seq > (messages.at(-1)?.seq ?? 0))) setChat({ messages: merge(messages, [m]) });
  if (server && !known && m.sender_id !== user && m.seq > server.myReadSeq && m.seq > lastCounted) {
    lastCounted = m.seq;
    server = { ...server, unread: server.unread + 1 };
    render();
  }
}
let lastCounted = 0; // reakce na zprávu mimo načtené okno nesmí zvýšit počet nepřečtených
function dropMessage(id: string) { setChat({ messages: state.chat.messages.filter((m) => m.id !== id) }); }

export function markRead() {
  const last = state.chat.hasNewer ? undefined : state.chat.messages.at(-1);
  if (!last || !server || (last.seq <= server.myReadSeq && !server.unread)) return;
  server = { ...server, myReadSeq: Math.max(last.seq, server.myReadSeq), unread: 0 };
  render();
  void backend.markRead(last.seq).catch(() => {});
}

export function send(o: { body?: string; kind?: Message['kind']; card?: Message['card']; media?: Media[] }) {
  if (state.chat.hasNewer) void openLatest().catch(() => {});
  dispatch({ t: 'send', id: crypto.randomUUID(), kind: o.kind ?? 'text', body: o.body ?? '', card: o.card ?? null, media: o.media ?? [], at: new Date().toISOString() });
}
export function react(m: Message, emoji: string) {
  const mine = (r: Message['reactions'][0]) => r.user_id === user && r.emoji === emoji;
  const on = !m.reactions.some(mine);
  setChat({ messages: state.chat.messages.map((x) => (x.id !== m.id ? x : { ...x, reactions: on ? [...x.reactions, { user_id: user!, emoji }] : x.reactions.filter((r) => !mine(r)) })) });
  dispatch({ t: 'react', message: m.id, emoji, on });
}
export async function removeMessage(m: Message) {
  try { await backend.deleteMessage(m); dropMessage(m.id); } catch (e) { toast(errorText(e), true); }
}
