'use client';
import { Lock } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { addDays, fmtLong, fmtMonth, fmtShort, monday, range, WEEKDAYS, WEEKDAYS_IN } from '@/lib/dates';
import { num, pct, plural } from '@/lib/format';
import { averageEffort, byWeekday, dayScore, energyLink, MIN_ENERGY_DAYS, overallSuccess, participates, rhythm, rhythmWeeks, streaks, success, timeline } from '@/lib/metrics';
import type { Profile } from '@/lib/types';
import { useData } from './hooks';
import { cx, Page, Segmented } from './ui';

interface Col { label: string; value: number | null; title: string; strong?: boolean }
/** Sloupce s jednou řadou: hodnota nad vybraným (nebo nejvyšším) sloupcem, detail po klepnutí či najetí. */
function Columns({ cols, color, name }: { cols: Col[]; color: string; name: string }) {
  const [pick, setPick] = useState<number | null>(null);
  return (
    <div><div className="flex h-36 gap-1 border-b border-line" role="group" aria-label={name}>
      {cols.map((c, i) => (
        <button key={i} type="button" aria-label={c.title} onClick={() => setPick(i === pick ? null : i)} onPointerEnter={(e) => { if (e.pointerType === 'mouse') setPick(i); }} onPointerLeave={(e) => { if (e.pointerType === 'mouse') setPick(null); }}
          className="flex min-w-0 flex-1 flex-col items-center justify-end">
          {(pick === null ? c.strong : pick === i) && c.value !== null && <span className="text-[13px] font-semibold whitespace-nowrap">{pct(c.value)}</span>}
          <span className="w-full max-w-6 rounded-t transition-opacity" style={{ height: `${(c.value ?? 0) * 80}%`, minHeight: c.value === null ? 0 : 2, background: color, opacity: pick === null ? (c.strong === false ? .5 : 1) : pick === i ? 1 : .4 }} />
        </button>))}
    </div>
      <div className="flex gap-1 pt-1">{cols.map((c, i) => <span key={i} className="min-w-0 flex-1 text-center text-[13px] text-muted">{c.label}</span>)}</div>
      <p className="mt-1 min-h-6 text-sm text-muted" aria-live="polite">{pick !== null && cols[pick].title}</p></div>
  );
}

function Heatmap({ p, color }: { p: Profile; color: string }) {
  const { ix, shared: habits, today } = useData();
  const box = useRef<HTMLDivElement>(null);
  const [pick, setPick] = useState<string>(today);
  const first = habits.reduce((m, h) => (h.start_day < m ? h.start_day : m), today);
  const from = monday(first > addDays(today, -7 * 17) ? addDays(today, -7 * 17) : first < addDays(today, -364) ? addDays(today, -364) : first);
  const all = useMemo(() => range(from, today).map((d) => ({ d, ...dayScore(ix, habits, p.id, d) })), [ix, habits, p.id, from, today]);
  useLayoutEffect(() => { box.current!.scrollLeft = box.current!.scrollWidth; }, [p.id]);
  const fill = (s: number | null) => (s === null ? undefined : s === 0 ? 'var(--line)' : `color-mix(in oklab, ${color} ${[30, 52, 76, 100][Math.min(3, Math.ceil(s * 4) - 1)]}%, var(--bg))`);
  const sel = all.find((x) => x.d === pick);
  return (
    <div>
      <div className="flex gap-2"><div className="grid grid-rows-7 gap-[3px] pt-5 text-[11px] leading-[17px] text-muted">{WEEKDAYS.map((w, i) => <span key={w}>{i % 2 ? '' : w}</span>)}</div>
        <div ref={box} className="no-bar min-w-0 flex-1 overflow-x-auto"><div className="grid grid-flow-col grid-rows-[17px_repeat(7,17px)] justify-start gap-[3px]">
          {all.map((x, i) => <Cell key={x.d} month={i % 7 === 0 && (i === 0 || x.d.slice(5, 7) !== addDays(x.d, -7).slice(5, 7)) ? fmtMonth(x.d) : i % 7 === 0 ? '' : null}>
            <button type="button" tabIndex={-1} aria-label={fmtShort(x.d)} onClick={() => setPick(x.d)} onPointerEnter={(e) => { if (e.pointerType === 'mouse') setPick(x.d); }}
              className={cx('size-[17px] rounded-[4px]', x.frozen && 'hatch', x.score === null && !x.frozen && 'border border-line', pick === x.d && 'outline-2 outline-ink')} style={{ background: x.frozen ? undefined : fill(x.score) }} /></Cell>)}
        </div></div></div>
      <p className="mt-2 min-h-6 text-sm" aria-live="polite">{sel && <><b className="inline-block first-letter:uppercase">{fmtLong(sel.d)}</b>: {sel.frozen ? 'freeze' : sel.due ? `${sel.done} z ${sel.due} ${plural(sel.due, 'návyku', 'návyků', 'návyků')}` : 'nic v plánu'}</>}</p>
      <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted"><span className="flex items-center gap-1">nic {[0, .2, .5, .7, 1].map((s) => <i key={s} className="size-3 rounded-[3px]" style={{ background: fill(s) }} />)} vše</span>
        <span className="flex items-center gap-1.5"><i className="hatch size-3 rounded-[3px]" />freeze</span></p>
    </div>
  );
}
const Cell = ({ month, children }: { month: string | null; children: React.ReactNode }) =>
  <>{month !== null && <span className="row-start-1 w-[17px] overflow-visible text-[11px] leading-[17px] whitespace-nowrap text-muted">{month}</span>}{children}</>;

function Rhythm({ partner }: { partner: Profile }) {
  const { ix, shared: habits, me, today } = useData();
  const r = rhythm(ix, habits, me.id, partner.id, addDays(today, -29), today);
  const weeks = rhythmWeeks(ix, habits, me.id, partner.id);
  const max = Math.max(1, ...weeks.map((w) => w.both + w.single));
  const [pick, setPick] = useState(weeks.length - 1);
  const w = weeks[pick];
  const half = (a: number, b: number) => { const v = weeks.slice(a, b).reduce((s, x) => ({ b: s.b + x.both, t: s.t + x.both + x.single }), { b: 0, t: 0 }); return v.t >= 5 ? v.b / v.t : null; };
  const before = half(0, 4), now = half(4, 8), diff = before !== null && now !== null ? now - before : 0;
  if (r.sync === null) return <p className="text-on-field-muted">Jakmile oba začnete plnit společné návyky, uvidíte tu, jak často se potkáte ve stejný den.</p>;
  return (
    <div>
      <p className="text-[17px]"><b className="mr-2 align-[-4px] text-5xl font-bold tracking-tight">{pct(r.sync)}</b></p>
      <p className="mt-2 max-w-prose">Tak často jste za 30 dní splnili společný návyk <b>oba ve stejný den</b>. {diff > .05 ? 'Poslední měsíc se potkáváte častěji než ten předchozí.' : diff < -.05 ? 'Poslední měsíc se trochu míjíte. Zkuste si dát jeden společný čas.' : 'Držíte stejné tempo jako předchozí měsíc.'}</p>
      <div className="mt-4 flex h-28 items-end gap-1 border-b border-field-2" role="group" aria-label="Společné splnění po týdnech">
        {weeks.map((x, i) => (
          <button key={x.mon} type="button" aria-label={`Týden od ${fmtShort(x.mon)}: oba ${x.both}×, jeden ${x.single}×`} aria-pressed={i === pick} onClick={() => setPick(i)} className={cx('flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-0.5', i !== pick && 'opacity-65')}>
            <span className="w-full max-w-6 rounded-t bg-[#5f8a7a]" style={{ height: `${(x.single / max) * 96}%` }} />
            <span className={cx('w-full max-w-6 bg-[#fdf6e3]', !x.single && 'rounded-t')} style={{ height: `${(x.both / max) * 96}%` }} /></button>))}
      </div>
      <div className="flex gap-1 pt-1 text-[12px] text-on-field-muted">{weeks.map((x) => <span key={x.mon} className="min-w-0 flex-1 text-center">{fmtShort(x.mon).replace(/\s/g, '')}</span>)}</div>
      <p className="mt-2 flex flex-wrap gap-x-4 text-sm"><span className="flex items-center gap-1.5"><i className="size-3 rounded-[3px] bg-[#fdf6e3]" />oba ve stejný den ({w.both}×)</span><span className="flex items-center gap-1.5"><i className="size-3 rounded-[3px] bg-[#5f8a7a]" />jen jeden ({w.single}×)</span></p>
    </div>
  );
}

export function Stats() {
  const { ix, habits, shared, me, partner } = useData();
  const [who, setWho] = useState<'me' | 'partner'>('me');
  const p = who === 'partner' && partner ? partner : me;
  const color = p === me ? 'var(--me)' : 'var(--partner)';
  const mine = habits.filter((h) => participates(h, p.id));
  const ok = overallSuccess(ix, shared, p.id);
  const wd = byWeekday(ix, shared, p.id);
  const en = energyLink(ix, shared, p.id);
  const rows = useMemo(() => mine.map((h) => ({ h, s: streaks(timeline(ix, h, p.id)), ok: success(ix, h, p.id), effort: averageEffort(ix, h, p.id) })), [ix, p.id]); // eslint-disable-line
  const daily = rows.filter((r) => r.h.mode !== 'private' && !r.h.weekly_target && r.s.average !== null);
  const avg = daily.length ? daily.reduce((a, r) => a + r.s.average!, 0) / daily.length : null;
  const low = weighted(en.levels.slice(0, 2)), high = weighted(en.levels.slice(3));
  const h2 = 'mb-2 text-lg font-bold';
  return (
    <Page title="Statistiky" field={partner ? <Rhythm partner={partner} /> : <p className="text-on-field-muted">Společný rytmus se ukáže, až se parťák připojí.</p>}>
      {partner && <div className="mb-6"><Segmented label="Čí statistiky" value={who} onChange={setWho} options={[['me', me.display_name], ['partner', partner.display_name]]} /></div>}
      <div className="grid grid-cols-1 gap-x-10 gap-y-8 md:grid-cols-2 [&>*]:min-w-0">
        <section className="grid grid-cols-2 gap-4 md:col-span-2">
          <div><b className="block text-4xl font-bold tracking-tight">{pct(ok.rate)}</b><span className="text-[15px] text-muted">splněno za 30 dní{ok.frozenDays > 0 && `, bez ${ok.frozenDays} ${plural(ok.frozenDays, 'dne', 'dnů', 'dnů')} freeze`}</span></div>
          <div><b className="block text-4xl font-bold tracking-tight">{avg === null ? '–' : num(avg)}</b><span className="text-[15px] text-muted">{avg === null ? 'průměrná série' : `${plural(Math.round(avg * 10) / 10, 'den', 'dny', 'dní')} trvá průměrná série`}</span></div>
        </section>
        <section className="md:col-span-2"><h2 className={h2}>Kalendář</h2><Heatmap p={p} color={color} /></section>
        <section><h2 className={h2}>{wd.best === null ? 'Dny v týdnu' : `Nejlíp to jde ${WEEKDAYS_IN[wd.best]}`}</h2>
          {wd.best === null ? <p className="text-muted">Po dvou týdnech záznamů tu bude vidět, který den ti sedí.</p>
            : <Columns name="Úspěšnost podle dne v týdnu" color={color} cols={wd.values.map((v, i) => ({ label: WEEKDAYS[i], value: v, strong: i === wd.best, title: `${WEEKDAYS_IN[i][0].toUpperCase()}${WEEKDAYS_IN[i].slice(1)} průměrně ${pct(v)} návyků (90 dní)` }))} />}</section>
        <section><h2 className={h2}>Energie a plnění</h2>
          {en.r === null ? <p className="text-muted">{en.n < MIN_ENERGY_DAYS ? `Zatím je zapsaná energie u ${en.n} dnů, porovnání se ukáže od ${MIN_ENERGY_DAYS}.` : 'Energie nebo plnění se zatím nemění, není co porovnat.'}</p> : <>
            <Columns name="Splněno podle energie dne" color={color} cols={en.levels.map((l) => ({ label: String(l.energy), value: l.avg, strong: undefined, title: `Energie ${l.energy}: ${pct(l.avg)} návyků, ${l.n} ${plural(l.n, 'den', 'dny', 'dní')}` }))} />
            <p className="text-[15px]">{Math.abs(en.r) < .2 ? 'Na energii skoro nezáleží, plníš podobně v dobré i slabé dny.' : en.r > 0 ? 'V energických dnech splníš víc.' : 'Víc splníš v dnech, kdy energie moc nemáš.'}{low !== null && high !== null && ` S malou energií ${pct(low)}, s velkou ${pct(high)}.`} <span className="text-muted">Korelace {num(en.r)} z {en.n} dnů.</span></p></>}</section>
        <section className="md:col-span-2"><h2 className={h2}>Jednotlivé návyky</h2>
          <div className="-mx-4 overflow-x-auto px-4"><table className="w-full min-w-[420px] text-[15px] tabular-nums [&_td]:py-2.5 [&_td]:text-right [&_td:first-child]:text-left [&_th]:pb-1.5 [&_th]:text-right [&_th]:text-[13px] [&_th]:font-normal [&_th]:text-muted [&_th:first-child]:text-left">
            <thead><tr><th>Návyk</th><th>30 dní</th><th>Série</th><th>Průměr</th><th>Nejdelší</th><th>Dřina</th></tr></thead>
            <tbody>{rows.map(({ h, s, ok: o, effort }) => { const u = h.weekly_target ? ' týd.' : ''; return <tr key={h.id} className="border-t border-line"><td className="pr-3 font-semibold">{h.title}{h.mode === 'private' && <Lock size={13} className="ml-1.5 inline text-muted" aria-label="soukromý" />}</td><td>{pct(o.rate)}</td><td>{s.current}{u}</td><td>{s.average === null ? '–' : num(s.average) + u}</td><td>{s.best}{u}</td><td>{effort === null ? '–' : num(effort)}</td></tr>; })}</tbody></table></div>
          {!rows.length && <p className="text-muted">Zatím žádné návyky.</p>}
          <p className="mt-2 text-sm text-muted">Freeze dny se do procent nepočítají a série nepřeruší. Návyky s týdenním cílem mají sérii v týdnech.{mine.some((h) => h.mode === 'private') && ' Soukromé návyky jsou jen v téhle tabulce, do souhrnů nahoře se nepočítají.'}</p></section>
      </div>
    </Page>
  );
}
function weighted(l: { n: number; avg: number | null }[]) {
  const n = l.reduce((a, x) => a + x.n, 0);
  return n ? l.reduce((a, x) => a + (x.avg ?? 0) * x.n, 0) / n : null;
}
