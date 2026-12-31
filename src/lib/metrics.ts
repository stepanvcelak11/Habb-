import { addDays, diffDays, monday, range, today as localToday, weekday } from './dates';
import type { Challenge, Data, Day, DayComment, Freeze, Habit, HabitLog } from './types';

/**
 * done / partial / missed – hodnocený den
 * frozen – omluvený: nevstupuje do úspěšnosti ani nepřeruší sérii (ale ani ji neprodlouží)
 * open – ještě běží (dnešek) · free – týdenní návyk, dnes nic nemusím · off – mimo platnost návyku
 */
export type State = 'done' | 'partial' | 'missed' | 'frozen' | 'open' | 'free' | 'off';

export interface Index {
  data: Data; today: Day;
  log(habit: string, user: string, day: Day): HabitLog | undefined;
  frozen(user: string, habit: string | null, day: Day): boolean;
}

export function buildIndex(data: Data, today: Day = localToday()): Index {
  const logs = new Map(data.habit_logs.map((l) => [`${l.habit_id}|${l.user_id}|${l.day}`, l]));
  return {
    data, today,
    log: (h, u, d) => logs.get(`${h}|${u}|${d}`),
    frozen: (u, h, d) => data.freezes.some((f) =>
      f.user_id === u && (f.habit_id === null || f.habit_id === h) && f.start_day <= d && d <= f.end_day),
  };
}

export const participates = (h: Habit, user: string) => h.mode === 'together' || h.owner_id === user;
export const isDone = (l: HabitLog | undefined) => !!l && l.value >= l.target;
const archivedDay = (h: Habit) => (h.archived_at ? localToday(new Date(h.archived_at)) : null);
const inRange = (h: Habit, d: Day) => { const end = archivedDay(h); return d >= h.start_day && (!end || d < end); };

export function dayState(ix: Index, h: Habit, user: string, d: Day): State {
  const l = ix.log(h.id, user, d);
  if (isDone(l)) return 'done';                      // splněno platí i během freeze a i před oficiálním startem
  if (!inRange(h, d)) return 'off';
  if (ix.frozen(user, h.id, d)) return 'frozen';
  if (d > ix.today) return 'off';
  if (h.weekly_target) return l && l.value > 0 ? 'partial' : 'free';
  if (d === ix.today) return 'open';
  return l && l.value > 0 ? 'partial' : 'missed';
}

/** Týdenní cíl se při freeze (nebo startu uprostřed týdne) poměrně sníží: 3× týdně a 4 dny nemoc → 1×. */
export function weekState(ix: Index, h: Habit, user: string, mon: Day) {
  let done = 0, active = 0, valid = 0;
  for (const d of range(mon, addDays(mon, 6))) {
    const s = dayState(ix, h, user, d);
    if (s === 'done') done++;
    if (s === 'done' || inRange(h, d)) { valid++; if (s !== 'frozen') active++; }
  }
  const need = Math.round(((h.weekly_target ?? 7) * active) / 7);
  const running = addDays(mon, 6) >= ix.today;
  const state: State = !valid || mon > ix.today ? 'off'
    : need === 0 ? (done ? 'done' : 'frozen')
    : done >= need ? 'done' : running ? 'open' : done ? 'partial' : 'missed';
  return { done, need, state };
}

/** Chronologická řada stavů: po dnech, u týdenních návyků po týdnech. */
export function timeline(ix: Index, h: Habit, user: string): State[] {
  const horizon = addDays(ix.today, -400);
  const first = ix.data.habit_logs.reduce((m, l) => (l.habit_id === h.id && l.user_id === user && l.day < m ? l.day : m), h.start_day);
  const from = first > horizon ? first : horizon;
  if (!h.weekly_target) return range(from, ix.today).map((d) => dayState(ix, h, user, d));
  const out: State[] = [];
  for (let m = monday(from); m <= ix.today; m = addDays(m, 7)) out.push(weekState(ix, h, user, m).state);
  return out;
}

export function streaks(states: State[]) {
  const runs: number[] = [];
  let run = 0;
  for (const s of states) {
    if (s === 'done') run++;
    else if (s === 'missed' || s === 'partial') { if (run) runs.push(run); run = 0; }
  }
  const all = run ? [...runs, run] : runs;
  return {
    current: run,
    best: Math.max(0, ...all),
    average: all.length ? all.reduce((a, b) => a + b, 0) / all.length : null,
  };
}

/** Úspěšnost za okno: splněno / (hodnocené dny). Freeze a běžící dnešek jsou mimo jmenovatel. */
export function success(ix: Index, h: Habit, user: string, window = 30) {
  const from = addDays(ix.today, -window + 1);
  let done = 0, due = 0, frozen = 0;
  if (h.weekly_target) {
    for (let m = monday(from); m <= ix.today; m = addDays(m, 7)) {
      if (addDays(m, 6) < from) continue;
      const w = weekState(ix, h, user, m);
      if (w.state === 'open' || w.state === 'off') continue;
      due += w.need; done += Math.min(w.done, w.need);
    }
    frozen = range(from, ix.today).filter((d) => dayState(ix, h, user, d) === 'frozen').length;
  } else {
    for (const d of range(from, ix.today)) {
      const s = dayState(ix, h, user, d);
      if (s === 'frozen') frozen++;
      else if (s === 'done') { done++; due++; }
      else if (s === 'missed' || s === 'partial') due++;
    }
  }
  return { done, due, frozen, rate: due ? done / due : null };
}

export function overallSuccess(ix: Index, habits: Habit[], user: string, window = 30) {
  let done = 0, due = 0;
  for (const h of habits) if (participates(h, user)) { const s = success(ix, h, user, window); done += s.done; due += s.due; }
  const frozenDays = range(addDays(ix.today, -window + 1), ix.today).filter((d) => ix.frozen(user, null, d)).length;
  return { done, due, frozenDays, rate: due ? done / due : null };
}

/** Skóre dne 0–1 přes všechny návyky; částečné splnění se počítá poměrně, volné dny týdenních návyků vůbec. */
export function dayScore(ix: Index, habits: Habit[], user: string, d: Day) {
  let got = 0, due = 0, done = 0, frozen = 0;
  for (const h of habits) {
    if (!participates(h, user)) continue;
    const s = dayState(ix, h, user, d);
    if (s === 'frozen') frozen++;
    else if (s === 'done') { got++; due++; done++; }
    else if (s === 'missed' || s === 'open' || (s === 'partial' && !h.weekly_target)) {
      const l = ix.log(h.id, user, d);
      due++; if (l) got += Math.min(1, l.value / l.target);
    }
  }
  return { score: due ? got / due : null, done, due, frozen: frozen > 0 && due === 0 };
}

export function byWeekday(ix: Index, habits: Habit[], user: string, window = 90) {
  const acc = Array.from({ length: 7 }, () => ({ sum: 0, n: 0 }));
  for (const d of range(addDays(ix.today, -window), addDays(ix.today, -1))) {
    const { score } = dayScore(ix, habits, user, d);
    if (score !== null) { const a = acc[weekday(d)]; a.sum += score; a.n++; }
  }
  const values = acc.map((a) => (a.n ? a.sum / a.n : null));
  const enough = acc.every((a) => a.n >= 2);
  const best = enough ? values.reduce<number>((b, v, i) => (v! > values[b]! ? i : b), 0) : null;
  return { values, best };
}

export function pearson(xs: number[], ys: number[]): number | null {
  const n = xs.length;
  if (n < 2) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { const a = xs[i] - mx, b = ys[i] - my; sxy += a * b; sxx += a * a; syy += b * b; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}

export const MIN_ENERGY_DAYS = 10;
/** Souvisí energie dne s tím, kolik toho splním? */
export function energyLink(ix: Index, habits: Habit[], user: string, window = 90) {
  const xs: number[] = [], ys: number[] = [];
  const from = addDays(ix.today, -window);
  for (const c of ix.data.day_checkins) {
    if (c.user_id !== user || c.day < from || c.day >= ix.today) continue;
    const { score } = dayScore(ix, habits, user, c.day);
    if (score !== null) { xs.push(c.energy); ys.push(score); }
  }
  const levels = [1, 2, 3, 4, 5].map((e) => {
    const v = ys.filter((_, i) => xs[i] === e);
    return { energy: e, n: v.length, avg: v.length ? v.reduce((a, b) => a + b, 0) / v.length : null };
  });
  return { n: xs.length, r: xs.length >= MIN_ENERGY_DAYS ? pearson(xs, ys) : null, levels };
}

export function averageEffort(ix: Index, h: Habit, user: string, window = 30): number | null {
  const from = addDays(ix.today, -window + 1);
  const v = ix.data.habit_logs.filter((l) => l.habit_id === h.id && l.user_id === user && l.day >= from && l.effort).map((l) => l.effort!);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

/** Společný rytmus: ze dnů, kdy splnil aspoň jeden, kolikrát to dali oba. Záměrně bez údaje, kdo „chyběl“. */
export function rhythm(ix: Index, habits: Habit[], a: string, b: string, from: Day, to: Day) {
  let both = 0, single = 0;
  for (const h of habits) {
    if (h.mode !== 'together') continue;
    for (const d of range(from, to)) {
      const da = isDone(ix.log(h.id, a, d)), db = isDone(ix.log(h.id, b, d));
      if (da && db) both++;
      else if (da || db) {
        if (ix.frozen(da ? b : a, h.id, d)) continue;  // druhý má omluvenku → nesoulad to není
        single++;
      }
    }
  }
  return { both, single, sync: both + single ? both / (both + single) : null };
}

export function rhythmWeeks(ix: Index, habits: Habit[], a: string, b: string, count = 8) {
  const last = monday(ix.today);
  return Array.from({ length: count }, (_, i) => {
    const mon = addDays(last, (i - count + 1) * 7);
    const sun = addDays(mon, 6);
    return { mon, ...rhythm(ix, habits, a, b, mon, sun < ix.today ? sun : ix.today) };
  });
}

// ───────────── Výzvy ─────────────

export function challengeProgress(ix: Index, c: Challenge, users: string[]) {
  const all = range(c.start_day, c.end_day ?? ix.today);
  const logs = ix.data.challenge_logs.filter((l) => l.challenge_id === c.id && l.value > 0);
  const people = users.map((user) => {
    const mine = new Map(logs.filter((l) => l.user_id === user).map((l) => [l.day, l.value]));
    const excused = all.filter((d) => !mine.has(d) && ix.frozen(user, null, d)).length;
    const value = c.kind === 'days' ? mine.size : [...mine.values()].reduce((a, b) => a + b, 0);
    const streak = streaks(all.map((d): State => (mine.has(d) ? 'done' : ix.frozen(user, null, d) ? 'frozen' : d >= ix.today ? 'open' : 'missed')));
    if (c.target === null) return { user, value, target: 0, excused, days: mine, streak, reached: false, ratio: 0 };
    // Freeze sníží cíl jen tehdy, když by se do zbylých dnů nevešel. Součtové cíle (km) nemění.
    const target = c.kind === 'days' && c.scope === 'each' ? Math.max(1, Math.min(c.target, all.length - excused)) : c.target;
    return { user, value, target, excused, days: mine, streak, reached: value >= target, ratio: Math.min(1, value / target) };
  });
  const total = people.reduce((s, p) => s + p.value, 0);
  const slots = all.length * users.length - people.reduce((s, p) => s + p.excused, 0);
  const jointTarget = c.target === null ? 0 : c.kind === 'days' ? Math.max(1, Math.min(c.target, slots)) : c.target;
  const phase = ix.today < c.start_day ? 'upcoming' as const : c.end_day !== null && ix.today > c.end_day ? 'finished' as const : 'active' as const;
  const elapsed = phase === 'upcoming' ? 0 : Math.min(all.length, diffDays(c.start_day, ix.today) + 1);
  const together = all.filter((d) => people.length > 1 && people.every((p) => p.days.has(d))).length;
  return {
    phase, people, total, jointTarget, elapsed, length: all.length, together,
    daysLeft: c.end_day === null ? null : phase === 'finished' ? 0 : diffDays(ix.today, c.end_day) + 1,
    jointRatio: jointTarget ? Math.min(1, total / jointTarget) : 0,
    success: c.target === null ? false : c.scope === 'joint' ? total >= jointTarget : people.every((p) => p.reached),
  };
}
export type ChallengeProgress = ReturnType<typeof challengeProgress>;

// ───────────── Důvody nesplnění ─────────────

export type Goal = { habit_id: string } | { challenge_id: string };
export interface Miss { day: Day; week?: boolean; habit?: Habit; challenge?: Challenge }
export const missGoal = (m: Miss): Goal => (m.habit ? { habit_id: m.habit.id } : { challenge_id: m.challenge!.id });
export const isAbout = (c: DayComment, g: Goal) => ('habit_id' in g ? c.habit_id === g.habit_id : c.challenge_id === g.challenge_id);
export const covers = (c: DayComment, d: Day) => c.day <= d && d <= (c.until ?? c.day);
/** Důvod platný aspoň v jednom dni rozsahu. */
export const reasonFor = (data: Data, user: string, g: Goal, from: Day, to: Day = from) =>
  data.day_comments.find((c) => c.until && c.user_id === user && isAbout(c, g) && c.day <= to && c.until >= from);

/** Co uživatel ten den nesplnil a nenapsal proč. U dneška to, co ještě zbývá. Týdenní cíl se řeší až v neděli. */
export function missesOn(ix: Index, user: string, d: Day): Miss[] {
  const out: Miss[] = [], bad: State[] = d === ix.today ? ['open'] : ['missed', 'partial'];
  for (const habit of ix.data.habits) {
    if (habit.archived_at || !participates(habit, user)) continue;
    const g = { habit_id: habit.id };
    if (habit.weekly_target) {
      if (weekday(d) === 6 && d < ix.today && bad.includes(weekState(ix, habit, user, monday(d)).state) && !reasonFor(ix.data, user, g, monday(d), d)) out.push({ day: d, week: true, habit });
    } else if (bad.includes(dayState(ix, habit, user, d)) && !reasonFor(ix.data, user, g, d)) out.push({ day: d, habit });
  }
  for (const challenge of ix.data.challenges) {
    // Jen výzvy, kde se počítá každý den; jinak je volno v pořádku.
    const daily = challenge.kind === 'days' && challenge.scope === 'each'
      && (challenge.end_day === null || challenge.target! > diffDays(challenge.start_day, challenge.end_day));
    if (!daily || d < challenge.start_day || (challenge.end_day && d > challenge.end_day) || ix.frozen(user, null, d)) continue;
    if (ix.data.challenge_logs.some((l) => l.challenge_id === challenge.id && l.user_id === user && l.day === d && l.value > 0)) continue;
    if (!reasonFor(ix.data, user, { challenge_id: challenge.id }, d)) out.push({ day: d, challenge });
  }
  return out;
}
/** Na starší dny, než kdy důvody přibyly, se appka neptá. */
export const REASONS_SINCE = '2026-12-30';
export const misses = (ix: Index, user: string, since: Day = REASONS_SINCE): Miss[] => {
  const week = addDays(ix.today, -6);
  return range(since > week ? since : week, addDays(ix.today, -1)).flatMap((d) => missesOn(ix, user, d));
};

export interface ReasonGroup { key: string; user: string; from: Day; until: Day; body: string; freeze: boolean; ids: string[]; goals: { habit?: Habit; challenge?: Challenge }[] }
/** Důvody po skupinách: stejný text na stejné dny u víc cílů je jeden záznam. Freeze je taky důvod. Nejnovější první. */
export function reasonGroups(data: Data, freezeText: (f: Freeze) => string): ReasonGroup[] {
  const out = new Map<string, ReasonGroup>();
  const add = (user: string, from: Day, until: Day, body: string, freeze: boolean, id: string, goal: ReasonGroup['goals'][0] | null) => {
    const key = [user, from, until, freeze, body].join('|');
    const g = out.get(key) ?? { key, user, from, until, body, freeze, ids: [], goals: [] };
    g.ids.push(id); if (goal) g.goals.push(goal);
    out.set(key, g);
  };
  for (const c of data.day_comments) {
    if (!c.until) continue;
    const habit = data.habits.find((h) => h.id === c.habit_id), challenge = data.challenges.find((x) => x.id === c.challenge_id);
    if (!habit && !challenge) continue;
    // Jednodenní důvod ztratí smysl, když se cíl nakonec splnil.
    if (habit && c.until === c.day && data.habit_logs.some((l) => l.habit_id === habit.id && l.user_id === c.user_id && l.day === c.day && isDone(l))) continue;
    add(c.user_id, c.day, c.until, c.body, false, c.id, { habit, challenge });
  }
  for (const f of data.freezes) add(f.user_id, f.start_day, f.end_day, freezeText(f), true, f.id, f.habit_id ? { habit: data.habits.find((h) => h.id === f.habit_id) } : null);
  return [...out.values()].sort((a, b) => b.from.localeCompare(a.from) || b.until.localeCompare(a.until));
}
