'use client';
import { Reply, X } from 'lucide-react';
import { type ButtonHTMLAttributes, type ReactNode, useEffect, useRef, useState } from 'react';
import { addDays, fmtShort } from '@/lib/dates';
import { parseNum } from '@/lib/format';
import type { Day } from '@/lib/types';
import { HabitIcon, ICONS } from './icons';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

type Tone = 'main' | 'soft' | 'plain' | 'bad';
export function Button({ tone = 'main', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone }) {
  return <button type="button" {...p} className={cx(
    'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-5 font-semibold transition active:scale-[.98] disabled:opacity-50',
    tone === 'main' && 'bg-field text-on-field dark:bg-me dark:text-[#06130d]', tone === 'soft' && 'bg-surface text-ink',
    tone === 'plain' && 'text-ink', tone === 'bad' && 'text-bad', className)} />;
}

/** Spodní list na mobilu, dialog na desktopu. Nativní <dialog> řeší fokus, Esc i zpětné zaměření. */
export function Sheet({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} className="sheet" aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}
      onPointerDown={(e) => { if (e.target === ref.current) onClose(); }}>
      <header className="flex items-center justify-between gap-3 pt-4 pr-3 pb-2 pl-5">
        <h2 className="text-xl font-bold">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Zavřít" className="grid size-11 shrink-0 place-items-center rounded-full text-muted"><X size={22} /></button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-1 pb-5">{children}</div>
      <footer className={cx('px-5 pb-[max(16px,env(safe-area-inset-bottom))]', !!footer && 'flex gap-2 border-t border-line pt-3 *:flex-1')}>{footer}</footer>
    </dialog>
  );
}

export const ReplyButton = ({ onClick, className }: { onClick: () => void; className?: string }) =>
  <button type="button" onClick={onClick} className={cx('flex min-h-11 items-center gap-1.5 text-[15px] font-semibold text-partner', className)}><Reply size={18} />Odpovědět v chatu</button>;

/** Dvoukrokové tlačítko místo confirm(): první klik se zeptá, druhý provede. */
export function ConfirmButton({ label, confirm, onConfirm, className }: { label: ReactNode; confirm: string; onConfirm: () => void; className?: string }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(false), 4000); return () => clearTimeout(t); }, [armed]);
  return <Button tone="bad" className={className} onClick={() => (armed ? onConfirm() : setArmed(true))}>{armed ? confirm : label}</Button>;
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-xl bg-surface p-1">
      {options.map(([v, text]) => (
        <button key={v} type="button" role="radio" aria-checked={v === value} onClick={() => onChange(v)}
          className={cx('min-h-10 min-w-0 flex-1 rounded-lg px-2 text-[15px] font-semibold', v === value ? 'bg-raise text-ink shadow-sm' : 'text-muted')}>{text}</button>
      ))}
    </div>
  );
}

/** Dnes / Včera / Předevčírem, případně i starší den, ze kterého se přišlo. */
export function DayPicker({ day, today, from, to = today, onChange }: { day: Day; today: Day; from?: Day; to?: Day; onChange: (d: Day) => void }) {
  const days: [Day, string][] = [[addDays(today, -2), 'Předevčírem'], [addDays(today, -1), 'Včera'], [today, 'Dnes']];
  const list = days.filter(([d]) => (!from || d >= from) && d <= to);
  if (!list.some(([d]) => d === day)) list.unshift([day, fmtShort(day)]);
  return list.length > 1 || day !== today ? <Segmented label="Za který den" value={day} onChange={onChange} options={list} /> : null;
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="mt-4 block"><span className="mb-1.5 block text-[15px] font-semibold">{label}</span>{children}{hint && <span className="mt-1.5 block text-sm text-muted">{hint}</span>}</label>;
}

/** Číselné pole snese českou čárku i rozepsaný stav. */
export function NumberInput({ value, onChange, id, className, label, placeholder }: { placeholder?: string; value: number | null; onChange: (n: number | null) => void; id?: string; className?: string; label?: string }) {
  const [text, setText] = useState(value === null ? '' : String(value).replace('.', ','));
  useEffect(() => { if (parseNum(text) !== value) setText(value === null ? '' : String(value).replace('.', ',')); }, [value]); // eslint-disable-line
  return <input id={id} aria-label={label} placeholder={placeholder} inputMode="decimal" autoComplete="off" value={text} className={cx('field-input', className)}
    onChange={(e) => { setText(e.target.value); onChange(parseNum(e.target.value)); }} />;
}

/** Škála 1–5; opětovný klik hodnotu zruší, nic není povinné. */
export function Scale({ value, onChange, low, high, label, onField }: { value: number | null; onChange: (v: number | null) => void; low: string; high: string; label: string; onField?: boolean }) {
  return (
    <div role="group" aria-label={label} className="flex items-center gap-2 text-sm">
      <span className={onField ? 'text-on-field-muted' : 'text-muted'}>{low}</span>
      <span className="flex flex-1 gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" aria-pressed={value === n} aria-label={`${n} z 5`} onClick={() => onChange(value === n ? null : n)}
            className="group flex h-11 flex-1 items-center">
            <span className={cx('block w-full rounded-full transition-all', value !== null && n <= value ? 'h-4 bg-me' : cx('h-2.5', onField ? 'bg-field-2' : 'bg-line'))} />
          </button>
        ))}
      </span>
      <span className={onField ? 'text-on-field-muted' : 'text-muted'}>{high}</span>
    </div>
  );
}

export function Bar({ ratio, who, className }: { ratio: number; who: 'me' | 'partner'; className?: string }) {
  return <span className={cx('block h-2.5 overflow-hidden rounded-full bg-line', className)}>
    <span className={cx('block h-full rounded-full transition-[width] duration-500', who === 'me' ? 'bg-me' : 'bg-partner')} style={{ width: `${ratio * 100}%` }} /></span>;
}

export function IconPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div role="radiogroup" aria-label="Ikona" className="no-bar -mx-5 flex gap-2 overflow-x-auto px-5 py-1">
      {Object.keys(ICONS).map((k) => (
        <button key={k} type="button" role="radio" aria-checked={k === value} aria-label={k} onClick={() => onChange(k)}
          className={cx('grid size-12 shrink-0 place-items-center rounded-xl', k === value ? 'bg-field text-on-field dark:bg-me dark:text-[#06130d]' : 'bg-surface text-muted')}><HabitIcon name={k} /></button>
      ))}
    </div>
  );
}

export function Page({ title, actions, field, children }: { title: string; actions?: ReactNode; field?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex h-full flex-col bg-bg">
      <div className="h-[env(safe-area-inset-top)] shrink-0 bg-field" />
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <div className="bg-field text-on-field">
        <div className="mx-auto max-w-3xl px-4 pb-5">
          <header className="flex min-h-16 items-center justify-between gap-3"><h1 className="text-2xl font-bold first-letter:uppercase">{title}</h1><div className="flex gap-1">{actions}</div></header>
          {field}
        </div>
      </div>
      <div className="mx-auto max-w-3xl px-4 pt-5 pb-8">{children}</div>
      </div>
    </div>
  );
}
export const IconButton = ({ className, ...p }: ButtonHTMLAttributes<HTMLButtonElement>) =>
  <button type="button" {...p} className={cx('grid size-11 shrink-0 place-items-center rounded-full', className)} />;
