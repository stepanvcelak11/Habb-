// Integrační test proti běžícímu Supabase (npm run test:db). Ověřuje hlavně to, že cizí člověk nic nevidí.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, test } from 'vitest';

const url = process.env.SUPABASE_URL!, key = process.env.SUPABASE_ANON_KEY!;
const run = Date.now();
const day = (offset: number) => {
  const d = new Date(); d.setDate(d.getDate() + offset);
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Prague' }).format(d);
};
async function user(name: string) {
  const c = createClient(url, key, { auth: { persistSession: false } });
  const { data, error } = await c.auth.signUp({ email: `${name}-${run}@example.com`, password: 'heslo-heslo', options: { data: { display_name: name } } });
  if (error) throw error;
  return { c, id: data.user!.id };
}
const ok = <T,>(r: { data: T; error: unknown }) => { expect(r.error).toBeNull(); return r.data; };
const denied = (r: { error: { message: string } | null }, m?: string) => { expect(r.error).not.toBeNull(); if (m) expect(r.error!.message).toContain(m); };

let a: { c: SupabaseClient; id: string }, b: typeof a, x: typeof a, pair: string, shared: string, solo: string;

beforeAll(async () => {
  [a, b, x] = await Promise.all([user('Ada'), user('Bob'), user('Cizinec')]);
  pair = ok(await a.c.rpc('create_pair')) as string;
  ok(await b.c.rpc('create_pair'));                       // omylem vlastní prázdná dvojice
  denied(await b.c.rpc('join_pair', { p_code: 'NEPLATNY' }), 'invalid_code');
  const { invite_code } = ok(await a.c.from('pairs').select().single()) as { invite_code: string };
  ok(await b.c.rpc('join_pair', { p_code: ` ${invite_code.slice(0, 4).toLowerCase()}-${invite_code.slice(4)} ` }));
  denied(await x.c.rpc('join_pair', { p_code: invite_code }), 'invalid_code');   // kód je jednorázový
  ok(await x.c.rpc('create_pair'));
  shared = (ok(await a.c.from('habits').insert({ title: 'Voda', mode: 'together', kind: 'count', target: 8, unit: 'sklenic', start_day: day(-10) }).select().single()) as { id: string }).id;
  solo = (ok(await a.c.from('habits').insert({ title: 'Čtení', mode: 'solo', kind: 'binary' }).select().single()) as { id: string }).id;
});

describe('dvojice a návyky', () => {
  test('parťák vidí obojí, cizinec nic', async () => {
    expect(ok(await b.c.from('habits').select())).toHaveLength(2);
    expect(ok(await b.c.from('profiles').select())).toHaveLength(2);
    for (const t of ['habits', 'habit_logs', 'messages', 'freezes', 'challenges', 'message_media'])
      expect(ok(await x.c.from(t).select())).toHaveLength(0);
    expect(ok(await x.c.from('profiles').select())).toHaveLength(1);
  });
  test('zápis jen za sebe a jen kam smím', async () => {
    const log = (c: SupabaseClient, habit_id: string, user_id: string) => c.from('habit_logs').upsert({ habit_id, user_id, day: day(0), value: 8, effort: 2 });
    ok(await log(a.c, shared, a.id)); ok(await log(b.c, shared, b.id)); ok(await log(a.c, solo, a.id));
    denied(await log(b.c, solo, b.id)); denied(await log(b.c, shared, a.id)); denied(await log(x.c, shared, x.id));
  });
  test('změna cíle nepřepíše historii', async () => {
    ok(await a.c.from('habits').update({ target: 10 }).eq('id', shared));
    ok(await a.c.from('habit_logs').upsert({ habit_id: shared, user_id: a.id, day: day(0), value: 9 }));
    const old = ok(await a.c.from('habit_logs').select().match({ habit_id: shared, user_id: a.id, day: day(0) }).single()) as { target: number; value: number };
    expect([old.target, old.value]).toEqual([8, 9]);
  });
});

describe('komentáře ke dni', () => {
  const say = (u: typeof a, o: object) => u.c.from('day_comments').insert({ day: day(0), body: 'Dneska ne', ...o }).select().single();
  const seen = async (u: typeof a, habit_id: string) => ok(await u.c.from('day_comments').select().eq('habit_id', habit_id))!.length;
  test('píšou oba, maže autor, cizinec nic', async () => {
    const mine = ok(await say(a, { habit_id: shared, day: day(-1) })) as { id: string }; ok(await say(b, { habit_id: shared })); ok(await say(b, { habit_id: solo }));
    denied(await say(x, { habit_id: shared })); denied(await say(a, { habit_id: shared, body: '  ' })); denied(await say(a, {})); denied(await say(a, { habit_id: shared, day: day(5) }));
    denied(await a.c.from('day_comments').insert({ habit_id: shared, user_id: b.id, day: day(0), body: 'za něj' }));
    expect([await seen(a, shared), await seen(b, shared), await seen(x, shared)]).toEqual([2, 2, 0]);
    await b.c.from('day_comments').delete().eq('id', mine.id); expect(await seen(a, shared)).toBe(2);
    ok(await a.c.from('day_comments').delete().eq('id', mine.id)); expect(await seen(a, shared)).toBe(1);
  });
  test('důvod s platností', async () => {
    const r = ok(await say(a, { habit_id: shared, until: day(3) })) as { id: string; until: string }; expect(r.until).toBe(day(3));
    expect((ok(await b.c.from('day_comments').select().eq('id', r.id).single()) as { until: string }).until).toBe(day(3));
    denied(await say(a, { habit_id: shared, until: day(-1) })); denied(await say(a, { habit_id: shared, until: day(90) }));
    ok(await a.c.from('day_comments').delete().eq('id', r.id));
  });
  test('u soukromého návyku je parťák nevidí ani nenapíše', async () => {
    const id = (ok(await a.c.from('habits').insert({ title: 'Tajné', mode: 'private', kind: 'binary' }).select().single()) as { id: string }).id;
    ok(await say(a, { habit_id: id })); denied(await say(b, { habit_id: id }));
    expect([await seen(a, id), await seen(b, id)]).toEqual([1, 0]);
    ok(await a.c.from('habits').update({ archived_at: new Date().toISOString() }).eq('id', id));
  });
});

describe('soukromé návyky', () => {
  test('parťák nevidí návyk, záznam ani jeho freeze, ani přes realtime', async () => {
    const seen: string[] = [];
    await new Promise<void>((res, rej) => {
      const ch = b.c.channel('soukromi');
      for (const table of ['habits', 'habit_logs', 'freezes', 'pairs'])
        ch.on('postgres_changes', { event: '*', schema: 'public', table }, (p) => seen.push(`${table} ${(p.new as { habit_id?: string; id?: string }).habit_id ?? (p.new as { id?: string }).id}`));
      ch.on('system', {}, (p: { status?: string }) => (p.status === 'ok' ? res() : rej(p))).subscribe();
    });
    const make = async (mode: string) => (ok(await a.c.from('habits').insert({ title: 'Tajné', mode, kind: 'binary' }).select().single()) as { id: string }).id;
    const count = async (u: typeof a, id: string) => Promise.all([['habits', 'id'], ['habit_logs', 'habit_id'], ['freezes', 'habit_id']]
      .map(async ([t, k]) => ok(await u.c.from(t).select().eq(k, id))!.length));
    const fill = async (id: string) => {
      ok(await a.c.from('habit_logs').upsert({ habit_id: id, user_id: a.id, day: day(0), value: 1, effort: 3 }));
      ok(await a.c.from('freezes').insert({ habit_id: id, start_day: day(40), end_day: day(41), reason: 'rest' }));
    };
    const id = await make('private'); await fill(id);
    expect(await count(a, id)).toEqual([1, 1, 1]); expect(await count(b, id)).toEqual([0, 0, 0]); expect(await count(x, id)).toEqual([0, 0, 0]);
    denied(await b.c.from('habit_logs').upsert({ habit_id: id, user_id: b.id, day: day(0), value: 1 }));
    await b.c.from('habits').update({ mode: 'together' }).eq('id', id); expect(await count(b, id)).toEqual([0, 0, 0]);

    const later = await make('solo'); await fill(later); expect(await count(b, later)).toEqual([1, 1, 1]);
    await expect.poll(() => seen, { timeout: 10000 }).toContain(`habits ${later}`);
    ok(await a.c.from('habits').update({ mode: 'private' }).eq('id', later)); expect(await count(b, later)).toEqual([0, 0, 0]);
    await expect.poll(() => seen, { timeout: 10000 }).toContain(`pairs ${pair}`);              // parťákova appka si načte stav bez něj
    expect(seen.filter((s) => s.endsWith(id))).toEqual([]);

    denied(await a.c.from('habits').update({ mode: 'private' }).eq('id', shared), 'shared_habit_private');
    denied(await b.c.from('habits').update({ mode: 'private' }).eq('id', shared));
    for (const h of [id, later]) { ok(await a.c.from('freezes').delete().eq('habit_id', h)); ok(await a.c.from('habits').update({ archived_at: new Date().toISOString() }).eq('id', h)); }
  }, 30000);
});

describe('freeze', () => {
  const freeze = (from: number, to: number) => a.c.from('freezes').insert({ start_day: day(from), end_day: day(to), reason: 'sick' }).select().single();
  test('pravidla zpětného a dopředného freeze', async () => {
    denied(await freeze(-8, -8), 'freeze_too_old');
    denied(await freeze(200, 201), 'freeze_too_far');
    expect(ok(await freeze(-7, -6))).toMatchObject({ backdated: true, user_id: a.id });
    const f = ok(await freeze(0, 5)) as { id: string; backdated: boolean };
    expect(f.backdated).toBe(false);
    ok(await a.c.from('freezes').update({ end_day: day(2) }).eq('id', f.id));
    denied(await a.c.from('freezes').update({ end_day: day(9) }).eq('id', f.id), 'freeze_only_shorten');
    await b.c.from('freezes').delete().eq('id', f.id);
    expect(ok(await a.c.from('freezes').select().eq('id', f.id))).toHaveLength(1);
  });
});

describe('výzvy', () => {
  test('záznam jen v termínu', async () => {
    const c = ok(await a.c.from('challenges').insert({ title: '50 km', kind: 'sum', scope: 'joint', target: 50, unit: 'km', start_day: day(-2), end_day: day(20) }).select().single()) as { id: string };
    const log = (d: number) => b.c.from('challenge_logs').upsert({ challenge_id: c.id, user_id: b.id, day: day(d), value: 5.5 });
    ok(await log(0)); denied(await log(-3));
    await b.c.from('challenges').delete().eq('id', c.id);
    expect(ok(await b.c.from('challenges').select())).toHaveLength(1);
  });
  test('navždy: bez konce i cíle, jde ukončit a zase otevřít', async () => {
    const base = { title: 'Navždy', kind: 'days', scope: 'each', start_day: day(-2) };
    denied(await a.c.from('challenges').insert({ ...base, target: 5, end_day: null }));
    const c = ok(await a.c.from('challenges').insert({ ...base, target: null, end_day: null }).select().single()) as { id: string };
    const log = (d: number) => b.c.from('challenge_logs').upsert({ challenge_id: c.id, user_id: b.id, day: day(d), value: 1 });
    ok(await log(0)); ok(await log(400)); denied(await log(-3));
    ok(await a.c.from('challenges').update({ target: 3, end_day: day(5) }).eq('id', c.id)); denied(await log(6));
    ok(await a.c.from('challenges').update({ target: null, end_day: null }).eq('id', c.id)); ok(await log(6));
  });
});

describe('chat', () => {
  test('zpráva s přílohou, hledání bez diakritiky, reakce, storage', async () => {
    const id = crypto.randomUUID(), path = `${pair}/${id}.jpg`;
    ok(await a.c.storage.from('chat-media').upload(path, new Blob(['x'], { type: 'image/jpeg' })));
    denied(await x.c.storage.from('chat-media').upload(`${pair}/zly.jpg`, new Blob(['x'], { type: 'image/jpeg' })));
    denied(await x.c.storage.from('chat-media').createSignedUrl(path, 60));
    ok(await b.c.storage.from('chat-media').createSignedUrl(path, 60));
    const send = { p_id: id, p_body: 'Dnešní běh 100% dřina', p_media: [{ kind: 'image', path, mime: 'image/jpeg', width: 10, height: 20 }] };
    ok(await a.c.rpc('send_message', send)); ok(await a.c.rpc('send_message', send));   // opakování nezdvojí
    const got = ok(await b.c.from('messages').select('*, message_media(*), message_reactions(*)')) as { message_media: unknown[] }[];
    expect(got).toHaveLength(1); expect(got[0].message_media).toHaveLength(1);
    for (const [q, n] of [['BEH', 1], ['dřina', 1], ['100%', 1], ['1%0', 0], ['b', 0]] as const)
      expect(ok(await b.c.rpc('search_messages', { p_query: q }))).toHaveLength(n);
    expect(ok(await x.c.rpc('search_messages', { p_query: 'beh' }))).toHaveLength(0);
    ok(await b.c.from('message_reactions').insert({ message_id: id, user_id: b.id, emoji: '🔥' }));
    denied(await x.c.from('message_reactions').insert({ message_id: id, user_id: x.id, emoji: '🔥' }));
    denied(await a.c.rpc('send_message', { p_id: crypto.randomUUID(), p_body: '  ' }), 'empty_message');
    await b.c.from('messages').delete().eq('id', id);
    expect(ok(await a.c.from('messages').select())).toHaveLength(1);
  });
  test('odpověď s citací poznámky, i nejdelší s emoji se vejde', async () => {
    const id = crypto.randomUUID(), card = { type: 'note', ref: id, icon: 'book', title: '🔥'.repeat(100) + ' · 29. 12.', detail: '🔥'.repeat(200) };
    ok(await b.c.rpc('send_message', { p_id: id, p_body: 'Příště spolu', p_kind: 'card', p_card: card }));
    expect((ok(await a.c.from('messages').select('body, card').eq('id', id).single()) as { card: object }).card).toEqual(card);
    ok(await b.c.from('messages').delete().eq('id', id));
  });
  test('push odběry vidí jen parťák přes RPC', async () => {
    const endpoint = `https://push.example.com/${run}`;
    ok(await b.c.rpc('save_push_subscription', { p_endpoint: endpoint, p_p256dh: 'k', p_auth: 'a' }));
    expect(ok(await a.c.from('push_subscriptions').select())).toHaveLength(0);
    expect(ok(await a.c.rpc('partner_push_targets'))).toHaveLength(1);
    expect(ok(await x.c.rpc('partner_push_targets'))).toHaveLength(0);
  });
  test('realtime doručí zprávu parťákovi, cizinci ne', async () => {
    const seen: string[] = [];
    const sub = (u: typeof a, tag: string) => new Promise<void>((res, rej) => {
      u.c.channel(tag).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (p) => seen.push(`${tag} ${p.new.id}`))
        .on('system', {}, (p: { status?: string }) => (p.status === 'ok' ? res() : rej(p)))
        .subscribe();
    });
    await Promise.all([sub(b, 'b'), sub(x, 'x')]);
    const id = crypto.randomUUID();
    ok(await a.c.rpc('send_message', { p_id: id, p_body: 'Potřebuju nakopnout', p_kind: 'ping' }));
    await expect.poll(() => seen, { timeout: 10000 }).toContain(`b ${id}`);
    await new Promise((r) => setTimeout(r, 800));
    // Čerstvý odběr může dostat i zprávu z předchozího testu; hlídá se proto tahle zpráva a že cizinec nemá nic.
    expect(seen.filter((s) => s.endsWith(id))).toEqual([`b ${id}`]);
    expect(seen.filter((s) => s.startsWith('x'))).toEqual([]);
  }, 30000);
});
