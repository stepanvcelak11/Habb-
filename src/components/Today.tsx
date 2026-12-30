'use client';
import { BellRing, Check, ChevronRight, Lock, MessageCircle, PenLine, Plus, Settings, Snowflake } from 'lucide-react';
import { useState } from 'react';
import { buzz, freezeSpan, logHabit, markCommentsSeen, REASONS, setEnergy, targetText, unseenComments } from '@/lib/actions';
import { addDays, fmtLong, fmtShort, monday, range, WEEKDAYS, weekday } from '@/lib/dates';
import { num, plural } from '@/lib/format';
import { challengeProgress, dayScore, dayState, type Index, isDone, misses, missesOn, participates, reasonFor, streaks, timeline, weekState } from '@/lib/metrics';
import { send, toast } from '@/lib/store';
import { store } from '@/lib/storage';
import type { Challenge, Day, DayComment, Habit } from '@/lib/types';
import { ChallengeCard, ChallengeSheet } from './Challenges';
import { FreezeSheet } from './Freeze';
import { Guide } from './Guide';
import { HabitForm } from './HabitForm';
import { CommentCount } from './Comments';
import { HabitSheet } from './HabitSheet';
import { ReasonGate, ReasonSheet } from './Reasons';
import { useData } from './hooks';
import { HabitIcon } from './icons';
import { Button, cx, IconButton, Page, Scale } from './ui';

/** Dva kruhy se plní tím, co dnes kdo splnil; překryv je společná část. */
function Circles({ me, partner, names }: { me: Score; partner: Score | null; names: [string, string] }) {
  const r = 78, y = 88, xs = [102, 214] as const;
  const level = (s: Score | null, x: number, color: string, id: string) => {
    const ratio = s?.score ?? 0;
    return <g>
      <clipPath id={id}><circle cx={x} cy={y} r={r} /></clipPath>
      <circle cx={x} cy={y} r={r} fill="var(--field-2)" />
      <g clipPath={`url(#${id})`}><rect className="level" x={x - r} y={y - r} width={2 * r} height={2 * r} fill={color} style={{ transform: `translateY(${(1 - ratio) * 2 * r}px)` }} /></g>
    </g>;
  };
  const both = Math.min(me.score ?? 0, partner?.score ?? 0);
  const label = (s: Score | null, x: number, name: string) => <g textAnchor="middle" fill="#fff" style={{ paintOrder: 'stroke' }} stroke="rgb(8 36 28 / .55)" strokeWidth={4} strokeLinejoin="round">
    <text x={x} y={y + 6} fontSize={30} fontWeight={750}>{!s ? '?' : s.frozen ? 'Freeze' : s.due ? `${s.done}/${s.due}` : '–'}</text>
    <text x={x} y={y + 27} fontSize={14} fontWeight={600}>{name.length > 10 ? `${name.slice(0, 9)}…` : name}</text></g>;
  return (
    <svg viewBox="0 0 316 176" className="mx-auto block w-full max-w-60" role="img"
      aria-label={`${names[0]}: ${me.done} z ${me.due}. ${partner ? `${names[1]}: ${partner.done} z ${partner.due}.` : ''}`}>
      {level(me, xs[0], '#2c9d78', 'c-me')}
      {level(partner, xs[1], '#d9783c', 'c-pa')}
      <clipPath id="c-both"><circle cx={xs[1]} cy={y} r={r} clipPath="url(#c-me)" /></clipPath>
      <g clipPath="url(#c-both)"><rect className="level" x={xs[0] - r} y={y - r} width={300} height={2 * r} fill="#fdf6e3" style={{ transform: `translateY(${(1 - both) * 2 * r}px)` }} /></g>
      {label(me, xs[0] - 22, names[0])}{label(partner, xs[1] + 22, names[1])}
    </svg>
  );
}
type Score = ReturnType<typeof dayScore>;

function WeekStrip({ ix, habits, day, onPick, me, partner }: { ix: Index; habits: Habit[]; day: Day; onPick: (d: Day) => void; me: string; partner?: string }) {
  return (
    <div className="mt-3 grid grid-cols-7 gap-1">
      {range(addDays(ix.today, -6), ix.today).map((d) => {
        const mark = (u: string, color: string) => {
          const s = dayScore(ix, habits, u, d);
          return s.frozen ? <span className="hatch size-2.5 rounded-full" /> :
            <span className="relative size-2.5 overflow-hidden rounded-full bg-field-2"><span className={cx('absolute inset-x-0 bottom-0', color)} style={{ height: `${(s.score ?? 0) * 100}%` }} /></span>;
        };
        return (
          <button key={d} type="button" onClick={() => onPick(d)} aria-pressed={d === day} aria-label={fmtLong(d)}
            className={cx('flex min-h-15 flex-col items-center justify-center gap-0.5 rounded-xl text-sm', d === day ? 'bg-on-field text-field dark:text-[#0e1311]' : 'text-on-field-muted')}>
            <span className="text-[13px]">{WEEKDAYS[weekday(d)]}</span><span className="font-bold">{Number(d.slice(8))}</span>
            <span className="flex gap-0.5">{mark(me, 'bg-[#35b88d]')}{partner && mark(partner, 'bg-[#ee8a4c]')}</span>
          </button>
        );
      })}
    </div>
  );
}

function HabitRow({ h, day, onOpen }: { h: Habit; day: Day; onOpen: () => void }) {
  const { ix, snap, me, partner } = useData();
  const mine = participates(h, me.id);
  const who = mine ? me.id : h.owner_id;
  const log = ix.log(h.id, who, day), done = isDone(log), value = log?.value ?? 0, target = log?.target ?? h.target;
  const state = dayState(ix, h, who, day);
  const week = h.weekly_target ? weekState(ix, h, who, monday(day)) : null;
  const run = streaks(timeline(ix, h, who)).current;
  const theirs = h.mode === 'together' && partner ? ix.log(h.id, partner.id, day) : undefined;
  const theirState = h.mode === 'together' && partner ? dayState(ix, h, partner.id, day) : null;

  const status = state === 'frozen' ? 'Freeze, dnes se nepočítá'
    : h.kind !== 'binary' && (value > 0 || !h.weekly_target) ? `${num(value)} z ${num(target)} ${h.unit}`
    : week ? '' : targetText(h);
  const weekText = week && (week.need === 0 ? 'týden je omluvený' : `${week.done} z ${week.need} tento týden`);
  const runText = run > 1 ? `${run} ${h.weekly_target ? plural(run, 'týden', 'týdny', 'týdnů') : plural(run, 'den', 'dny', 'dní')} v sérii` : '';

  // Kdo nesplnil a napsal proč, má důvod přímo v řádku.
  const why = [who, ...(h.mode === 'together' && partner ? [partner.id] : [])].flatMap((u) => {
    const c = isDone(ix.log(h.id, u, day)) ? undefined : reasonFor(snap, u, { habit_id: h.id }, day);
    return c ? [{ u, text: c.body }] : [];
  });

  const tap = () => {
    buzz();
    const next = h.kind === 'count' ? value + 1 : done ? 0 : target;
    logHabit(h, day, next);
  };
  return (
    <li className="border-b border-line last:border-0">
      <div className="flex items-center gap-3 py-2.5">
        <button type="button" onClick={onOpen} className="flex min-h-13 min-w-0 flex-1 items-center gap-3 text-left">
          <span className={cx('grid size-11 shrink-0 place-items-center rounded-xl', state === 'frozen' ? 'hatch text-ink' : mine ? 'bg-me-soft text-me' : 'bg-partner-soft text-partner')}><HabitIcon name={h.icon} /></span>
          <span className="min-w-0">
            <span className="block font-semibold [overflow-wrap:anywhere]">{h.title}</span>
            <span className="block text-sm text-muted">{[status, weekText, runText].filter(Boolean).join(' · ')} <CommentCount goal={{ habit_id: h.id }} day={day} /></span>
            {why.map((x) => <span key={x.u} className="line-clamp-2 block text-sm"><b className={x.u === me.id ? 'text-me' : 'text-partner'}>{x.u === me.id ? 'Tvůj důvod' : partner?.display_name}:</b> {x.text}</span>)}
          </span>
        </button>
        {theirState && partner && (
          <span className="grid w-12 shrink-0 place-items-center"><span title={partner.display_name} aria-label={`${partner.display_name}: ${isDone(theirs) ? 'splněno' : theirState === 'frozen' ? 'freeze' : 'zatím ne'}`} role="img"
            className={cx('grid size-7 shrink-0 place-items-center rounded-full text-[13px] font-bold', theirState === 'frozen' ? 'hatch text-ink' : isDone(theirs) ? 'bg-partner text-[#1d0c03]' : 'border-2 border-dashed border-line text-muted')}>
            {theirState === 'frozen' ? <Snowflake size={14} /> : isDone(theirs) ? <Check size={16} strokeWidth={3} /> : partner.display_name.slice(0, 1)}
          </span></span>
        )}
        {mine ? (
          <button type="button" onClick={tap} aria-pressed={done} aria-label={h.kind === 'count' ? `${h.title}: přidat 1` : done ? `${h.title}: zrušit splnění` : `${h.title}: splnit`}
            className={cx('relative grid size-13 shrink-0 place-items-center overflow-hidden rounded-full border-2 transition active:scale-90', done ? 'pop border-me bg-me text-white dark:text-[#06130d]' : 'border-me text-me')}>
            {!done && value > 0 && <span className="absolute inset-x-0 bottom-0 bg-me-soft" style={{ height: `${(value / target) * 100}%` }} />}
            <span className="relative">{h.kind === 'count' && !done ? <Plus size={24} strokeWidth={2.5} /> : <Check size={26} strokeWidth={3} className={done ? '' : 'opacity-35'} />}</span>
          </button>
        ) : <span className={cx('shrink-0 text-sm font-semibold', done ? 'text-ink' : 'text-muted')}>{done ? 'Splněno' : 'Zatím ne'}</span>}
      </div>
    </li>
  );
}

function PingButton() {
  const { partner } = useData();
  const [last, setLast] = useState(() => store.get<number>('habb:ping') ?? 0);
  const cooling = Date.now() - last < 60_000;
  return (
    <Button tone="soft" className="w-full px-3" disabled={!partner || cooling} onClick={() => {
      buzz(); send({ kind: 'ping', body: 'Potřebuju nakopnout!' });
      setLast(Date.now()); store.set('habb:ping', Date.now()); setTimeout(() => setLast((l) => l - 1), 60_000);
      toast(`${partner!.display_name} o tobě ví.`);
    }}><BellRing size={20} className="text-partner" />{cooling ? 'Ping odeslán' : 'Potřebuju nakopnout'}</Button>
  );
}

export function Today({ openSettings }: { openSettings: () => void }) {
  const { snap, ix, today, habits, shared, me, partner } = useData();
  const [picked, setDay] = useState<Day | null>(null);          // null = drž se dneška i po půlnoci
  const day = picked && picked >= addDays(today, -6) && picked < today ? picked : today;
  const [open, setOpen] = useState<{ h: Habit; day: Day } | null>(null);
  const [challenge, setChallenge] = useState<{ c: Challenge; day: Day } | null>(null);
  const [sheet, setSheet] = useState<'freeze' | 'new' | 'reason' | null>(null);
  const [freezeDay, setFreezeDay] = useState<Day | null>(null);
  const [guide, setGuide] = useState(() => !store.get('habb:guide'));
  const energy = snap.day_checkins.find((c) => c.user_id === me.id && c.day === day)?.energy ?? null;
  const freezes = snap.freezes.filter((f) => f.start_day <= day && day <= f.end_day);
  const groups: [string, Habit[]][] = [
    ['Společné', habits.filter((h) => h.mode === 'together')],
    ['Jen moje', habits.filter((h) => h.mode === 'solo' && h.owner_id === me.id)],
    ['Soukromé', habits.filter((h) => h.mode === 'private')],
    [`${partner?.display_name ?? 'Parťák'} si plní`, habits.filter((h) => h.mode === 'solo' && h.owner_id !== me.id)],
  ];
  // Nepřečtené komentáře parťáka: nejnovější za každý cíl a den, nejvýš tři. Stejný důvod u víc cílů je jeden.
  const groupKey = (n: DayComment) => (n.until ? `${n.day}|${n.until}|${n.body}` : `${n.habit_id}|${n.challenge_id}|${n.day}`);
  const fresh = unseenComments(snap.day_comments).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const news = fresh.filter((n, i) => fresh.findIndex((x) => groupKey(x) === groupKey(n)) === i)
    .map((n) => ({ n, all: fresh.filter((x) => groupKey(x) === groupKey(n)), h: habits.find((x) => x.id === n.habit_id), c: snap.challenges.find((x) => x.id === n.challenge_id) }))
    .filter((x) => x.h || x.c).slice(0, 3);
  const missing = misses(ix, me.id);
  const left = missesOn(ix, me.id, today);
  const challenges = snap.challenges.filter((c) => {
    const p = challengeProgress(ix, c, [me.id]);
    return p.phase === 'active' || (p.phase === 'finished' && c.end_day! >= addDays(today, -5));
  });
  return (
    <Page title={day === today ? fmtLong(day) : `Zpětně: ${fmtLong(day)}`} actions={<IconButton onClick={openSettings} aria-label="Nastavení"><Settings size={22} /></IconButton>}
      field={<>
        <Circles me={dayScore(ix, shared, me.id, day)} partner={partner && dayScore(ix, shared, partner.id, day)} names={[me.display_name, partner?.display_name ?? 'Parťák']} />
        <WeekStrip ix={ix} habits={shared} day={day} onPick={(d) => setDay(d === today ? null : d)} me={me.id} partner={partner?.id} />
      </>}>
      {!partner && (
        <button type="button" onClick={openSettings} className="mb-5 flex w-full items-center gap-3 rounded-2xl bg-partner-soft p-4 text-left">
          <span className="flex-1"><b className="block">Pozvi parťáka</b><span className="text-sm">Kód dvojice: <b className="tracking-wider">{snap.pair?.invite_code}</b></span></span><ChevronRight size={20} />
        </button>
      )}
      {!missing.length && news.map(({ n, all, h, c }) => (
        <button key={n.id} type="button" onClick={() => { markCommentsSeen(all.map((x) => x.id)); if (h) setOpen({ h, day: n.day }); else setChallenge({ c: c!, day: n.day }); }} className="mb-3 flex min-h-12 w-full items-center gap-3 rounded-2xl bg-partner-soft px-4 py-2 text-left text-[15px]">
          <MessageCircle size={20} className="shrink-0 text-partner" /><span className="min-w-0 flex-1"><b className="block truncate">{partner?.display_name}: {all.length > 1 ? `důvod (${all.length} ${plural(all.length, 'cíl', 'cíle', 'cílů')})` : (h ?? c)!.title}{n.day !== today && `, ${n.day === addDays(today, -1) ? 'včera' : fmtShort(n.day)}`}</b><span className="block truncate text-sm">{n.body}</span></span><ChevronRight size={20} className="shrink-0" /></button>))}
      {missing.length > 0 ? <ReasonGate misses={missing} onFreeze={(d) => setFreezeDay(d)} /> : <>
      {day !== today && <Button tone="soft" className="mb-4 w-full" onClick={() => setDay(null)}>Zpět na dnešek</Button>}
      {freezes.map((f) => (
        <p key={f.id} className="mb-3 flex items-center gap-3 rounded-2xl bg-ice-soft px-4 py-3 text-[15px]"><Snowflake size={20} className="shrink-0 text-ice" />
          <span><b>{f.user_id === me.id ? 'Máš freeze' : `${partner?.display_name} má freeze`}</b> ({REASONS[f.reason].toLowerCase()}, {freezeSpan(f, fmtShort)}){f.habit_id && ` pro ${habits.find((h) => h.id === f.habit_id)?.title ?? 'jeden návyk'}`}</span></p>
      ))}
      {habits.length === 0 && (
        <div className="rounded-2xl bg-surface p-6 text-center"><p className="font-semibold">Zatím tu nejsou žádné návyky</p>
          <p className="mt-1 text-muted">Začněte jedním, který zvládnete i ve špatný den.</p><Button className="mt-4" onClick={() => setSheet('new')}><Plus size={20} />Přidat návyk</Button></div>
      )}
      {groups.map(([name, list]) => list.length > 0 && (
        <section key={name} className="mb-6"><h2 className="mb-1 flex items-center gap-2 text-lg font-bold">{name}{name === 'Soukromé' && <span className="flex items-center gap-1 text-sm font-normal text-muted"><Lock size={14} />vidíš jen ty</span>}
            {name === 'Společné' && partner && <span className="ml-auto flex gap-3 text-center text-[13px] font-semibold"><span className="w-12 truncate text-partner">{partner.display_name}</span><span className="w-13 text-me">Já</span></span>}</h2>
          <ul>{list.map((h) => <HabitRow key={h.id + day} h={h} day={day} onOpen={() => setOpen({ h, day })} />)}</ul></section>
      ))}
      {challenges.length > 0 && (
        <section className="mb-6"><h2 className="mb-2 text-lg font-bold">Výzvy</h2>
          <div className="grid gap-3">{challenges.map((c) => <ChallengeCard key={c.id} c={c} day={day} onOpen={() => setChallenge({ c, day })} />)}</div></section>
      )}
      <div className="mb-6 grid gap-2">
        {day === today && left.length > 0 && <Button tone="soft" className="w-full" onClick={() => setSheet('reason')}><PenLine size={19} className="text-me" />Dnes něco nesplním</Button>}
        <PingButton />
        <Button tone="soft" className="w-full" onClick={() => setSheet('freeze')}><Snowflake size={20} className="text-ice" />Omluvit dny (Freeze)</Button>
      </div>
      <p className="text-[15px] font-semibold">Kolik máš {day === today ? 'dnes' : 'ten den'} energie? <span className="font-normal text-muted">Nepovinné</span></p>
      <Scale label="Energie dne" low="málo" high="hodně" value={energy} onChange={(v) => setEnergy(day, v)} />
      </>}
      {open && <HabitSheet h={open.h} day={open.day} onClose={() => setOpen(null)} />}
      {challenge && <ChallengeSheet c={challenge.c} day={challenge.day} onClose={() => setChallenge(null)} />}
      {(sheet === 'freeze' || freezeDay) && <FreezeSheet day={freezeDay ?? day} onClose={() => { setSheet(null); setFreezeDay(null); }} />}
      {sheet === 'reason' && <ReasonSheet day={today} items={left} onFreeze={() => setSheet('freeze')} onClose={() => setSheet(null)} />}
      {guide && <Guide onClose={() => { store.set('habb:guide', 1); setGuide(false); }} />}
      {sheet === 'new' && <HabitForm onClose={() => setSheet(null)} />}
    </Page>
  );
}
