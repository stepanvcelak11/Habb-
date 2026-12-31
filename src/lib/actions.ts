import { addDays, fmtShort, today } from './dates';
import { days, num } from './format';
import type { ChallengeProgress, Goal } from './metrics';
import { dispatch, getState, send, setQuote } from './store';
import { store as disk } from './storage';
import type { Card, Challenge, Day, DayComment, Freeze, FreezeReason, Habit } from './types';

const me = () => getState().snap!.me.id;
const put = <T extends object>(o: T) => o as unknown as Record<string, unknown>;
const uuid = () => crypto.randomUUID();
export const buzz = () => { try { navigator.vibrate?.(12); } catch { /* iOS neumí */ } };

export function logHabit(h: Habit, day: Day, value: number, effort?: number | null) {
  const old = getState().snap!.habit_logs.find((l) => l.habit_id === h.id && l.user_id === me() && l.day === day);
  const key = { habit_id: h.id, user_id: me(), day };
  if (value <= 0) { if (old) dispatch({ t: 'delete', table: 'habit_logs', key }); return; }
  const row = { ...key, value, effort: effort === undefined ? old?.effort ?? null : effort };
  dispatch({ t: 'upsert', table: 'habit_logs', row, local: { ...row, target: old?.target ?? h.target } });
}
export function setEnergy(day: Day, energy: number | null) {
  const key = { user_id: me(), day };
  if (energy === null) dispatch({ t: 'delete', table: 'day_checkins', key });
  else dispatch({ t: 'upsert', table: 'day_checkins', row: { ...key, energy }, local: { ...key, energy } });
}

export type HabitInput = Pick<Habit, 'title' | 'icon' | 'mode' | 'kind' | 'target' | 'unit' | 'weekly_target'>;
export function saveHabit(input: HabitInput, existing?: Habit) {
  if (existing) {
    const { kind: _, ...patch } = input;
    dispatch({ t: 'update', table: 'habits', key: { id: existing.id }, patch });
  } else {
    const row = { id: uuid(), ...input, start_day: today() };
    dispatch({ t: 'insert', table: 'habits', row, local: { ...row, owner_id: me(), archived_at: null } });
  }
}
export const archiveHabit = (h: Habit, on: boolean) =>
  dispatch({ t: 'update', table: 'habits', key: { id: h.id }, patch: { archived_at: on ? new Date().toISOString() : null } });

export const REASONS: Record<FreezeReason, string> = { sick: 'Nemoc', travel: 'Cesta', rest: 'Volno', other: 'Jiný důvod' };
export const freezeSpan = (f: Pick<Freeze, 'start_day' | 'end_day'>, fmt: (d: Day) => string) =>
  f.start_day === f.end_day ? fmt(f.start_day) : `${fmt(f.start_day)} – ${fmt(f.end_day)}`;
export function addFreeze(f: Pick<Freeze, 'habit_id' | 'start_day' | 'end_day' | 'reason' | 'note'>) {
  const row = { id: uuid(), ...f };
  dispatch({ t: 'insert', table: 'freezes', row, local: { ...row, user_id: me(), backdated: f.start_day < today() } });
  return row.id;
}
/** Budoucí freeze se zruší, běžící skončí včerejškem, takže omluvené dny zůstanou v historii. */
export function endFreeze(f: Freeze) {
  const t = today();
  if (f.start_day >= t || f.end_day < t) dispatch({ t: 'delete', table: 'freezes', key: { id: f.id } });
  else dispatch({ t: 'update', table: 'freezes', key: { id: f.id }, patch: { end_day: addDays(t, -1) } });
}

export type ChallengeInput = Omit<Challenge, 'id' | 'created_by'>;
export function saveChallenge(input: ChallengeInput, existing?: Challenge) {
  if (existing) {
    const { kind: _, scope: _s, start_day: _d, ...patch } = input;
    dispatch({ t: 'update', table: 'challenges', key: { id: existing.id }, patch });
  } else {
    const row = { id: uuid(), ...input };
    dispatch({ t: 'insert', table: 'challenges', row, local: { ...row, created_by: me() } });
  }
}
export const deleteChallenge = (c: Challenge) => dispatch({ t: 'delete', table: 'challenges', key: { id: c.id } });
export function logChallenge(c: Challenge, day: Day, value: number) {
  const key = { challenge_id: c.id, user_id: me(), day };
  if (value <= 0) dispatch({ t: 'delete', table: 'challenge_logs', key });
  else dispatch({ t: 'upsert', table: 'challenge_logs', row: { ...key, value }, local: { ...key, value } });
}

export const targetText = (h: Habit) => {
  const amount = h.kind === 'binary' ? '' : `${num(h.target)} ${h.unit}`.trim();
  const often = h.weekly_target ? `${h.weekly_target}× týdně` : 'každý den';
  return amount ? `${amount}, ${often}` : often;
};
export const challengeText = (c: Challenge) => c.target === null ? (c.kind === 'days' ? 'Každý den, navždy' : 'Navždy')
  : `${c.kind === 'days' ? days(c.target) : `${num(c.target)} ${c.unit}`.trim()}${c.scope === 'joint' ? ' dohromady' : ', každý sám'}`;
export const challengeDetail = (c: Challenge, p: ChallengeProgress, name: (user: string) => string) => {
  const unit = c.kind === 'days' ? 'dní' : c.unit;
  if (c.target === null) return p.people.map((x) => `${name(x.user)} ${c.kind === 'days' ? days(x.value) : `${num(x.value)} ${unit}`.trim()}`).join(', ');
  return c.scope === 'joint' ? `${num(p.total)} z ${num(p.jointTarget)} ${unit}` : p.people.map((x) => `${name(x.user)} ${num(x.value)}/${num(x.target)}`).join(', ');
};
export const share = (card: Card, body = '') => send({ kind: 'card', card, body });

export function addComment(goal: Goal, day: Day, text: string, until: Day | null = null) {
  const row = { id: uuid(), habit_id: null, challenge_id: null, ...goal, day, body: text.trim(), until };
  dispatch({ t: 'insert', table: 'day_comments', row, local: { ...row, user_id: me(), created_at: new Date().toISOString() } });
}
/** Otevře chat s citací poznámky. Text se krátí, karta zprávy má v databázi omezenou velikost. */
export function replyInChat(note: { id: string; icon: string; about: string; from: Day; until: Day; text: string }) {
  const cut = (s: string, n: number) => { const c = [...s]; return c.length > n ? `${c.slice(0, n - 1).join('')}…` : s; };
  setQuote({ type: 'note', ref: note.id, icon: note.icon, title: `${cut(note.about, 100)} · ${freezeSpan({ start_day: note.from, end_day: note.until }, fmtShort)}`, detail: cut(note.text, 200) });
}
/** Důvod nesplnění platí od `day` do `until` včetně. */
export const addReason = (goal: Goal, day: Day, until: Day, text: string) => addComment(goal, day, text, until);
export const deleteComment = (c: DayComment) => dispatch({ t: 'delete', table: 'day_comments', key: { id: c.id } });

// Co už jsem četl, stačí vědět na tomhle zařízení. Upozorňuje se jen na poslední tři dny.
const seenKey = () => `habb:seen-comments:${me()}`;
export function markCommentsSeen(ids: string[]) {
  const seen = disk.get<string[]>(seenKey()) ?? [], fresh = ids.filter((i) => !seen.includes(i));
  if (fresh.length) disk.set(seenKey(), [...seen, ...fresh].slice(-300));
}
export function unseenComments(all: DayComment[]) {
  const seen = disk.get<string[]>(seenKey()) ?? [], since = Date.now() - 3 * 86400_000;
  return all.filter((c) => c.user_id !== me() && Date.parse(c.created_at) > since && !seen.includes(c.id));
}
