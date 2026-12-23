'use client';
import { Lock } from 'lucide-react';
import { useState } from 'react';
import { archiveHabit, saveHabit } from '@/lib/actions';
import type { Habit, HabitKind } from '@/lib/types';
import { useData } from './hooks';
import { Button, ConfirmButton, cx, Field, IconPicker, NumberInput, Segmented, Sheet } from './ui';

export function HabitForm({ habit: h, onClose }: { habit?: Habit; onClose: () => void }) {
  const { partner, me } = useData();
  const [title, setTitle] = useState(h?.title ?? '');
  const [icon, setIcon] = useState(h?.icon ?? 'check');
  const [mode, setMode] = useState<Habit['mode']>(h?.mode ?? 'together');
  const [kind, setKind] = useState<HabitKind>(h?.kind ?? 'binary');
  const [target, setTarget] = useState<number | null>(h && h.kind !== 'binary' ? h.target : null);
  const [unit, setUnit] = useState(h?.unit ?? '');
  const [weekly, setWeekly] = useState<number | null>(h?.weekly_target ?? null);
  const goal = kind === 'binary' ? 1 : target;
  const valid = title.trim() && goal && goal > 0 && goal <= 1e6;
  const name = partner?.display_name ?? 'parťák';
  return (
    <Sheet title={h ? 'Upravit návyk' : 'Nový návyk'} onClose={onClose} footer={<>
      {h && <ConfirmButton label="Archivovat" confirm="Opravdu archivovat?" onConfirm={() => { archiveHabit(h, true); onClose(); }} />}
      <Button disabled={!valid} onClick={() => { saveHabit({ title: title.trim(), icon, mode, kind, target: goal!, unit: kind === 'binary' ? '' : kind === 'duration' ? 'min' : unit.trim(), weekly_target: weekly }, h); onClose(); }}>{h ? 'Uložit' : 'Přidat návyk'}</Button></>}>
      <Field label="Název"><input className="field-input" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Třeba čtení před spaním" /></Field>
      <div className="mt-3"><IconPicker value={icon} onChange={setIcon} /></div>

      <p className="mt-4 mb-1.5 text-[15px] font-semibold">Kdo ho plní</p>
      <div className="grid grid-cols-2 gap-2">
        {([['together', 'Oba', `Ty i ${name} si odškrtáváte svůj díl`], ['solo', 'Jen já', `${partner ? name : 'Parťák'} vidí, jak se ti daří`], ['private', 'Soukromý', 'Vidíš ho jen ty. Do společných kruhů a souhrnů se nepočítá']] as const).map(([v, t, d]) => (
          <button key={v} type="button" aria-pressed={mode === v} disabled={!!h && (h.owner_id !== me.id || (v === 'private' && h.mode === 'together'))} onClick={() => setMode(v)}
            className={cx('rounded-xl p-3 text-left disabled:opacity-50', v === 'private' && 'col-span-2', mode === v ? 'bg-me-soft ring-2 ring-me' : 'bg-surface')}><b className="flex items-center gap-1.5">{v === 'private' && <Lock size={15} />}{t}</b><span className="text-sm text-muted first-letter:uppercase">{d}</span></button>))}
      </div>
      {h?.mode === 'together' && h.owner_id === me.id && <p className="mt-2 text-sm text-muted">Společný návyk skrýt nejde, jsou v něm i záznamy druhého. Založ si nový soukromý.</p>}
      {h?.mode === 'private' && mode !== 'private' && <p className="mt-2 text-sm font-semibold">Po uložení uvidí {name} návyk i všechny jeho dosavadní záznamy.</p>}
      {h?.mode === 'solo' && mode === 'private' && <p className="mt-2 text-sm text-muted">Návyk druhému zmizí. Co už je nasdílené v chatu, tam zůstane.</p>}

      {!h && <><p className="mt-4 mb-1.5 text-[15px] font-semibold">Co se zapisuje</p>
        <Segmented label="Typ" value={kind} onChange={setKind} options={[['binary', 'Ano / ne'], ['count', 'Počet'], ['duration', 'Čas']]} /></>}
      {kind === 'count' && <div className="grid grid-cols-2 gap-3"><Field label="Cíl"><NumberInput value={target} onChange={setTarget} /></Field>
        <Field label="Jednotka"><input className="field-input" maxLength={20} value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="stran, kliků…" /></Field></div>}
      {kind === 'duration' && <Field label="Kolik minut"><NumberInput value={target} onChange={setTarget} /></Field>}

      <p className="mt-4 mb-1.5 text-[15px] font-semibold">Jak často</p>
      <Segmented label="Jak často" value={weekly ? 'week' : 'day'} onChange={(v) => setWeekly(v === 'week' ? 3 : null)} options={[['day', 'Každý den'], ['week', 'Několikrát týdně']]} />
      {weekly && <><div role="radiogroup" aria-label="Kolikrát týdně" className="mt-2 grid grid-cols-7 gap-1.5">
        {[1, 2, 3, 4, 5, 6, 7].map((n) => <button key={n} type="button" role="radio" aria-checked={weekly === n} onClick={() => setWeekly(n)}
          className={cx('min-h-12 rounded-xl font-bold', weekly === n ? 'bg-me text-white dark:text-[#06130d]' : 'bg-surface text-muted')}>{n}×</button>)}</div>
        <p className="mt-2 text-sm text-muted">Na dnech nezáleží. Série se počítá po týdnech.</p></>}
      {!h && <p className="mt-4 text-sm text-muted">Návyk nemá konec. Běží, dokud ho nearchivuješ.</p>}
      {h && h.kind !== 'binary' && <p className="mt-4 text-sm text-muted">Nový cíl platí pro další záznamy. Už zapsané dny se nepřepočítají.</p>}
    </Sheet>
  );
}
