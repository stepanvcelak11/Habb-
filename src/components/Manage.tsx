'use client';
import { ChevronRight, Plus } from 'lucide-react';
import { useState } from 'react';
import { archiveHabit, targetText } from '@/lib/actions';
import { challengeProgress } from '@/lib/metrics';
import type { Challenge, Habit } from '@/lib/types';
import { ChallengeCard, ChallengeForm, ChallengeSheet } from './Challenges';
import { HabitForm } from './HabitForm';
import { useData } from './hooks';
import { HabitIcon } from './icons';
import { Button, cx, Page, Segmented } from './ui';

export function Manage() {
  const { snap, ix, today, habits, me, partner } = useData();
  const [tab, setTab] = useState<'habits' | 'challenges'>('habits');
  const [habit, setHabit] = useState<Habit | 'new' | null>(null);
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [creating, setCreating] = useState(false);
  const archived = snap.habits.filter((h) => h.archived_at);
  const phase = (c: Challenge) => challengeProgress(ix, c, [me.id]).phase;
  const groups = ([['active', 'Běží'], ['upcoming', 'Chystá se'], ['finished', 'Dokončené']] as const)
    .map(([k, t]) => [t, snap.challenges.filter((c) => phase(c) === k).sort((a, b) => (b.end_day ?? '9999').localeCompare(a.end_day ?? '9999'))] as const);
  const habitGroups: [string, Habit[]][] = [
    ['Plníme oba', habits.filter((h) => h.mode === 'together')], ['Jen já', habits.filter((h) => h.mode === 'solo' && h.owner_id === me.id)],
    ['Soukromé, vidíš jen ty', habits.filter((h) => h.mode === 'private')],
    [`Jen ${partner?.display_name}`, habits.filter((h) => h.mode === 'solo' && h.owner_id !== me.id)]];
  return (
    <Page title="Cíle">
      <Segmented label="Sekce" value={tab} onChange={setTab} options={[['habits', 'Návyky'], ['challenges', 'Výzvy']]} />
      <p className="mt-3 text-[15px] text-muted">{tab === 'habits' ? 'Co chcete dělat pravidelně, třeba každý den nebo třikrát týdně.' : 'Něco navíc: s termínem, na počet, nebo navždy.'}</p>
      {tab === 'habits' ? <>
        <Button className="my-4 w-full" onClick={() => setHabit('new')}><Plus size={20} />Přidat návyk</Button>
        {habitGroups.map(([name, list]) => list.length > 0 && <section key={name} className="mb-5"><h2 className="mb-1 text-lg font-bold">{name}</h2><ul>{list.map((h) => {
          const can = h.mode === 'together' || h.owner_id === me.id;
          return <li key={h.id} className="border-b border-line last:border-0"><button type="button" disabled={!can} onClick={() => setHabit(h)} className="flex min-h-16 w-full items-center gap-3 text-left">
            <span className={cx('grid size-11 shrink-0 place-items-center rounded-xl', can ? 'bg-me-soft text-me' : 'bg-partner-soft text-partner')}><HabitIcon name={h.icon} /></span>
            <span className="min-w-0 flex-1"><b className="block font-semibold [overflow-wrap:anywhere]">{h.title}</b><span className="text-sm text-muted">{targetText(h)}</span></span>{can && <ChevronRight size={20} className="text-muted" />}</button></li>;
        })}</ul></section>)}
        {archived.length > 0 && <details className="mt-2"><summary className="min-h-11 content-center font-semibold text-muted">Archiv ({archived.length})</summary>
          <ul>{archived.map((h) => <li key={h.id} className="flex min-h-14 items-center gap-3 text-muted"><HabitIcon name={h.icon} /><span className="flex-1">{h.title}</span>
            {(h.mode === 'together' || h.owner_id === me.id) && <Button tone="plain" className="px-2" onClick={() => archiveHabit(h, false)}>Obnovit</Button>}</li>)}</ul></details>}
      </> : <>
        <Button className="my-4 w-full" onClick={() => setCreating(true)}><Plus size={20} />Vyhlásit výzvu</Button>
        {!snap.challenges.length && <p className="rounded-2xl bg-surface p-6 text-center text-muted">Výzva může mít konec, třeba 30 dní bez cukru, nebo ji můžete držet navždy.</p>}
        {groups.map(([name, list]) => list.length > 0 && <section key={name} className="mb-6"><h2 className="mb-2 text-lg font-bold">{name}</h2>
          <div className="grid gap-3">{list.map((c) => <ChallengeCard key={c.id} c={c} day={today} onOpen={() => setChallenge(c)} />)}</div></section>)}
      </>}
      {habit && <HabitForm habit={habit === 'new' ? undefined : habit} onClose={() => setHabit(null)} />}
      {creating && <ChallengeForm onClose={() => setCreating(false)} />}
      {challenge && <ChallengeSheet c={challenge} onClose={() => setChallenge(null)} />}
    </Page>
  );
}
