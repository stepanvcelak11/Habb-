'use client';
import { Check, ChevronRight, MessageCircle, Snowflake } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { addReason, buzz, logChallenge, logHabit, markCommentsSeen, REASONS, replyInChat, unseenComments } from '@/lib/actions';
import { addDays, fmtLong, fmtShort } from '@/lib/dates';
import { type Goal, type Miss, missGoal, reasonFor, reasonGroups, type ReasonGroup } from '@/lib/metrics';
import type { Challenge, Day, Habit } from '@/lib/types';
import { useData } from './hooks';
import { HabitIcon } from './icons';
import { Button, cx, ReplyButton, Segmented, Sheet } from './ui';

const QUICK = ['Akce', 'Nebyl čas', 'Nemoc', 'Zapomenuto', 'Nechtělo se mi'];
const SPAN: [number, string][] = [[0, 'Jen ten den'], [1, '+ 1 den'], [2, '+ 2 dny'], [3, '+ 3 dny'], [7, '+ týden']];
const chip = (on: boolean) => cx('min-h-11 rounded-xl px-3.5 text-[15px] font-semibold', on ? 'bg-me-soft text-ink ring-2 ring-me' : 'bg-surface text-muted');
const keyOf = (m: Miss) => (m.habit ?? m.challenge)!.id;

/** Jeden důvod pro víc cílů najednou, případně i na další dny dopředu. */
function ReasonForm({ day, items, onFreeze, onDone }: { day: Day; items: Miss[]; onFreeze: () => void; onDone?: () => void }) {
  const { today } = useData();
  const [off, setOff] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [span, setSpan] = useState(0);
  const chosen = items.filter((m) => !off.includes(keyOf(m)));
  const until = addDays(day, span);
  const save = () => {
    for (const m of chosen) addReason(missGoal(m), day, until, text);
    setText(''); setSpan(0); setOff([]);
    onDone?.();
  };
  const done = (m: Miss) => {
    buzz();
    if (m.habit) logHabit(m.habit, day, m.habit.target); else logChallenge(m.challenge!, day, 1);
    if (items.length === 1) onDone?.();
  };
  return (
    <div>
      <ul className="mb-5">{items.map((m) => {
        const g = (m.habit ?? m.challenge)!, on = !off.includes(g.id);
        return <li key={g.id} className="flex items-center gap-2 border-b border-line py-1.5 last:border-0">
          <label className="flex min-h-12 min-w-0 flex-1 items-center gap-3"><input type="checkbox" className="size-5 shrink-0 accent-(--me)" checked={on} onChange={() => setOff(on ? [...off, g.id] : off.filter((x) => x !== g.id))} />
            <HabitIcon name={g.icon} className="shrink-0 text-muted" /><span className="min-w-0"><span className="block font-semibold [overflow-wrap:anywhere]">{g.title}</span>{m.week && <span className="block text-sm text-muted">za celý týden</span>}</span></label>
          {!m.week && <Button tone="soft" className="min-h-11 shrink-0 px-3 text-sm" aria-label={`${g.title}: splněno`} onClick={() => done(m)}><Check size={16} strokeWidth={3} className="text-me" />Splněno</Button>}
        </li>;
      })}</ul>
      <h3 className="mb-2 font-bold">Proč to nevyšlo?</h3>
      <div className="mb-2 flex flex-wrap gap-2">{QUICK.map((q) => <button key={q} type="button" className={chip(text === q)} onClick={() => setText(q)}>{q}</button>)}</div>
      <textarea rows={2} maxLength={500} aria-label="Důvod" className="field-input w-full resize-none" placeholder="Nebo napiš vlastními slovy" value={text} onChange={(e) => setText(e.target.value)} />
      <h3 className="mt-5 mb-2 font-bold">Jak dlouho to platí?</h3>
      <div role="radiogroup" aria-label="Jak dlouho to platí" className="flex flex-wrap gap-2">{SPAN.map(([n, t]) => <button key={n} type="button" role="radio" aria-checked={span === n} className={chip(span === n)} onClick={() => setSpan(n)}>{n === 0 && day === today ? 'Jen dnes' : t}</button>)}</div>
      {span > 0 && <p className="mt-2 text-[15px]">Platí do: <b>{fmtLong(until)}</b>. Do té doby se na tyhle cíle nebudeme ptát.</p>}
      <Button className="mt-5 w-full" disabled={!text.trim() || !chosen.length} onClick={save}>{!text.trim() ? 'Doplň důvod' : !chosen.length ? 'Vyber aspoň jeden cíl' : 'Uložit důvod'}</Button>
      <p className="mt-5 text-sm text-muted">Důvod sérii nezachrání. Při nemoci nebo cestě použij Freeze, ten dny omluví a série poběží dál.</p>
      <button type="button" onClick={onFreeze} className="flex min-h-11 items-center gap-2 text-[15px] font-semibold"><Snowflake size={18} className="text-ice" />Použít Freeze</button>
    </div>);
}

/** Dokud chybí důvod za minulé dny, stojí místo dnešního seznamu. Jde se od nejstaršího dne. */
export function ReasonGate({ misses, onFreeze }: { misses: Miss[]; onFreeze: (d: Day) => void }) {
  const { today } = useData();
  const day = misses[0].day, left = new Set(misses.map((m) => m.day)).size;
  return (
    <section>
      <h2 className="text-xl font-bold">{day === addDays(today, -1) ? 'Včera něco nevyšlo' : `Nevyšlo: ${fmtLong(day)}`}</h2>
      <p className="mt-1 mb-3 text-muted">Napiš proč, nebo to označ jako splněné. Pak se otevře dnešek.{left > 1 && ` Zbývají dny: ${left}.`}</p>
      <ReasonForm key={day} day={day} items={misses.filter((m) => m.day === day)} onFreeze={() => onFreeze(day)} />
    </section>);
}

export function ReasonSheet({ day, items, onFreeze, onClose }: { day: Day; items: Miss[]; onFreeze: () => void; onClose: () => void }) {
  return <Sheet title="Dnes nesplním" onClose={onClose}><p className="mb-2 text-muted">Vyber, kterých cílů se to týká.</p><ReasonForm day={day} items={items} onFreeze={onFreeze} onDone={onClose} /></Sheet>;
}

/** Důvody přímo u cíle: kdo ten den nesplnil a proč. */
export function Why({ goal, day, done }: { goal: Goal; day: Day; done: (user: string) => boolean }) {
  const { snap, me, partner } = useData();
  const list = [partner, me].flatMap((u) => { const c = u && !done(u.id) && reasonFor(snap, u.id, goal, day); return c ? [{ u: u!, c }] : []; });
  const g = 'habit_id' in goal ? snap.habits.find((h) => h.id === goal.habit_id) : snap.challenges.find((x) => x.id === goal.challenge_id);
  return <>{list.map(({ u, c }) => (
    <div key={u.id} className={cx('mb-2 rounded-xl px-3.5 py-2.5 text-[15px] [overflow-wrap:anywhere]', u === me ? 'bg-surface' : 'bg-partner-soft')}>
      <b>{u === me ? 'Tvůj důvod' : `${u.display_name}, důvod`}:</b> {c.body}{c.until! > day && <span className="text-sm text-muted"> (platí do {fmtShort(c.until!)})</span>}
      {u !== me && g && <ReplyButton className="-mb-2" onClick={() => replyInChat({ id: c.id, icon: g.icon, about: g.title, from: c.day, until: c.until!, text: c.body })} />}</div>))}</>;
}

function useReasons() {
  const { snap } = useData();
  return useMemo(() => reasonGroups(snap, (f) => [REASONS[f.reason], f.note].filter(Boolean).join(': ')), [snap]);
}
function useWhen() {
  const { today } = useData();
  const name = (d: Day) => (d === today ? 'dnes' : d === addDays(today, -1) ? 'včera' : fmtShort(d));
  return (g: ReasonGroup) => (g.from === g.until ? name(g.from) : `${name(g.from)} – ${name(g.until)}`);
}
const titles = (g: ReasonGroup) => g.goals.map((x) => (x.habit ?? x.challenge)?.title).filter(Boolean).join(', ') || 'Všechny cíle';

/** Přehled na Dnes: co a proč parťák nesplnil. U dneška i včerejšek, protože ten se většinou dopisuje až ráno. */
export function PartnerReasons({ day, onOpen }: { day: Day; onOpen: () => void }) {
  const { snap, partner, today } = useData();
  const when = useWhen();
  const from = day === today ? addDays(day, -1) : day;
  const list = useReasons().filter((g) => g.user === partner?.id && g.from <= day && g.until >= from);
  const fresh = new Set(unseenComments(snap.day_comments).map((c) => c.id));
  if (!partner || !list.length) return null;
  return (
    <button type="button" onClick={onOpen} className="mb-6 block w-full rounded-2xl bg-partner-soft p-4 text-left">
      <span className="flex items-center justify-between gap-2"><b className="text-lg">{partner.display_name}: proč to nevyšlo</b><ChevronRight size={20} className="shrink-0" /></span>
      {list.slice(0, 4).map((g) => (
        <span key={g.key} className="mt-3 flex gap-3">{g.freeze ? <Snowflake size={20} className="mt-0.5 shrink-0 text-ice" /> : <MessageCircle size={20} className="mt-0.5 shrink-0 text-partner" />}
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]"><b className="block">{g.body}{g.ids.some((i) => fresh.has(i)) && <span className="ml-2 rounded-full bg-partner px-2 py-0.5 align-middle text-xs font-bold text-[#1d0c03]">nové</span>}</b>
            <span className="block text-sm">{titles(g)} · {when(g)}</span></span></span>))}
      {list.length > 4 && <span className="mt-3 block text-sm font-semibold">A další: {list.length - 4}</span>}
    </button>);
}

/** Všechny důvody na jednom místě. Klepnutí na cíl otevře jeho den, kde se dá odpovědět. */
export function ReasonsSheet({ onPick, onClose }: { onPick: (x: { habit?: Habit; challenge?: Challenge }, day: Day) => void; onClose: () => void }) {
  const { me, partner, today } = useData();
  const [who, setWho] = useState<'partner' | 'me'>(partner ? 'partner' : 'me');
  const when = useWhen();
  const all = useReasons();
  const list = all.filter((g) => g.user === (who === 'me' ? me.id : partner?.id)).slice(0, 60);
  const ids = who === 'partner' ? list.flatMap((g) => g.ids).join() : '';
  useEffect(() => { if (ids) markCommentsSeen(ids.split(',')); }, [ids]);
  return (
    <Sheet title="Důvody" onClose={onClose}>
      {partner && <Segmented label="Čí důvody" value={who} onChange={setWho} options={[['partner', partner.display_name], ['me', 'Moje']]} />}
      {!list.length && <p className="mt-5 text-muted">Zatím tu žádný důvod není.</p>}
      <ul className="mt-2">{list.map((g) => (
        <li key={g.key} className="border-b border-line py-3.5 last:border-0">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-muted">{g.freeze && <Snowflake size={15} className="text-ice" />}<span className="first-letter:uppercase">{when(g)}</span>{g.freeze && ' · Freeze'}</p>
          <p className="my-1 text-[17px] font-semibold [overflow-wrap:anywhere]">{g.body}</p>
          <div className="mt-2 flex flex-wrap gap-2">{g.goals.length ? g.goals.map((x) => { const t = x.habit ?? x.challenge; return t && (
            <button key={t.id} type="button" onClick={() => onPick(x, g.until < today ? g.until : today)} className="flex min-h-11 max-w-full items-center gap-2 rounded-xl bg-surface px-3 text-left text-[15px]"><HabitIcon name={t.icon} size={18} className="shrink-0 text-muted" /><span className="min-w-0 truncate">{t.title}</span></button>); })
            : <span className="text-[15px] text-muted">Všechny cíle</span>}</div>
          {who === 'partner' && <ReplyButton className="mt-1" onClick={() => replyInChat({ id: g.ids[0], icon: (g.goals[0]?.habit ?? g.goals[0]?.challenge)?.icon ?? 'snowflake', about: titles(g), from: g.from, until: g.until, text: g.body })} />}
        </li>))}</ul>
    </Sheet>);
}
