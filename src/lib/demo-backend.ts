import { applyLocal, type Backend, type Listener } from './backend';
import { addDays, range, today, weekday } from './dates';
import { plain } from './text';
import type { Data, Message, Snapshot } from './types';

/** Ukázka bez serveru: vše žije v paměti a po obnovení stránky se vrátí do výchozího stavu. */
export function demoBackend(): Backend {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const T = today(), ME = 'me', PA = 'partner';
  const files = new Map<string, string>();
  let listener: Listener | null = null;

  const habit = (id: string, title: string, icon: string, o: Partial<Data['habits'][0]>) => ({
    id, title, icon, owner_id: ME, mode: 'together' as const, kind: 'binary' as const, target: 1, unit: '', weekly_target: null,
    start_day: addDays(T, -170), archived_at: null, ...o });
  const data: Data = {
    habits: [
      habit('water', 'Pít vodu', 'droplet', { kind: 'count', target: 8, unit: 'sklenic' }),
      habit('read', 'Číst', 'book', { kind: 'duration', target: 20, unit: 'min' }),
      habit('gym', 'Posilovna', 'dumbbell', { weekly_target: 3 }),
      habit('sleep', 'V posteli do jedenácti', 'moon', { mode: 'solo', start_day: addDays(T, -80) }),
      habit('save', 'Neutrácet za blbosti', 'piggy-bank', { mode: 'private', start_day: addDays(T, -40) }),
      habit('piano', 'Hrát na klavír', 'music', { mode: 'solo', owner_id: PA, kind: 'duration', target: 15, unit: 'min', start_day: addDays(T, -60) }),
    ],
    habit_logs: [], day_checkins: [], challenge_logs: [],
    day_comments: [
      ...[['habit_id', 'water'], ['challenge_id', 'sugar']].map(([k, id], i) => ({ id: `c-${i}`, user_id: PA, habit_id: null, challenge_id: null, [k]: id, day: addDays(T, -1), until: addDays(T, 1), body: 'Jsme na chatě, vrátím se k tomu po víkendu', created_at: new Date(Date.now() - 3 * 3600_000).toISOString() })),
      { id: 'c0', user_id: PA, habit_id: 'gym', challenge_id: null, day: T, until: addDays(T, 2), body: 'Bolí mě koleno, dávám pauzu', created_at: new Date(Date.now() - 4 * 3600_000).toISOString() },
      { id: 'c1', user_id: PA, habit_id: 'read', challenge_id: null, day: addDays(T, -1), body: 'Jen deset minut, pak jsem u toho usnul.', created_at: new Date(Date.now() - 9 * 3600_000).toISOString() },
      { id: 'c2', user_id: ME, habit_id: 'water', challenge_id: null, day: T, body: 'Láhev zůstala doma, doženu to večer.', created_at: new Date(Date.now() - 2 * 3600_000).toISOString() },
    ],
    freezes: [
      { id: 'f1', user_id: ME, habit_id: null, start_day: addDays(T, -19), end_day: addDays(T, -16), reason: 'sick', note: 'Chřipka', backdated: true },
      { id: 'f2', user_id: PA, habit_id: null, start_day: addDays(T, -47), end_day: addDays(T, -41), reason: 'travel', note: 'Hory', backdated: false },
      { id: 'f3', user_id: ME, habit_id: null, start_day: addDays(T, -96), end_day: addDays(T, -90), reason: 'travel', note: 'Dovolená', backdated: false },
    ],
    challenges: [
      { id: 'walk', created_by: ME, title: 'Každý den ven', icon: 'footprints', kind: 'days', scope: 'each', target: null, unit: '', start_day: addDays(T, -64), end_day: null },
      { id: 'run', created_by: ME, title: 'Naběhat spolu 50 km', icon: 'footprints', kind: 'sum', scope: 'joint', target: 50, unit: 'km', start_day: addDays(T, -16), end_day: addDays(T, 13) },
      { id: 'sugar', created_by: PA, title: '30 dní bez cukru', icon: 'candy-off', kind: 'days', scope: 'each', target: 30, unit: '', start_day: addDays(T, -11), end_day: addDays(T, 18) },
      { id: 'cold', created_by: ME, title: 'Dva týdny studené sprchy', icon: 'snowflake', kind: 'days', scope: 'each', target: 12, unit: '', start_day: addDays(T, -60), end_day: addDays(T, -47) },
    ],
  };
  const frozen = (u: string, d: string) => data.freezes.some((f) => f.user_id === u && f.start_day <= d && d <= f.end_day);
  for (const d of range(addDays(T, -170), T)) {
    const mood = 0.72 + 0.12 * Math.sin(weekday(d)) - (weekday(d) === 5 ? 0.2 : 0);
    for (const u of [ME, PA]) {
      if (frozen(u, d)) continue;
      const energy = 1 + Math.floor(rnd() * 5);
      if (d < T && rnd() < 0.75) data.day_checkins.push({ user_id: u, day: d, energy });
      for (const h of data.habits) {
        if ((h.mode !== 'together' && h.owner_id !== u) || d < h.start_day) continue;
        if (d === T && (u === ME ? h.id !== 'water' : h.id !== 'read' && h.id !== 'water')) continue;
        const p = h.weekly_target ? 0.42 : mood + (energy - 3) * 0.09 + (u === ME ? 0.04 : 0);
        const hit = d === T ? u === PA : rnd() < p;
        const value = hit ? h.target : h.kind === 'binary' ? 0 : Math.floor(h.target * rnd() * 0.8);
        const v = d === T && u === ME ? 5 : value;
        if (v) data.habit_logs.push({ habit_id: h.id, user_id: u, day: d, value: v, target: h.target, effort: hit && rnd() < 0.5 ? 1 + Math.floor(rnd() * 5) : null });
      }
      for (const c of data.challenges) {
        if (d < c.start_day || (c.end_day && d > c.end_day) || (d === T && u === ME)) continue;
        if (c.id === 'run' ? rnd() < 0.3 : rnd() < 0.93)
          data.challenge_logs.push({ challenge_id: c.id, user_id: u, day: d, value: c.id === 'run' ? Math.round((2 + rnd() * 3) * 10) / 10 : 1 });
      }
    }
  }

  const lines: [string, string][] = [
    [PA, 'Dneska jsem se do běhání vůbec nedokopal, prší jak blázen'], [ME, 'Tak to otoč na čtení, já jdu na to po večeři'],
    [PA, 'Dobrý nápad. Dočítám Dunu, zbývá mi asi 80 stran'], [ME, 'Bez spoilerů prosím 🙈'],
    [PA, 'Ráno v posilovně narváno, choď radši po osmé'], [ME, 'Díky za tip, zkusím středu'],
    [ME, 'Voda splněná, teď už jen vydržet bez cukru'], [PA, 'V kanclu dneska slaví narozeniny. Dort. Čokoládový.'],
    [ME, 'Drž se! Zítra to zapijeme čajem'], [PA, 'Přežil jsem. Snědl jsem tři mandarinky a cítím se jako hrdina'],
  ];
  const photo = (sky: string, sun: string, hill: string, front: string) => 'data:image/svg+xml,' + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><rect width="800" height="600" fill="${sky}"/><circle cx="560" cy="230" r="70" fill="${sun}"/><path d="M0 390Q170 250 340 350T800 300V600H0Z" fill="${hill}"/><path d="M0 480Q250 400 470 470T800 430V600H0Z" fill="${front}"/><path d="M380 600Q430 520 400 476L412 474Q470 520 470 600Z" fill="${sun}" opacity=".6"/></svg>`);
  files.set('run.svg', photo('#f6c79b', '#fff1d6', '#7f9f86', '#2f5d4a'));
  let seq = 0;
  const msg = (sender_id: string, at: number, o: Partial<Message>): Message => ({
    id: `m${++seq}`, seq, sender_id, kind: 'text', body: '', card: null, media: [], reactions: [], created_at: new Date(at).toISOString(), ...o });
  const hour = 3600_000, now = Date.now();
  let msgs: Message[] = [];
  for (let d = 40; d >= 1; d--) for (let k = 0; k < 3; k++) {
    const [who, body] = lines[(d * 3 + k) % lines.length];
    msgs.push(msg(who, now - d * 24 * hour + k * 11 * 60_000, { body }));
  }
  msgs.push(
    msg(PA, now - 5 * hour, { body: 'Ranní kolečko, 4,2 km. Ten východ slunce za to stál.', reactions: [{ user_id: ME, emoji: '🔥' }],
      media: [{ kind: 'image', path: 'run.svg', thumb_path: 'run.svg', mime: 'image/svg+xml', width: 800, height: 600, duration: null, size: 0 }] }),
    msg(ME, now - 4.8 * hour, { body: 'Paráda! Zítra běžím s tebou' }),
    msg(PA, now - 2 * hour, { kind: 'card', card: { type: 'habit', ref: 'read', icon: 'book', title: 'Číst', detail: '20 min · splněno' } }),
    msg(PA, now - 1.9 * hour, { body: 'Duna dočtená. Co teď?' }),
  );
  let myRead = seq - 2;
  const later = (ms: number, fn: () => void) => setTimeout(fn, ms);
  const partnerSays = (o: Partial<Message>) => { const m = msg(PA, Date.now(), o); msgs.push(m); listener?.message(m.id); };

  return {
    demo: true, pushKey: null,
    onAuth(cb) { cb({ userId: ME, recovery: false }); return () => {}; },
    async signIn() {}, async signUp() { return true; }, async signOut() {}, async requestReset() {}, async setPassword() {},
    async createPair() {}, async joinPair() {}, async updateProfile() {}, async setBackdateDays() {},
    async load(): Promise<Snapshot> {
      return { ...data, me: { id: ME, display_name: 'Já', timezone: 'Europe/Prague' }, partner: { id: PA, display_name: 'Honza', timezone: 'Europe/Prague' },
        pair: { id: 'demo', invite_code: null, freeze_backdate_days: 7 }, partnerReadSeq: seq, myReadSeq: myRead,
        unread: msgs.filter((m) => m.sender_id === PA && m.seq > myRead).length };
    },
    subscribe(l) { listener = l; return () => { listener = null; }; },
    async apply(op) {
      if (op.t === 'send') {
        const m = msg(ME, Date.now(), { id: op.id, body: op.body, kind: op.kind, card: op.card, media: op.media });
        msgs.push(m);
        listener?.message(m.id);
        if (op.kind === 'ping') later(2200, () => partnerSays({ body: 'Mám tě! Obuj si boty, za deset minut chci fotku od dveří 💪' }));
        else later(1500, () => { m.reactions = [{ user_id: PA, emoji: '👏' }]; listener?.message(m.id); });
      } else if (op.t === 'react') {
        const m = msgs.find((x) => x.id === op.message);
        if (m) { m.reactions = m.reactions.filter((r) => !(r.user_id === ME && r.emoji === op.emoji)); if (op.on) m.reactions = [...m.reactions, { user_id: ME, emoji: op.emoji }]; listener?.message(m.id); }
      } else Object.assign(data, applyLocal(data, op));
    },
    async messages({ before, after, limit }) {
      if (after !== undefined) return msgs.filter((m) => m.seq > after).slice(0, limit);
      return msgs.filter((m) => before === undefined || m.seq < before).slice(-limit);
    },
    async message(id) { return msgs.find((m) => m.id === id) ?? null; },
    async search(q) { const n = plain(q); return msgs.filter((m) => plain(m.body).includes(n)).reverse().slice(0, 50); },
    async markRead(s) { myRead = s; },
    async deleteMessage(m) { msgs = msgs.filter((x) => x.id !== m.id); },
    async upload(file) { const p = `demo-${files.size}`; files.set(p, URL.createObjectURL(file)); return p; },
    async mediaUrls(paths) { return Object.fromEntries(paths.map((p) => [p, files.get(p) ?? ''])); },
    async savePush() {}, async dropPush() {},
  };
}
