'use client';
import { useState } from 'react';
import { addFreeze, endFreeze, freezeSpan, REASONS, share } from '@/lib/actions';
import { addDays, diffDays, fmtShort } from '@/lib/dates';
import { days } from '@/lib/format';
import { participates } from '@/lib/metrics';
import { toast } from '@/lib/store';
import type { Day, FreezeReason } from '@/lib/types';
import { useData } from './hooks';
import { Button, ConfirmButton, cx, Field, Sheet } from './ui';

export function FreezeSheet({ day, onClose }: { day: Day; onClose: () => void }) {
  const { snap, me, today, habits } = useData();
  const back = snap.pair?.freeze_backdate_days ?? 7;
  const min = addDays(today, -back);
  const [from, setFrom] = useState(day < min ? min : day);
  const [to, setTo] = useState(day < min ? min : day);
  const [reason, setReason] = useState<FreezeReason>('sick');
  const [habit, setHabit] = useState('');
  const [note, setNote] = useState('');
  const [tell, setTell] = useState(true);
  const secret = habits.find((h) => h.id === habit)?.mode === 'private';
  const length = from && to ? diffDays(from, to) + 1 : 0;
  const problem = !from || !to ? 'Vyber oba dny.' : to < from ? 'Konec je dřív než začátek.' : from < min ? `Zpětně jde freeze nejvýš ${days(back)}.`
    : from > addDays(today, 180) ? 'Začátek je moc daleko.' : length > 61 ? 'Najednou jde nejvýš 61 dní.' : null;
  const list = snap.freezes.filter((f) => f.end_day >= min).sort((a, b) => (a.start_day < b.start_day ? -1 : 1));
  const save = () => {
    const f = { start_day: from, end_day: to, reason, habit_id: habit || null, note: note.trim() };
    const id = addFreeze(f);
    if (tell && !secret) share({ type: 'freeze', ref: id, icon: 'snowflake', title: `Freeze: ${REASONS[reason].toLowerCase()}`,
      detail: `${freezeSpan(f, fmtShort)}${habit ? ` · ${habits.find((h) => h.id === habit)?.title}` : ''}` }, f.note);
    toast('Freeze platí, série je v bezpečí.');
    onClose();
  };
  return (
    <Sheet title="Freeze" onClose={onClose} footer={<Button onClick={save} disabled={!!problem}>{problem ?? `Zmrazit ${days(length)}`}</Button>}>
      <p className="text-muted">Omluvené dny nepřeruší sérii a nepočítají se do úspěšnosti. V kalendáři zůstanou vidět jako freeze, ne jako splněné.</p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        {(Object.keys(REASONS) as FreezeReason[]).map((r) => (
          <button key={r} type="button" aria-pressed={r === reason} onClick={() => setReason(r)} className={cx('min-h-12 rounded-xl font-semibold', r === reason ? 'bg-ice-soft text-ink ring-2 ring-ice' : 'bg-surface text-muted')}>{REASONS[r]}</button>))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Od"><input type="date" className="field-input" value={from} min={min} max={addDays(today, 180)} onChange={(e) => { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value); }} /></Field>
        <Field label="Do"><input type="date" className="field-input" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      <Field label="Pro co"><select className="field-input" value={habit} onChange={(e) => setHabit(e.target.value)}>
        <option value="">Všechny moje návyky</option>{habits.filter((h) => participates(h, me.id)).map((h) => <option key={h.id} value={h.id}>{h.title}</option>)}</select></Field>
      <Field label="Poznámka"><input className="field-input" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nepovinné" /></Field>
      {secret ? <p className="mt-3 text-sm text-muted">Freeze soukromého návyku uvidíš jen ty.</p> : <label className="mt-3 flex min-h-12 items-center gap-3"><input type="checkbox" className="size-5 accent-(--me)" checked={tell} onChange={(e) => setTell(e.target.checked)} />Dát vědět v chatu</label>}
      {list.length > 0 && <><h3 className="mt-5 mb-1 font-bold">Domluvené freeze</h3>
        <ul>{list.map((f) => (
          <li key={f.id} className="flex items-center gap-3 border-b border-line py-2 last:border-0">
            <span className="hatch size-5 shrink-0 rounded-md" />
            <span className="min-w-0 flex-1 text-[15px]"><b>{f.user_id === me.id ? 'Já' : snap.partner?.display_name}</b>, {freezeSpan(f, fmtShort)}
              <span className="block text-sm text-muted">{[REASONS[f.reason], habits.find((h) => h.id === f.habit_id)?.title, f.note, f.backdated && 'zadáno zpětně'].filter(Boolean).join(' · ')}</span></span>
            {f.user_id === me.id && <ConfirmButton className="px-2 text-sm" label={f.start_day < today && f.end_day >= today ? 'Ukončit' : 'Zrušit'} confirm="Opravdu?" onConfirm={() => endFreeze(f)} />}
          </li>))}</ul></>}
    </Sheet>
  );
}
