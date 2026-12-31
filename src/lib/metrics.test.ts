import { describe, expect, test } from 'vitest';
import { addDays, monday, range, today, weekday } from './dates';
import { parseNum, plural } from './format';
import * as m from './metrics';
import type { Challenge, Data, Freeze, Habit } from './types';

const T = '2026-03-18'; // středa
const habit = (o: Partial<Habit> = {}): Habit => ({
  id: 'h', owner_id: 'a', mode: 'together', title: '', icon: '', kind: 'binary', target: 1, unit: '', weekly_target: null,
  start_day: addDays(T, -9), archived_at: null, ...o });
const freeze = (start: number, end: number, o: Partial<Freeze> = {}): Freeze => ({
  id: 'f', user_id: 'a', habit_id: null, start_day: addDays(T, start), end_day: addDays(T, end), reason: 'sick', note: '', backdated: false, ...o });
const ix = (done: number[], o: Partial<Data> = {}, user = 'a') => m.buildIndex({
  habits: [], habit_logs: done.map((n) => ({ habit_id: 'h', user_id: user, day: addDays(T, n), value: 1, target: 1, effort: null })),
  day_checkins: [], freezes: [], challenges: [], challenge_logs: [], day_comments: [], ...o }, T);

test('dny a letní čas', () => {
  expect(range('2026-03-28', '2026-03-31')).toHaveLength(4);
  expect([weekday(T), monday(T)]).toEqual([2, '2026-03-16']);
  expect(today(new Date(2026, 0, 1, 23, 59))).toBe('2026-01-01');
});
test('čeština', () => {
  expect([parseNum('5,5'), parseNum('1 000'), parseNum('abc'), parseNum('')]).toEqual([5.5, 1000, null, null]);
  expect([1, 3, 5, 1.5].map((n) => plural(n, 'den', 'dny', 'dní'))).toEqual(['den', 'dny', 'dní', 'dny']);
});

describe('denní návyk a freeze', () => {
  const h = habit();
  test('freeze sérii chrání, ale neprodlužuje; dnešek ji neruší', () => {
    const i = ix([-5, -4, -1], { freezes: [freeze(-3, -2)] });
    expect(m.streaks(m.timeline(i, h, 'a'))).toEqual({ current: 3, best: 3, average: 3 });
    expect(m.dayState(i, h, 'a', T)).toBe('open');
  });
  test('bez freeze se série přeruší', () => {
    expect(m.streaks(m.timeline(ix([-5, -4, -1]), h, 'a'))).toEqual({ current: 1, best: 2, average: 1.5 });
  });
  test('úspěšnost: freeze jde mimo jmenovatel, splnění během freeze se počítá', () => {
    const i = ix([-5, -4, -3, -1], { freezes: [freeze(-3, -2)] });
    // 9 minulých dní, 1 omluvený nesplněný → 4/8
    expect(m.success(i, h, 'a')).toEqual({ done: 4, due: 8, frozen: 1, rate: 0.5 });
  });
  test('freeze platí jen pro svého uživatele a svůj návyk', () => {
    const i = ix([], { freezes: [freeze(-1, -1, { habit_id: 'jiny' }), freeze(-2, -2)] });
    expect(m.dayState(i, h, 'a', addDays(T, -1))).toBe('missed');
    expect(m.dayState(i, h, 'b', addDays(T, -2))).toBe('missed');
  });
  test('historie se hodnotí cílem uloženým v záznamu', () => {
    const i = ix([], { habit_logs: [{ habit_id: 'h', user_id: 'a', day: addDays(T, -1), value: 8, target: 8, effort: null }] });
    expect(m.dayState(i, habit({ kind: 'count', target: 20 }), 'a', addDays(T, -1))).toBe('done');
  });
  test('nový návyk nemá úspěšnost 0 %, ale žádnou', () => {
    expect(m.success(ix([]), habit({ start_day: T }), 'a').rate).toBeNull();
  });
});

describe('týdenní cíl', () => {
  const h = habit({ weekly_target: 3, start_day: '2026-03-02' });
  test('splněné týdny tvoří sérii, běžící ji neruší', () => {
    const i = ix([-16, -15, -14, -9, -8, -7]); // týdny 2.3. a 9.3. po třech
    expect(m.streaks(m.timeline(i, h, 'a')).current).toBe(2);
    expect(m.weekState(i, h, 'a', '2026-03-16').state).toBe('open');
    expect(m.success(i, h, 'a')).toMatchObject({ done: 6, due: 6 });
  });
  test('freeze cíl poměrně sníží, celý zmražený týden je neutrální', () => {
    const part = ix([-9], { freezes: [freeze(-7, -4)] });
    expect(m.weekState(part, h, 'a', '2026-03-09')).toEqual({ done: 1, need: 1, state: 'done' });
    const full = ix([-16, -15, -14], { freezes: [freeze(-9, -3)] });
    expect(m.weekState(full, h, 'a', '2026-03-09').state).toBe('frozen');
    expect(m.streaks(m.timeline(full, h, 'a')).current).toBe(1);
  });
  test('volný den není selhání', () => {
    expect(m.dayScore(ix([]), [h], 'a', addDays(T, -1))).toMatchObject({ score: null, frozen: false });
  });
});

test('korelace s energií', () => {
  expect(m.pearson([1, 2, 3], [2, 4, 6])).toBeCloseTo(1);
  expect(m.pearson([1, 1], [0, 1])).toBeNull();
  const days = range(addDays(T, -12), addDays(T, -1));
  const i = ix([-12, -10, -8, -6, -4, -2], { day_checkins: days.map((day, n) => ({ user_id: 'a', day, energy: n % 2 ? 1 : 5 })) });
  const r = m.energyLink(i, [habit({ start_day: days[0] })], 'a');
  expect([r.n, r.levels[0].avg, r.levels[4].avg]).toEqual([12, 0, 1]);
  expect(r.r).toBeCloseTo(1);
});

test('rytmus dvojice ignoruje omluvenou nepřítomnost', () => {
  const log = (user_id: string, n: number) => ({ habit_id: 'h', user_id, day: addDays(T, n), value: 1, target: 1, effort: null });
  const i = ix([], { habit_logs: [log('a', -1), log('b', -1), log('a', -2), log('b', -3)], freezes: [freeze(-3, -3)] });
  expect(m.rhythm(i, [habit()], 'a', 'b', addDays(T, -9), T)).toEqual({ both: 1, single: 1, sync: 0.5 });
});

describe('výzvy', () => {
  const c = (o: Partial<Challenge> = {}): Challenge => ({ id: 'c', created_by: 'a', title: '', icon: '', kind: 'days', scope: 'each',
    target: 10, unit: '', start_day: addDays(T, -10), end_day: addDays(T, -1), ...o });
  const log = (user_id: string, n: number, value = 1) => ({ challenge_id: 'c', user_id, day: addDays(T, n), value });
  test('freeze sníží denní cíl jen o dny, které se už nevejdou', () => {
    const logs = range(addDays(T, -10), addDays(T, -3)).map((_, k) => log('a', -10 + k));
    const i = ix([], { challenge_logs: logs, freezes: [freeze(-2, -1)] });
    const p = m.challengeProgress(i, c(), ['a', 'b']);
    expect(p.people[0]).toMatchObject({ value: 8, target: 8, excused: 2, reached: true });
    expect(p).toMatchObject({ phase: 'finished', success: false, daysLeft: 0 });
    expect(m.challengeProgress(i, c({ target: 5 }), ['a']).people[0].target).toBe(5);
  });
  test('navždy: bez cíle a konce, série přežije freeze i nesplněný dnešek', () => {
    const logs = [-9, -8, -7, -5, -4, -1].map((n) => log('a', n));
    const p = m.challengeProgress(ix([], { challenge_logs: logs, freezes: [freeze(-3, -2)] }), c({ target: null, end_day: null }), ['a', 'b']);
    expect(p).toMatchObject({ phase: 'active', daysLeft: null, elapsed: 11, success: false, jointRatio: 0 });
    expect(p.people[0]).toMatchObject({ value: 6, streak: { current: 3, best: 3 }, reached: false });
    expect(p.people[1].streak.current).toBe(0);
  });
  test('společný součet', () => {
    const i = ix([], { challenge_logs: [log('a', -2, 20.5), log('b', -2, 10), log('b', 0, 5)], freezes: [freeze(-9, -5)] });
    const p = m.challengeProgress(i, c({ kind: 'sum', scope: 'joint', target: 50, end_day: addDays(T, 5) }), ['a', 'b']);
    expect(p).toMatchObject({ total: 35.5, jointTarget: 50, together: 1, phase: 'active', daysLeft: 6, success: false });
  });
});

describe('důvody nesplnění', () => {
  const why = (from: number, to: number, o = {}) => ({ id: 'r', user_id: 'a', habit_id: 'h', challenge_id: null, day: addDays(T, from), until: addDays(T, to), body: 'akce', created_at: '', ...o });
  const days = (i: m.Index, since = -4) => m.misses(i, 'a', addDays(T, since)).map((x) => [x.day, !!x.week]);
  const h = [habit()];
  test('ptá se na nesplněné dny, důvod s platností pokryje i další', () => {
    expect(days(ix([-3], { habits: h }))).toEqual([-4, -2, -1].map((n) => [addDays(T, n), false]));
    expect(days(ix([-3], { habits: h, day_comments: [why(-4, -2)] }))).toEqual([[addDays(T, -1), false]]);
    expect(days(ix([-3], { habits: h, day_comments: [why(-4, -1, { until: null }), why(-4, -1, { user_id: 'b' })] }))).toHaveLength(3); // komentář ani cizí důvod nestačí
    expect(days(ix([-3], { habits: h, freezes: [freeze(-4, -1)] }))).toEqual([]);
    expect(days(ix([], { habits: h }), -20)).toHaveLength(6);
  });
  test('dnešek jen na vyžádání, soukromý a sólo návyk druhého nikdy', () => {
    expect(m.missesOn(ix([], { habits: h }), 'a', T)).toHaveLength(1);
    expect(m.missesOn(ix([0], { habits: h }), 'a', T)).toHaveLength(0);
    expect(days(ix([], { habits: [habit({ mode: 'solo', owner_id: 'b' }), habit({ archived_at: '2026-03-17T10:00:00Z' })] }))).toEqual([]);
  });
  test('týdenní cíl jednou za týden v neděli', () => {
    const w = [habit({ weekly_target: 3, start_day: addDays(T, -30) })];
    expect(days(ix([-5], { habits: w }))).toEqual([[addDays(T, -3), true]]);
    expect(days(ix([-5, -6, -7], { habits: w }))).toEqual([]);
    expect(days(ix([-5], { habits: w, day_comments: [why(-8, -6)] }))).toEqual([]);
  });
  test('výzva jen když se počítá každý den', () => {
    const c = (o: Partial<Challenge>): Challenge => ({ id: 'c', created_by: 'b', title: '', icon: '', kind: 'days', scope: 'each', target: null, unit: '', start_day: addDays(T, -2), end_day: null, ...o });
    const n = (o: Partial<Challenge>) => days(ix([], { challenges: [c(o)] })).length;
    expect([n({}), n({ end_day: addDays(T, 7), target: 10 }), n({ end_day: addDays(T, 7), target: 8 }), n({ kind: 'sum' })]).toEqual([2, 2, 0, 0]);
  });
  test('stejný důvod u víc cílů je jedna skupina, splněný den vypadne', () => {
    const data = ix([-1], { habits: [habit(), habit({ id: 'g' })], freezes: [freeze(-3, -2)],
      day_comments: [why(-1, -1), why(-1, 1, { id: 's' }), why(-1, 1, { id: 't', habit_id: 'g' }), why(-1, 1, { id: 'u', until: null })] }).data;
    expect(m.reasonGroups(data, () => 'nemoc').map((g) => [g.body, g.freeze, g.ids])).toEqual([['akce', false, ['s', 't']], ['nemoc', true, ['f']]]);
  });
});
