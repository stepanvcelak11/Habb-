import type { Day } from './types';

// Dny jsou řetězce; aritmetika běží v UTC, aby ji nerozbil přechod na letní čas.
const toMs = (d: Day) => Date.parse(`${d}T00:00:00Z`);
const fromMs = (ms: number): Day => new Date(ms).toISOString().slice(0, 10);

export const today = (now = new Date()): Day =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
export const addDays = (d: Day, n: number): Day => fromMs(toMs(d) + n * 86400000);
export const diffDays = (a: Day, b: Day): number => Math.round((toMs(b) - toMs(a)) / 86400000);
/** 0 = pondělí … 6 = neděle */
export const weekday = (d: Day): number => (new Date(toMs(d)).getUTCDay() + 6) % 7;
export const monday = (d: Day): Day => addDays(d, -weekday(d));
export function range(from: Day, to: Day): Day[] {
  const out: Day[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('cs-CZ', { timeZone: 'UTC', ...o });
const shortF = fmt({ day: 'numeric', month: 'numeric' }), longF = fmt({ weekday: 'long', day: 'numeric', month: 'long' });
const monthF = fmt({ month: 'short' }), fullF = fmt({ day: 'numeric', month: 'long', year: 'numeric' });
export const fmtShort = (d: Day) => shortF.format(toMs(d));
export const fmtLong = (d: Day) => longF.format(toMs(d));
export const fmtFull = (d: Day) => fullF.format(toMs(d));
export const fmtMonth = (d: Day) => monthF.format(toMs(d));
export const WEEKDAYS = ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'];
export const WEEKDAYS_IN = ['v pondělí', 'v úterý', 've středu', 've čtvrtek', 'v pátek', 'v sobotu', 'v neděli'];
