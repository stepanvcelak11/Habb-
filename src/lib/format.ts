export const plural = (n: number, one: string, few: string, many: string) =>
  !Number.isInteger(n) ? few : n === 1 ? one : n >= 2 && n <= 4 ? few : many;
const nf = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 1 });
export const num = (n: number) => nf.format(n);
export const pct = (r: number | null) => (r === null ? '–' : `${Math.round(r * 100)}\u00a0%`);
export const days = (n: number) => `${num(n)} ${plural(n, 'den', 'dny', 'dní')}`;
export const weeks = (n: number) => `${num(n)} ${plural(n, 'týden', 'týdny', 'týdnů')}`;
/** Číslo z českého zápisu („5,5“); null = nečitelné */
export const parseNum = (s: string): number | null => {
  const t = s.replace(/[\s\u00a0]/g, '').replace(',', '.');
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null;
};
