'use client';
import { Check, Snowflake } from 'lucide-react';
import { useState } from 'react';
import { addReason, buzz, logChallenge, logHabit } from '@/lib/actions';
import { addDays, fmtLong } from '@/lib/dates';
import { type Miss, missGoal } from '@/lib/metrics';
import type { Day } from '@/lib/types';
import { useData } from './hooks';
import { HabitIcon } from './icons';
import { Button, cx, Sheet } from './ui';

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
