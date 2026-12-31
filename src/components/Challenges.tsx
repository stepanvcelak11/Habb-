'use client';
import { Check, Plus, Share2 } from 'lucide-react';
import { useState } from 'react';
import { buzz, challengeDetail, challengeText, deleteChallenge, logChallenge, saveChallenge, share } from '@/lib/actions';
import { addDays, diffDays, fmtShort, range, weekday } from '@/lib/dates';
import { days, num } from '@/lib/format';
import { challengeProgress } from '@/lib/metrics';
import { toast } from '@/lib/store';
import type { Challenge, Day } from '@/lib/types';
import { CommentCount, Comments } from './Comments';
import { useData } from './hooks';
import { HabitIcon } from './icons';
import { Why } from './Reasons';
import { Bar, Button, ConfirmButton, cx, DayPicker, Field, IconPicker, NumberInput, Segmented, Sheet } from './ui';

function useProgress(c: Challenge) {
  const { ix, me, partner } = useData();
  return challengeProgress(ix, c, partner ? [me.id, partner.id] : [me.id]);
}
type Progress = ReturnType<typeof useProgress>;
const unitOf = (c: Challenge) => (c.kind === 'days' ? 'dní' : c.unit);

function Bars({ c, p }: { c: Challenge; p: Progress }) {
  const { me, partner } = useData();
  const name = (id: string) => (id === me.id ? me.display_name : partner!.display_name);
  if (c.target === null) return (
    <div className="grid gap-2">{p.people.map((x, i) => (
      <p key={x.user} className="flex items-center gap-2.5 text-sm"><i className={cx('size-2.5 shrink-0 rounded-full', i ? 'bg-partner' : 'bg-me')} /><span className="min-w-0 flex-1 truncate font-semibold">{name(x.user)}</span>
        <span className="shrink-0">{c.kind === 'days' ? <><b>{days(x.streak.current)}</b> v sérii<span className="text-muted"> · celkem {num(x.value)}</span></> : <b>{num(x.value)} {c.unit}</b>}</span></p>))}</div>);
  if (c.scope === 'joint') return (
    <div><span className="flex h-3.5 gap-0.5 overflow-hidden rounded-full bg-line" role="img" aria-label={`Dohromady ${num(p.total)} z ${num(p.jointTarget)} ${unitOf(c)}`}>
      {p.people.map((x, i) => x.value > 0 && <span key={x.user} className={i ? 'bg-partner' : 'bg-me'} style={{ width: `${(x.value / Math.max(p.total, p.jointTarget)) * 100}%` }} />)}</span>
      <p className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-sm"><b>{num(p.total)} z {num(p.jointTarget)} {unitOf(c)}</b>
        <span className="flex flex-wrap gap-x-3 text-muted">{p.people.map((x, i) => <span key={x.user} className="flex items-center gap-1.5"><i className={cx('size-2.5 rounded-full', i ? 'bg-partner' : 'bg-me')} />{name(x.user)} {num(x.value)}</span>)}</span></p></div>);
  return <div className="grid gap-2">{p.people.map((x, i) => (
    <div key={x.user} className="grid grid-cols-[minmax(0,5.5rem)_1fr_auto] items-center gap-2.5 text-sm"><span className="truncate font-semibold">{name(x.user)}</span><Bar ratio={x.ratio} who={i ? 'partner' : 'me'} />
      <span>{num(x.value)} z {num(x.target)}{x.excused > 0 && <span className="text-muted"> · {x.excused} omluv.</span>}</span></div>))}</div>;
}

function LogChallenge({ c, day }: { c: Challenge; day: Day }) {
  const { me, today, snap } = useData();
  const value = snap.challenge_logs.find((l) => l.challenge_id === c.id && l.user_id === me.id && l.day === day)?.value ?? 0;
  const [amount, setAmount] = useState<number | null>(null);
  const loggable = day >= c.start_day && (c.end_day === null || day <= c.end_day) && day <= today;
  if (!loggable) return null;
  return <>
      {c.kind === 'days' ? (
        <Button tone={value ? 'soft' : 'main'} aria-pressed={!!value} className={cx('mt-3 w-full', value > 0 && 'bg-me-soft! text-me')} onClick={() => { buzz(); logChallenge(c, day, value ? 0 : 1); }}>
          <Check size={20} strokeWidth={3} />{value ? 'Zapsáno' : day === today ? 'Dnes splněno' : 'Ten den splněno'}</Button>
      ) : (
        <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (!amount) return; buzz(); logChallenge(c, day, Math.round((value + amount) * 100) / 100); setAmount(null); }}>
          <NumberInput label={`Kolik ${c.unit} přidat`} value={amount} onChange={setAmount} placeholder="0" className="min-w-0 flex-1 bg-raise!" />
          <Button type="submit" disabled={!amount}><Plus size={20} />Přidat {c.unit}</Button></form>)}
      {c.kind === 'sum' && value > 0 && <p className="mt-2 flex items-center justify-between text-sm text-muted">{day === today ? 'Dnes' : 'Ten den'} máš {num(value)} {c.unit}
        <button type="button" className="min-h-11 px-2 font-semibold" onClick={() => logChallenge(c, day, 0)}>Vynulovat</button></p>}
  </>;
}

export function ChallengeCard({ c, day, onOpen }: { c: Challenge; day: Day; onOpen: () => void }) {
  const p = useProgress(c);
  return (
    <article className="rounded-2xl bg-surface p-4">
      <button type="button" onClick={onOpen} className="mb-3 flex w-full items-center gap-3 text-left">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-field text-on-field"><HabitIcon name={c.icon} /></span>
        <span className="min-w-0 flex-1"><b className="block [overflow-wrap:anywhere]">{c.title}</b>
          <span className="text-sm text-muted">{p.phase === 'finished' ? (p.success ? 'Hotovo, otevři si shrnutí' : 'Skončilo, otevři si shrnutí') : p.phase === 'upcoming' ? `Začíná ${fmtShort(c.start_day)}` : p.daysLeft === null ? 'Navždy' : p.daysLeft === 1 ? 'Poslední den' : `Zbývá ${days(p.daysLeft)}`} <CommentCount goal={{ challenge_id: c.id }} day={day} /></span></span>
      </button>
      <Bars c={c} p={p} />
      <div className="mt-3 empty:hidden"><Why goal={{ challenge_id: c.id }} day={day} done={(u) => p.people.some((x) => x.user === u && x.days.has(day))} /></div>
      <LogChallenge c={c} day={day} />
    </article>
  );
}

export function ChallengeSheet({ c, day: opened, onClose }: { c: Challenge; day?: Day; onClose: () => void }) {
  const { me, partner, ix, today } = useData();
  const p = useProgress(c);
  const [edit, setEdit] = useState(false);
  const last = c.end_day !== null && c.end_day < today ? c.end_day : today;
  const [day, setDay] = useState(opened && opened >= c.start_day && opened < last ? opened : last);
  const [note, setNote] = useState('');
  if (edit) return <ChallengeForm challenge={c} onClose={onClose} />;
  const forever = c.end_day === null;
  // U výzvy navždy stačí v kalendáři posledních pět týdnů.
  const recent = addDays(today, -34);
  const all = c.end_day === null ? range(c.start_day > recent ? c.start_day : recent, today) : range(c.start_day, c.end_day);
  const best = p.people.flatMap((x) => [...x.days].map(([d, v]) => ({ d, v }))).sort((a, b) => b.v - a.v)[0];
  const name = (id: string) => (id === me.id ? me.display_name : partner!.display_name);
  const pace = p.elapsed / p.length;
  const ratio = c.scope === 'joint' ? p.jointRatio : p.people[0].ratio;
  return (
    <Sheet title={c.title} onClose={onClose} footer={<>
      {c.created_by === me.id && p.phase !== 'finished' && <Button tone="soft" onClick={() => setEdit(true)}>Upravit</Button>}
      <Button onClick={() => { share({ type: 'challenge', ref: c.id, icon: c.icon, title: c.title,
        detail: challengeDetail(c, p, name) }); toast('Sdíleno do chatu.'); onClose(); }}><Share2 size={19} />Sdílet</Button></>}>
      <p className="mb-4 text-muted">{challengeText(c)} · {c.end_day === null ? `od ${fmtShort(c.start_day)}` : `${fmtShort(c.start_day)} – ${fmtShort(c.end_day)}`}</p>
      {p.phase === 'finished' && (
        <div className="mb-5 rounded-2xl bg-field p-5 text-on-field"><p className="text-2xl font-bold">{p.success ? 'Dali jste to!' : p.people.some((x) => x.reached) && c.scope === 'each' ? 'Napůl hotovo' : 'Těsně vedle, ale něco zůstalo'}</p>
          <p className="mt-1 text-on-field-muted">{c.kind === 'sum' ? `Dohromady ${num(p.total)} ${c.unit} za ${days(p.length)}.` : `Dohromady ${num(p.total)} splněných dní.`}
            {partner && p.together > 0 && ` Ve stejný den jste zabrali oba ${p.together}×.`}{c.kind === 'sum' && best && ` Nejsilnější den: ${fmtShort(best.d)} (${num(best.v)} ${c.unit}).`}</p></div>)}
      <Bars c={c} p={p} />
      {p.phase !== 'upcoming' && <div className="mt-4">
        {(last >= addDays(today, -2) || opened) && <><DayPicker day={day} today={today} from={c.start_day} to={last} onChange={setDay} /><LogChallenge key={day} c={c} day={day} /></>}
        <Comments goal={{ challenge_id: c.id }} day={day} text={note} onText={setNote} /></div>}
      {forever && p.phase === 'active' && <p className="mt-3 text-sm text-muted">Běží {days(p.elapsed)}.{c.kind === 'days' && ` Nejdelší série: ${p.people.map((x) => `${name(x.user)} ${num(x.streak.best)}`).join(', ')}.`}{partner && p.together > 0 && ` Ve stejný den oba ${p.together}×.`}</p>}
      {!forever && p.phase === 'active' && <p className="mt-3 text-sm text-muted">Uplynulo {p.elapsed} z {days(p.length)}. {ratio >= 1 ? 'Cíl je splněný.' : ratio >= pace ? 'Tempo stačí na splnění.' : `Na plán chybí ${num(Math.ceil((pace - ratio) * (c.scope === 'joint' ? p.jointTarget : p.people[0].target) * 10) / 10)} ${unitOf(c)}.`}</p>}
      {p.people.map((x, i) => (
        <div key={x.user} className="mt-5"><h3 className="mb-2 font-bold">{name(x.user)}</h3>
          <div className="grid grid-cols-7 gap-1.5">{all.map((d, k) => {
            const v = x.days.get(d), fr = !v && ix.frozen(x.user, null, d);
            return <span key={d} title={fmtShort(d)} style={k ? undefined : { gridColumnStart: weekday(d) + 1 }} className={cx('grid h-9 place-items-center rounded-lg text-[13px] tabular-nums',
              v ? (i ? 'bg-partner text-[#1d0c03]' : 'bg-me text-white dark:text-[#06130d]') : fr ? 'hatch' : d > today ? 'border border-line text-muted' : 'bg-surface text-muted', d === today && 'ring-2 ring-ink')}>
              {c.kind === 'sum' && v ? num(v) : Number(d.slice(8))}</span>;
          })}</div></div>))}
      {c.created_by === me.id && <ConfirmButton className="mt-5 w-full" label="Smazat výzvu" confirm="Smazat i se záznamy obou?" onConfirm={() => { deleteChallenge(c); onClose(); }} />}
    </Sheet>
  );
}

const PRESETS: [string, Partial<Challenge> & { len: number }][] = [
  ['Navždy bez cukru', { icon: 'candy-off', kind: 'days', scope: 'each', target: null, len: 0 }],
  ['30 dní bez cukru', { icon: 'candy-off', kind: 'days', scope: 'each', target: 30, len: 30 }],
  ['50 km spolu', { icon: 'footprints', kind: 'sum', scope: 'joint', target: 50, unit: 'km', len: 30 }],
  ['Měsíc bez alkoholu', { icon: 'wine-off', kind: 'days', scope: 'each', target: 30, len: 30 }],
];
export function ChallengeForm({ challenge: c, onClose }: { challenge?: Challenge; onClose: () => void }) {
  const { today, partner } = useData();
  const [title, setTitle] = useState(c?.title ?? '');
  const [icon, setIcon] = useState(c?.icon ?? 'flag');
  const [kind, setKind] = useState<Challenge['kind']>(c?.kind ?? 'days');
  const [scope, setScope] = useState<Challenge['scope']>(c?.scope ?? 'each');
  const [target, setTarget] = useState<number | null>(c?.target ?? 30);
  const [unit, setUnit] = useState(c?.unit ?? '');
  const [from, setFrom] = useState(c?.start_day ?? today);
  const [to, setTo] = useState(c?.end_day ?? addDays(today, 29));
  const [forever, setForever] = useState(c ? c.end_day === null : false);
  const length = from && to ? diffDays(from, to) + 1 : 0;
  const cap = length * (scope === 'joint' ? 2 : 1);
  const problem = !title.trim() ? 'Doplň název' : !from ? 'Oprav termín' : forever ? null : !to || length < 1 ? 'Oprav termín' : length > 367 ? 'Nejdéle rok' : !target ? 'Doplň cíl'
    : kind === 'days' && (target > cap || !Number.isInteger(target)) ? `Cíl je nejvýš ${days(cap)}` : null;
  return (
    <Sheet title={c ? 'Upravit výzvu' : 'Nová výzva'} onClose={onClose} footer={<Button disabled={!!problem} onClick={() => {
      saveChallenge({ title: title.trim(), icon, kind, scope: forever && !c ? 'each' : scope, target: forever ? null : target!, unit: kind === 'sum' ? unit.trim() : '', start_day: from, end_day: forever ? null : to }, c); onClose(); }}>{problem ?? (c ? 'Uložit' : 'Vyhlásit výzvu')}</Button>}>
      {!c && <div className="no-bar -mx-5 flex gap-2 overflow-x-auto px-5 py-1">{PRESETS.map(([t, x]) => (
        <button key={t} type="button" className="min-h-11 shrink-0 rounded-xl bg-surface px-4 text-[15px] font-semibold" onClick={() => {
          setTitle(t); setIcon(x.icon!); setKind(x.kind!); setScope(x.scope!); setUnit(x.unit ?? ''); setForever(x.target === null); if (x.target) { setTarget(x.target); setTo(addDays(from, x.len - 1)); } }}>{t}</button>))}</div>}
      <Field label="Název"><input className="field-input" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
      <div className="mt-3"><IconPicker value={icon} onChange={setIcon} /></div>
      <p className="mt-4 mb-1.5 text-[15px] font-semibold">Jak dlouho</p>
      <Segmented label="Jak dlouho" value={forever ? 'forever' : 'term'} onChange={(v) => setForever(v === 'forever')} options={[['term', 'Do termínu'], ['forever', 'Navždy']]} />
      {!c && <><p className="mt-4 mb-1.5 text-[15px] font-semibold">Co se počítá</p>
        <Segmented label="Co se počítá" value={kind} onChange={(k) => { setKind(k); if (k === 'days') setTarget(length || 30); }} options={[['days', 'Splněné dny'], ['sum', 'Součet']]} />
        {!forever && <><p className="mt-4 mb-1.5 text-[15px] font-semibold">Čí je cíl</p>
        <Segmented label="Čí je cíl" value={scope} onChange={setScope} options={[['each', 'Každý svůj'], ['joint', 'Společný']]} /></>}</>}
      <div className="grid grid-cols-2 gap-3">{!forever && <Field label={kind === 'days' ? 'Kolik dní' : 'Kolik'}><NumberInput value={target} onChange={setTarget} /></Field>}
        {kind === 'sum' && <Field label="Jednotka"><input className="field-input" maxLength={20} value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="km" /></Field>}</div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Od"><input type="date" className="field-input" disabled={!!c} value={from} onChange={(e) => { const v = e.target.value; if (v && length > 0) setTo(addDays(v, length - 1)); setFrom(v); }} /></Field>
        {!forever && <Field label="Do"><input type="date" className="field-input" min={from} value={to} onChange={(e) => setTo(e.target.value)} /></Field>}</div>
      <p className="mt-3 text-sm text-muted">{forever ? `Bez konce a bez cílového čísla. ${kind === 'days' ? 'Počítá se, kolik dní to držíš v kuse. Freeze sérii nepřeruší.' : 'Jen se sčítá, kolik už máš.'} Termín můžeš kdykoli doplnit.` : kind === 'days' ? 'Freeze sníží cíl jen o dny, které už nejde dohnat.' : 'U součtu freeze cíl nemění, jen je vidět v kalendáři.'}{!partner && ' Parťák se přidá, jakmile se připojí.'}</p>
    </Sheet>
  );
}
