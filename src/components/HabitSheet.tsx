'use client';
import { Minus, Plus, Share2 } from 'lucide-react';
import { useState } from 'react';
import { addComment, logHabit, share, targetText } from '@/lib/actions';
import { addDays, fmtLong, range, WEEKDAYS, weekday, fmtShort, monday } from '@/lib/dates';
import { num, pct } from '@/lib/format';
import { averageEffort, dayState, isDone, participates, streaks, success, timeline } from '@/lib/metrics';
import { toast } from '@/lib/store';
import type { Day, Habit } from '@/lib/types';
import { Comments } from './Comments';
import { useData } from './hooks';
import { HabitIcon } from './icons';
import { Button, cx, DayPicker, NumberInput, Scale, Sheet } from './ui';

/** Podrobnější záznam: přesná hodnota, náročnost, sdílení a poslední čtyři týdny. */
export function HabitSheet({ h, day: opened, onClose }: { h: Habit; day: Day; onClose: () => void }) {
  const { ix, me, partner, today } = useData();
  const [day, setDay] = useState(opened);
  const mine = participates(h, me.id), who = mine ? me.id : h.owner_id;
  const log = ix.log(h.id, who, day), target = log?.target ?? h.target;
  const [value, setValue] = useState<number | null>(log?.value ?? 0);
  const [effort, setEffort] = useState<number | null>(log?.effort ?? null);
  const [note, setNote] = useState('');
  const steps = h.kind === 'duration' ? [5, 10, 15] : [1, 5, 10];
  const people = h.mode === 'together' && partner ? [me, partner] : [who === me.id ? me : partner!];
  const pick = (d: Day) => { const l = ix.log(h.id, who, d); setDay(d); setValue(l?.value ?? 0); setEffort(l?.effort ?? null); };
  const save = () => { if (value !== null) { logHabit(h, day, value, effort); if (note.trim()) addComment({ habit_id: h.id }, day, note); onClose(); } };
  return (
    <Sheet title={h.title} onClose={onClose} footer={mine && <Button onClick={save} disabled={value === null}>Uložit</Button>}>
      <p className="text-muted">{h.mode === 'private' && 'Soukromý · '}{targetText(h)} · {day === today ? 'dnes' : fmtLong(day)}</p>
      <div className="mt-4"><DayPicker day={day} today={today} onChange={pick} /></div>
      {mine && <>
        {h.kind === 'binary' ? (
          <div className="mt-4 grid grid-cols-2 gap-2">
            {([[1, 'Splněno'], [0, 'Nesplněno']] as const).map(([v, t]) => (
              <button key={v} type="button" aria-pressed={(value ?? 0) >= 1 === !!v} onClick={() => setValue(v)}
                className={cx('min-h-13 rounded-xl font-semibold', (value ?? 0) >= 1 === !!v ? 'bg-me text-white dark:text-[#06130d]' : 'bg-surface text-muted')}>{t}</button>))}
          </div>
        ) : <>
          <div className="mt-4 flex items-center gap-2">
            <Button tone="soft" className="px-3.5" aria-label="Ubrat" onClick={() => setValue(Math.max(0, (value ?? 0) - 1))}><Minus size={20} /></Button>
            <NumberInput label={`Hodnota (${h.unit})`} value={value} onChange={setValue} className="min-w-0 flex-1 text-center text-2xl! font-bold" />
            <Button tone="soft" className="px-3.5" aria-label="Přidat" onClick={() => setValue((value ?? 0) + 1)}><Plus size={20} /></Button>
          </div>
          <div className="mt-2 flex gap-2">
            {steps.map((s) => <Button key={s} tone="soft" className="flex-1 px-1 text-[15px]" onClick={() => setValue((value ?? 0) + s)}>+{s}</Button>)}
            <Button tone="soft" className="flex-[2] px-1 text-[15px]" onClick={() => setValue(target)}>Celý cíl ({num(target)})</Button>
          </div></>}
        <p className="mt-5 mb-1 text-[15px] font-semibold">Jak to šlo? <span className="font-normal text-muted">Nepovinné</span></p>
        <Scale label="Náročnost" low="snadné" high="dřina" value={effort} onChange={setEffort} />
      </>}
      <Comments goal={{ habit_id: h.id }} day={day} text={note} onText={setNote} secret={h.mode === 'private'} />

      <h3 className="mt-6 mb-2 font-bold">Poslední čtyři týdny</h3>
      <div className={cx('grid gap-5', people.length > 1 && 'grid-cols-2')}>
        {people.map((p) => {
          const s = streaks(timeline(ix, h, p.id)), ok = success(ix, h, p.id), eff = averageEffort(ix, h, p.id);
          return <div key={p.id}><p className="mb-1.5 text-[15px] font-semibold">{p.display_name}</p>
            <div className="grid grid-cols-7 gap-1">
              {WEEKDAYS.map((w) => <span key={w} className="text-center text-[11px] text-muted">{w[0]}</span>)}
              {range(addDays(monday(today), -21), addDays(monday(today), 6)).map((d) => {
                const st = dayState(ix, h, p.id, d);
                return <span key={d} title={fmtShort(d)} style={{ gridColumn: weekday(d) + 1 }} className={cx('aspect-square rounded-[5px]',
                  st === 'done' ? (p.id === me.id ? 'bg-me' : 'bg-partner') : st === 'frozen' ? 'hatch' : st === 'partial' ? (p.id === me.id ? 'bg-me-soft' : 'bg-partner-soft')
                  : st === 'off' ? 'border border-line opacity-40' : 'bg-surface')} />;
              })}
            </div>
            <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-2 text-sm [&_dd]:text-right [&_dd]:font-semibold [&_dt]:text-muted">
              <dt>30 dní</dt><dd>{pct(ok.rate)}</dd><dt>Série teď</dt><dd>{s.current}</dd><dt>Průměrná série</dt><dd>{s.average === null ? '–' : num(s.average)}</dd>
              {eff !== null && <><dt>Náročnost</dt><dd>{num(eff)} z 5</dd></>}</dl></div>;
        })}
      </div>
      {mine && h.mode !== 'private' && isDone(log) && (
        <Button tone="soft" className="mt-5 w-full" onClick={() => {
          share({ type: 'habit', ref: h.id, icon: h.icon, title: h.title, detail: h.kind === 'binary' ? 'splněno' : `${num(log!.value)} ${h.unit}`.trim() + ' · splněno' });
          toast('Sdíleno do chatu.'); onClose();
        }}><Share2 size={19} />Sdílet do chatu</Button>)}
    </Sheet>
  );
}
