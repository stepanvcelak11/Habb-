import { createClient, type RealtimePostgresChangesPayload, type SupabaseClient } from '@supabase/supabase-js';
import { type Backend, KEYS, RetryLater } from './backend';
import { addDays, today } from './dates';
import type { Message, Pair, Profile, TableName } from './types';

type Err = { message: string; code?: string } | null;
type Result<T> = { data: T; error: Err; status?: number };

function unwrap<T>(r: Result<T>): NonNullable<T> {
  if (r.error) {
    const s = r.status ?? 0;
    if (s === 0 || s === 401 || s === 429 || s >= 500) throw new RetryLater(r.error.message);
    throw Object.assign(new Error(r.error.message), { code: r.error.code });
  }
  return r.data as NonNullable<T>;
}

const MESSAGE = '*, media:message_media(*), reactions:message_reactions(user_id, emoji)';
const toMessage = (m: Message): Message => ({ ...m, media: [...m.media].sort((a, b) =>
  (a as unknown as { position: number }).position - (b as unknown as { position: number }).position) });

export function supabaseBackend(url: string, key: string, pushKey: string | null): Backend {
  const sb: SupabaseClient = createClient(url, key);
  let userId = '', pairId = '';
  const urls = new Map<string, { url: string; until: number }>();

  // Supabase vrací nejvýš 1000 řádků na dotaz → stránkovat, jinak by část historie tiše chyběla.
  async function all<T>(table: TableName, since?: string): Promise<T[]> {
    const out: T[] = [];
    for (let from = 0; ; from += 1000) {
      let q = sb.from(table).select('*');
      if (since) q = q.gte('day', since);
      for (const k of KEYS[table]) q = q.order(k);
      const page = unwrap(await q.range(from, from + 999)) as T[];
      out.push(...page);
      if (page.length < 1000) return out;
    }
  }

  return {
    demo: false,
    pushKey,
    onAuth(cb) {
      let recovery = false;
      const { data } = sb.auth.onAuthStateChange((event, session) => {
        if (event === 'PASSWORD_RECOVERY') recovery = true;
        if (event === 'USER_UPDATED') recovery = false;
        if (event === 'TOKEN_REFRESHED') return;
        userId = session?.user.id ?? '';
        // Volat Supabase přímo uvnitř callbacku může zablokovat auth zámek → odložit.
        setTimeout(() => cb({ userId: userId || null, recovery }), 0);
      });
      return () => data.subscription.unsubscribe();
    },
    async signIn(email, password) { authCheck((await sb.auth.signInWithPassword({ email, password })).error); },
    async signUp(email, password, display_name) {
      const { data, error } = await sb.auth.signUp({ email, password, options: { data: { display_name }, emailRedirectTo: location.origin } });
      authCheck(error);
      return !!data.session;
    },
    async signOut() { urls.clear(); await sb.auth.signOut({ scope: 'local' }); },
    async requestReset(email) { authCheck((await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin })).error); },
    async setPassword(password) { authCheck((await sb.auth.updateUser({ password })).error); },
    async createPair() { unwrap(await sb.rpc('create_pair')); },
    async joinPair(p_code) { unwrap(await sb.rpc('join_pair', { p_code })); },
    async updateProfile(patch) { unwrap(await sb.from('profiles').update(patch).eq('id', userId).select()); },
    async setBackdateDays(freeze_backdate_days) { unwrap(await sb.from('pairs').update({ freeze_backdate_days }).eq('id', pairId).select()); },

    async load() {
      const since = addDays(today(), -400);
      const [profiles, pairs, members, habits, habit_logs, day_checkins, freezes, challenges, challenge_logs, day_comments] = await Promise.all([
        sb.from('profiles').select('id, display_name, timezone').then(unwrap) as PromiseLike<Profile[]>,
        sb.from('pairs').select('id, invite_code, freeze_backdate_days').then(unwrap) as PromiseLike<Pair[]>,
        sb.from('pair_members').select('user_id, last_read_seq').then(unwrap) as PromiseLike<{ user_id: string; last_read_seq: number }[]>,
        all<never>('habits'), all<never>('habit_logs', since), all<never>('day_checkins', since), all<never>('freezes'),
        all<never>('challenges'), all<never>('challenge_logs'), all<never>('day_comments', since),
      ]);
      const me = profiles.find((p) => p.id === userId);
      if (!me) throw new RetryLater('profile');
      pairId = pairs[0]?.id ?? '';
      const read = (mine: boolean) => members.find((m) => (m.user_id === userId) === mine)?.last_read_seq ?? 0;
      const unread = await sb.from('messages').select('id', { count: 'exact', head: true }).neq('sender_id', userId).gt('seq', read(true));
      return {
        me, partner: profiles.find((p) => p.id !== userId) ?? null, pair: pairs[0] ?? null,
        partnerReadSeq: read(false), myReadSeq: read(true), unread: unread.count ?? 0,
        habits, habit_logs, day_checkins, freezes, challenges, challenge_logs, day_comments,
      };
    },

    subscribe(l) {
      type P = RealtimePostgresChangesPayload<Record<string, unknown>>;
      const ch = sb.channel(`pair-${pairId}`);
      const on = (table: string, cb: (p: P) => void) => ch.on('postgres_changes', { event: '*', schema: 'public', table }, cb);
      for (const table of Object.keys(KEYS) as TableName[])
        on(table, (p) => (p.eventType === 'DELETE' ? l.row(table, 'delete', p.old) : l.row(table, 'put', p.new)));
      on('messages', (p) => (p.eventType === 'DELETE' ? l.messageGone(p.old.id as string) : l.message(p.new.id as string)));
      on('message_reactions', (p) => l.message((p.eventType === 'DELETE' ? p.old : p.new).message_id as string));
      for (const t of ['profiles', 'pairs', 'pair_members']) on(t, () => l.reload());
      // Odběr začne platit až tímhle potvrzením (i po každém znovupřipojení). Co se změnilo mezi načtením a teď, se musí dočíst.
      ch.on('system', {}, (p: { extension?: string; status?: string }) => { if (p.extension === 'postgres_changes' && p.status === 'ok') l.reload(); });
      ch.subscribe();
      return () => { void sb.removeChannel(ch); };
    },

    async apply(op) {
      const dup = (r: Result<unknown>) => { if (r.error?.code !== '23505') unwrap(r); }; // už tam je = předchozí pokus prošel
      switch (op.t) {
        case 'insert': return dup(await sb.from(op.table).insert(op.row));
        case 'upsert': unwrap(await sb.from(op.table).upsert(op.row, { onConflict: KEYS[op.table].join(',') }) as Result<unknown>); return;
        case 'update': unwrap(await sb.from(op.table).update(op.patch).match(op.key) as Result<unknown>); return;
        case 'delete': unwrap(await sb.from(op.table).delete().match(op.key) as Result<unknown>); return;
        case 'react': {
          const row = { message_id: op.message, user_id: userId, emoji: op.emoji };
          if (op.on) return dup(await sb.from('message_reactions').insert(row));
          unwrap(await sb.from('message_reactions').delete().match(row) as Result<unknown>); return;
        }
        case 'send': {
          unwrap(await sb.rpc('send_message', { p_id: op.id, p_body: op.body, p_kind: op.kind, p_card: op.card, p_media: op.media }) as Result<unknown>);
          const { data } = await sb.auth.getSession();
          // Notifikace je jen bonus: když selže, zpráva už doručená je.
          if (pushKey && data.session) void fetch('/api/push', {
            method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session.access_token}` },
            body: JSON.stringify({ messageId: op.id }), keepalive: true,
          }).catch(() => {});
        }
      }
    },

    async messages({ before, after, limit }) {
      let q = sb.from('messages').select(MESSAGE).limit(limit);
      if (before !== undefined) q = q.lt('seq', before);
      if (after !== undefined) q = q.gt('seq', after).order('seq'); else q = q.order('seq', { ascending: false });
      const rows = (unwrap(await q) as unknown as Message[]).map(toMessage);
      return after !== undefined ? rows : rows.reverse();
    },
    async message(id) {
      const m = await sb.from('messages').select(MESSAGE).eq('id', id).maybeSingle();
      if (m.error) unwrap(m);
      return m.data ? toMessage(m.data as unknown as Message) : null;
    },
    async search(p_query) { return unwrap(await sb.rpc('search_messages', { p_query })) as never; },
    async markRead(p_seq) { unwrap(await sb.rpc('mark_read', { p_seq }) as Result<unknown>); },
    async deleteMessage(m) {
      unwrap(await sb.from('messages').delete().eq('id', m.id) as Result<unknown>);
      const paths = m.media.flatMap((x) => (x.thumb_path ? [x.path, x.thumb_path] : [x.path]));
      if (paths.length) await sb.storage.from('chat-media').remove(paths);
    },
    async upload(file, ext) {
      const path = `${pairId}/${crypto.randomUUID()}.${ext}`;
      const { error } = await sb.storage.from('chat-media').upload(path, file, { contentType: file.type, cacheControl: '31536000' });
      if (error) throw new Error(error.message);
      return path;
    },
    async mediaUrls(paths) {
      const now = Date.now();
      const missing = paths.filter((p) => (urls.get(p)?.until ?? 0) < now);
      if (missing.length) {
        const { data } = await sb.storage.from('chat-media').createSignedUrls(missing, 6 * 3600);
        for (const d of data ?? []) if (d.path && d.signedUrl) urls.set(d.path, { url: d.signedUrl, until: now + 5 * 3600_000 });
      }
      return Object.fromEntries(paths.flatMap((p) => { const u = urls.get(p); return u ? [[p, u.url]] : []; }));
    },
    async savePush(s) {
      unwrap(await sb.rpc('save_push_subscription', { p_endpoint: s.endpoint, p_p256dh: s.keys?.p256dh, p_auth: s.keys?.auth }) as Result<unknown>);
    },
    async dropPush(endpoint) { await sb.from('push_subscriptions').delete().eq('endpoint', endpoint); },
  };
}

function authCheck(e: { message: string; status?: number; code?: string } | null) {
  if (!e) return;
  if (!e.status || e.status >= 500) throw new RetryLater(e.message);
  throw Object.assign(new Error(e.message), { code: e.code });
}
