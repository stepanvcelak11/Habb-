'use client';
import { MessageCircle, SendHorizontal, Trash2 } from 'lucide-react';
import { useEffect } from 'react';
import { addComment, deleteComment, markCommentsSeen, replyInChat } from '@/lib/actions';
import { fmtShort } from '@/lib/dates';
import { covers, type Goal, isAbout } from '@/lib/metrics';
import type { Day, DayComment } from '@/lib/types';
import { useData } from './hooks';
import { ConfirmButton, cx, ReplyButton } from './ui';

export const commentsOf = (all: DayComment[], g: Goal) =>
  all.filter((c) => isAbout(c, g)).sort((a, b) => a.created_at.localeCompare(b.created_at));

export function CommentCount({ goal, day }: { goal: Goal; day: Day }) {
  const { snap } = useData();
  const n = commentsOf(snap.day_comments, goal).filter((c) => covers(c, day)).length;
  return n ? <span className="inline-flex items-center gap-1 align-middle text-sm text-muted" aria-label={`Komentáře: ${n}`}><MessageCircle size={14} aria-hidden />{n}</span> : null;
}

function Comment({ c, dated }: { c: DayComment; dated?: boolean }) {
  const { snap, me, partner } = useData();
  const goal = snap.habits.find((h) => h.id === c.habit_id) ?? snap.challenges.find((x) => x.id === c.challenge_id);
  const mine = c.user_id === me.id;
  return (
    <li className="flex items-start gap-2 border-b border-line py-2 last:border-0">
      <i className={cx('mt-2 size-2.5 shrink-0 rounded-full', mine ? 'bg-me' : 'bg-partner')} />
      <div className="min-w-0 flex-1"><p className="text-[15px] [overflow-wrap:anywhere] whitespace-pre-wrap"><b>{mine ? me.display_name : partner?.display_name}</b>{c.until && <span className="text-sm text-muted"> · důvod{c.until > c.day && ` ${fmtShort(c.day)} – ${fmtShort(c.until)}`}</span>}{dated && !(c.until && c.until > c.day) && <span className="text-sm text-muted"> · {fmtShort(c.day)}</span>}<br />{c.body}</p>
        {!mine && goal && <ReplyButton onClick={() => replyInChat({ id: c.id, icon: goal.icon, about: goal.title, from: c.day, until: c.until ?? c.day, text: c.body })} />}</div>
      {mine && <ConfirmButton className="min-h-11 px-2 text-sm" label={<Trash2 size={17} aria-label="Smazat komentář" />} confirm="Smazat?" onConfirm={() => deleteComment(c)} />}
    </li>);
}

/** Vlákno k jednomu cíli a dni. Rozepsaný text drží rodič, aby ho uložilo i jeho hlavní tlačítko. */
export function Comments({ goal, day, text, onText, secret }: { goal: Goal; day: Day; text: string; onText: (t: string) => void; secret?: boolean }) {
  const { snap, me } = useData();
  const all = commentsOf(snap.day_comments, goal);
  const list = all.filter((c) => covers(c, day));
  const older = all.filter((c) => !covers(c, day)).sort((a, b) => b.day.localeCompare(a.day)).slice(0, 30);
  const unseen = list.filter((c) => c.user_id !== me.id).map((c) => c.id).join();
  useEffect(() => { if (unseen) markCommentsSeen(unseen.split(',')); }, [unseen]);
  const send = () => { if (text.trim()) { addComment(goal, day, text); onText(''); } };
  return (
    <section className="mt-5"><h3 className="mb-1.5 font-bold">{secret ? 'Poznámka ke dni' : 'Komentáře ke dni'}</h3>
      {list.length > 0 && <ul className="mb-2">{list.map((c) => <Comment key={c.id} c={c} />)}</ul>}
      <div className="flex items-end gap-2">
        <textarea rows={1} maxLength={500} aria-label="Komentář" className="field-input field-sizing-content max-h-40 min-w-0 flex-1 resize-none" placeholder={secret ? 'Uvidíš ji jen ty' : 'Jak to šlo, nebo proč ne'} value={text} onChange={(e) => onText(e.target.value)} />
        <button type="button" aria-label="Přidat komentář" disabled={!text.trim()} onClick={send} className="grid size-12 shrink-0 place-items-center rounded-xl bg-me text-white disabled:opacity-40 dark:text-[#06130d]"><SendHorizontal size={20} /></button>
      </div>
      {older.length > 0 && <details className="mt-2"><summary className="min-h-11 content-center text-[15px] font-semibold text-muted">Z jiných dní ({older.length})</summary><ul>{older.map((c) => <Comment key={c.id} c={c} dated />)}</ul></details>}
    </section>);
}
