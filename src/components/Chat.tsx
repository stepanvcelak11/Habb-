'use client';
import { ArrowDown, BellRing, ChevronLeft, ChevronRight, Copy, ImagePlus, Play, Search, SendHorizontal, Share2, Trash2, X } from 'lucide-react';
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { challengeDetail, share } from '@/lib/actions';
import { fmtFull, fmtLong, today as dayOf } from '@/lib/dates';
import { errorText } from '@/lib/errors';
import { num, plural } from '@/lib/format';
import { MAX_FILES, uploadMedia } from '@/lib/media';
import { challengeProgress, isDone } from '@/lib/metrics';
import { backend, jumpTo, loadNewer, loadOlder, markRead, openLatest, pendingMessages, react, removeMessage, send, setQuote, toast, useApp } from '@/lib/store';
import type { SearchHit } from '@/lib/backend';
import type { Card, Media, Message } from '@/lib/types';
import { useData, useMediaUrl } from './hooks';
import { HabitIcon } from './icons';
import { ConfirmButton, cx, IconButton, Sheet } from './ui';

const EMOJI = ['❤️', '🔥', '💪', '👏', '😂', '😮'];
const timeF = new Intl.DateTimeFormat('cs-CZ', { hour: '2-digit', minute: '2-digit' });
const time = (iso: string) => timeF.format(new Date(iso));

/** Odkazy v textu; vše ostatní zůstává obyčejný text. */
function Linkified({ text }: { text: string }) {
  return <>{text.split(/(https?:\/\/[^\s<>"]+)/g).map((p, i) => (i % 2 ? <a key={i} href={p} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2" onClick={(e) => e.stopPropagation()}>{p}</a> : p))}</>;
}

function Thumb({ m, onOpen, single }: { m: Media; onOpen: () => void; single: boolean }) {
  const url = useMediaUrl(m.thumb_path ?? (m.kind === 'image' ? m.path : null));
  const ratio = m.width && m.height ? Math.min(1.8, Math.max(0.7, m.width / m.height)) : 1;
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(); }} aria-label={m.kind === 'video' ? 'Přehrát video' : 'Zvětšit fotku'}
      className="relative block w-full overflow-hidden rounded-xl bg-line" style={{ aspectRatio: single ? ratio : 1 }}>
      {url && <img src={url} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />}
      {m.kind === 'video' && <><span className="absolute inset-0 m-auto grid size-13 place-items-center rounded-full bg-black/60 text-white"><Play size={24} fill="currentColor" /></span>
        {m.duration && <span className="absolute right-2 bottom-2 rounded-md bg-black/60 px-1.5 text-[13px] text-white">{Math.floor(m.duration / 60)}:{String(Math.round(m.duration % 60)).padStart(2, '0')}</span>}</>}
    </button>
  );
}

function Slide({ m, active }: { m: Media; active: boolean }) {
  const url = useMediaUrl(m.path), poster = useMediaUrl(m.thumb_path);
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (!active) video.current?.pause(); }, [active]);
  return (
    <div className="grid h-full w-full shrink-0 snap-center place-items-center p-2">
      {!url ? <span className="text-white/70">Načítám…</span> : m.kind === 'video'
        ? <video ref={video} src={url} poster={poster ?? undefined} controls playsInline autoPlay={active} className="max-h-full max-w-full" />
        : <img src={url} alt="" className="max-h-full max-w-full object-contain" style={{ backgroundImage: poster ? `url("${poster}")` : undefined, backgroundSize: 'cover' }} />}
    </div>
  );
}
function Lightbox({ media, start, onClose }: { media: Media[]; start: number; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null), track = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(start);
  const to = (n: number) => track.current?.scrollTo({ left: n * track.current.clientWidth, behavior: 'smooth' });
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); track.current!.scrollLeft = start * track.current!.clientWidth; return () => d.close(); }, [start]);
  return (
    <dialog ref={ref} className="lightbox" aria-label="Prohlížeč médií" onCancel={(e) => { e.preventDefault(); onClose(); }}
      onKeyDown={(e) => { if (e.key === 'ArrowRight') to(Math.min(media.length - 1, i + 1)); if (e.key === 'ArrowLeft') to(Math.max(0, i - 1)); }}>
      <div ref={track} className="no-bar flex h-full snap-x snap-mandatory overflow-x-auto" onScroll={(e) => setI(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
        {media.map((m, k) => <Slide key={m.path} m={m} active={k === i} />)}</div>
      <IconButton aria-label="Zavřít" onClick={onClose} className="absolute top-[max(12px,env(safe-area-inset-top))] right-3 bg-black/60"><X /></IconButton>
      {media.length > 1 && <><span className="absolute top-[max(20px,env(safe-area-inset-top))] left-4 rounded-md bg-black/60 px-2 text-sm">{i + 1} z {media.length}</span>
        {i > 0 && <IconButton aria-label="Předchozí" onClick={() => to(i - 1)} className="absolute top-1/2 left-2 bg-black/60"><ChevronLeft /></IconButton>}
        {i < media.length - 1 && <IconButton aria-label="Další" onClick={() => to(i + 1)} className="absolute top-1/2 right-2 bg-black/60"><ChevronRight /></IconButton>}</>}
    </dialog>
  );
}

/** Citovaná poznámka z návyku nebo výzvy nad odpovědí. */
const Quote = ({ card, author }: { card: Card; author?: string }) => (
  <div className="my-1 border-l-3 border-partner py-0.5 pl-3 text-left"><p className="flex items-center gap-1.5 text-sm font-semibold"><HabitIcon name={card.icon} size={16} className="shrink-0" /><span className="min-w-0 [overflow-wrap:anywhere]">{author}: {card.title}</span></p>
    <p className="text-[15px] [overflow-wrap:anywhere] whitespace-pre-wrap text-muted">{card.detail}</p></div>);

function Bubble({ m, tail, seen, selected, onSelect, onMedia, flash }: { m: Message; tail: boolean; seen: boolean; selected: boolean; onSelect: () => void; onMedia: (i: number) => void; flash: boolean }) {
  const { me, partner } = useData();
  const mine = m.sender_id === me.id;
  const grouped = [...new Set(m.reactions.map((r) => r.emoji))].map((e) => ({ e, list: m.reactions.filter((r) => r.emoji === e) }));
  return (
    <div id={`m-${m.seq}`} className={cx('flex flex-col px-4', mine ? 'items-end' : 'items-start', tail ? 'pb-2.5' : 'pb-0.5')}>
      <div role="button" tabIndex={0} aria-expanded={selected} onClick={onSelect} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onSelect(); }}
        className={cx('max-w-[82%] rounded-2xl text-left transition-shadow sm:max-w-md', m.media.length ? 'w-72 p-1.5' : 'px-3.5 py-2', mine ? 'bg-me-soft' : 'bg-surface', tail && (mine ? 'rounded-br-md' : 'rounded-bl-md'), flash && 'ring-3 ring-ice', m.pending && 'opacity-60')}>
        {m.kind === 'ping' && <span className="mb-0.5 flex items-center gap-1.5 text-sm font-semibold text-muted"><BellRing size={16} className="text-partner" />Záchranný ping</span>}
        {m.media.length > 0 && <div className={cx('grid gap-1', m.media.length > 1 && 'grid-cols-2')}>{m.media.map((x, i) => <Thumb key={x.path} m={x} single={m.media.length === 1} onOpen={() => onMedia(i)} />)}</div>}
        {m.card?.type === 'note' && <Quote card={m.card} author={mine ? partner?.display_name : me.display_name} />}
        {m.card && m.card.type !== 'note' && <div className="flex items-center gap-3 py-1"><span className={cx('grid size-11 shrink-0 place-items-center rounded-xl', m.card.type === 'freeze' ? 'hatch text-ink' : mine ? 'bg-me text-white dark:text-[#06130d]' : 'bg-partner text-[#1d0c03]')}><HabitIcon name={m.card.icon} /></span>
          <span className="min-w-0"><b className="block [overflow-wrap:anywhere]">{m.card.title}</b><span className="text-sm text-muted">{m.card.detail}</span></span></div>}
        {m.body && <p className={cx('whitespace-pre-wrap [overflow-wrap:anywhere]', m.media.length > 0 && 'px-2 pt-1.5 pb-0.5', m.kind === 'ping' && 'font-semibold')}><Linkified text={m.body} /></p>}
      </div>
      {grouped.length > 0 && <div className="relative z-1 -mt-1.5 flex gap-1 px-2">{grouped.map(({ e, list }) => (
        <button key={e} type="button" aria-pressed={list.some((r) => r.user_id === me.id)} onClick={() => react(m, e)} className={cx('min-h-7 rounded-full border bg-raise px-2 text-sm', list.some((r) => r.user_id === me.id) ? 'border-me' : 'border-line')}>{e}{list.length > 1 && ` ${list.length}`}</button>))}</div>}
      {selected && !m.pending && (
        <div className="mt-1.5 flex max-w-full flex-wrap items-center gap-0.5 rounded-2xl border border-line bg-raise px-1.5 shadow-sm">
          {EMOJI.map((e) => <button key={e} type="button" aria-label={`Reagovat ${e}`} onClick={() => { react(m, e); onSelect(); }} className="size-11 text-xl">{e}</button>)}
          {m.body && <IconButton aria-label="Kopírovat text" onClick={() => { navigator.clipboard?.writeText(m.body).then(() => toast('Zkopírováno.'), () => toast('Kopírování tu nefunguje.', true)); onSelect(); }}><Copy size={18} /></IconButton>}
          {mine && <ConfirmButton className="min-h-11 px-3" label={<Trash2 size={18} aria-label="Smazat" />} confirm="Smazat?" onConfirm={() => { onSelect(); void removeMessage(m); }} />}
        </div>)}
      {(tail || selected) && <span className="px-1 pt-0.5 text-[13px] text-muted">{m.pending ? 'Čeká na odeslání' : time(m.created_at)}{seen && ' · přečteno'}</span>}
    </div>
  );
}

function SearchPanel({ onPick, onClose }: { onPick: (h: SearchHit) => void; onClose: () => void }) {
  const { me, partner } = useData();
  const [q, setQ] = useState(''), [hits, setHits] = useState<SearchHit[] | null>(null), [failed, setFailed] = useState(false);
  useEffect(() => {
    if (q.trim().length < 2) { setHits(null); return; }
    let live = true;
    const t = setTimeout(() => backend.search(q).then((h) => { if (live) { setHits(h); setFailed(false); } }, () => { if (live) setFailed(true); }), 250);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  return (
    <Sheet title="Hledat v chatu" onClose={onClose}>
      <input autoFocus type="search" className="field-input" aria-label="Hledaný text" placeholder="Klidně bez háčků a čárek" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="mt-3 min-h-48">
        {failed ? <p className="text-bad">Hledání potřebuje připojení k internetu.</p> : hits?.length === 0 ? <p className="text-muted">Nic takového tu není.</p> : hits && <>
          <p className="mb-1 text-sm text-muted">{hits.length === 50 ? 'Posledních 50 výsledků' : `${hits.length} ${plural(hits.length, 'výsledek', 'výsledky', 'výsledků')}`}</p>
          <ul>{hits.map((h) => <li key={h.id} className="border-b border-line last:border-0"><button type="button" className="w-full py-2.5 text-left" onClick={() => onPick(h)}>
            <span className="text-sm text-muted">{h.sender_id === me.id ? 'Já' : partner?.display_name}, {fmtFull(dayOf(new Date(h.created_at)))}</span><span className="line-clamp-2 [overflow-wrap:anywhere]">{h.body}</span></button></li>)}</ul></>}
      </div>
    </Sheet>
  );
}

function ShareSheet({ onClose }: { onClose: () => void }) {
  const { snap, ix, me, partner, today, shared } = useData();
  const done = shared.filter((h) => isDone(ix.log(h.id, me.id, today)));
  const running = snap.challenges.filter((c) => c.start_day <= today && (c.end_day === null || c.end_day >= today));
  const row = (key: string, icon: string, title: string, detail: string, go: () => void) => (
    <li key={key}><button type="button" onClick={() => { go(); onClose(); }} className="flex min-h-15 w-full items-center gap-3 text-left"><span className="grid size-11 place-items-center rounded-xl bg-me-soft text-me"><HabitIcon name={icon} /></span>
      <span><b className="block font-semibold">{title}</b><span className="text-sm text-muted">{detail}</span></span></button></li>);
  return (
    <Sheet title="Sdílet do chatu" onClose={onClose}>
      {!done.length && !running.length && <p className="text-muted">Až dnes něco splníš nebo poběží výzva, půjde to poslat odsud.</p>}
      <ul>{done.map((h) => { const l = ix.log(h.id, me.id, today)!, d = h.kind === 'binary' ? 'splněno' : `${num(l.value)} ${h.unit}`.trim() + ' · splněno';
        return row(h.id, h.icon, h.title, d, () => share({ type: 'habit', ref: h.id, icon: h.icon, title: h.title, detail: d })); })}
        {running.map((c) => { const p = challengeProgress(ix, c, partner ? [me.id, partner.id] : [me.id]);
          const d = challengeDetail(c, p, (u) => (u === me.id ? me.display_name : partner!.display_name));
          return row(c.id, c.icon, c.title, d, () => share({ type: 'challenge', ref: c.id, icon: c.icon, title: c.title, detail: d })); })}</ul>
    </Sheet>
  );
}

interface Draft { id: string; file: File; url: string }
function Composer() {
  const { online, quote } = useApp();
  const { me, partner } = useData();
  const key = `habb:draft:${me.id}`;
  const [text, setText] = useState(() => { try { return sessionStorage.getItem(key) ?? ''; } catch { return ''; } });
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null), picker = useRef<HTMLInputElement>(null);
  const uploaded = useRef(new Map<string, Media>());
  const live = useRef(drafts); live.current = drafts;
  useEffect(() => () => live.current.forEach((d) => URL.revokeObjectURL(d.url)), []);
  useLayoutEffect(() => { const a = area.current!; a.style.height = 'auto'; a.style.height = `${Math.min(a.scrollHeight, 140)}px`; try { sessionStorage.setItem(key, text); } catch { /* nevadí */ } }, [text, key]);
  useEffect(() => { if (quote) area.current?.focus(); }, [quote]);
  const post = (o: { body: string; media?: Media[] }) => { send(quote ? { ...o, kind: 'card', card: quote } : o); setQuote(null); };
  const add = (files: Iterable<File>) => {
    const list = [...files].slice(0, MAX_FILES - drafts.length);
    setDrafts([...drafts, ...list.map((file) => ({ id: crypto.randomUUID(), file, url: URL.createObjectURL(file) }))]);
  };
  const remove = (d: Draft) => { URL.revokeObjectURL(d.url); setDrafts((x) => x.filter((y) => y.id !== d.id)); };
  const submit = async () => {
    const body = text.trim();
    if (progress || (!body && !drafts.length)) return;
    if (!drafts.length) { post({ body }); setText(''); area.current?.focus(); return; }
    try {
      const media: Media[] = [];
      for (const [i, d] of drafts.entries()) {
        const label = drafts.length > 1 ? `Nahrávám ${i + 1} z ${drafts.length}` : 'Nahrávám';
        setProgress(label);
        // Co už se nahrálo, se při opakování po výpadku nenahrává znovu.
        const m = uploaded.current.get(d.id) ?? await uploadMedia(d.file, (p) => setProgress(`Zmenšuji video, ${Math.round(p * 100)} %`));
        uploaded.current.set(d.id, m);
        media.push(m);
      }
      post({ body, media });
      drafts.forEach((d) => URL.revokeObjectURL(d.url));
      uploaded.current.clear(); setDrafts([]); setText('');
    } catch (e) { toast(e instanceof Error && /[ěščřžýáíé]/i.test(e.message) ? e.message : online ? errorText(e) : 'Fotky a videa jdou poslat jen s připojením.', true); }
    finally { setProgress(null); }
  };
  return (
    <div className="border-t border-line bg-bg" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); add(e.dataTransfer.files); }}>
      <div className="mx-auto max-w-3xl px-2 py-2">
        {quote && <div className="mb-2 flex items-start gap-1 rounded-xl bg-surface pl-3"><div className="max-h-28 min-w-0 flex-1 overflow-y-auto py-1.5"><Quote card={quote} author={partner?.display_name} /></div>
          <IconButton aria-label="Zrušit odpověď" onClick={() => setQuote(null)} className="text-muted"><X size={19} /></IconButton></div>}
        {drafts.length > 0 && <div className="no-bar flex gap-2 overflow-x-auto px-2 pb-2">{drafts.map((d) => (
          <div key={d.id} className="relative size-20 shrink-0 overflow-hidden rounded-xl bg-line">
            {d.file.type.startsWith('video/') ? <video src={d.url} muted playsInline preload="metadata" className="size-full object-cover" /> : <img src={d.url} alt="" className="size-full object-cover" />}
            {!progress && <button type="button" aria-label="Odebrat přílohu" onClick={() => remove(d)} className="absolute top-0 right-0 grid size-9 place-items-center"><span className="grid size-6 place-items-center rounded-full bg-black/70 text-white"><X size={15} /></span></button>}</div>))}</div>}
        {progress && <p role="status" className="px-2 pb-2 text-sm text-muted">{progress}</p>}
        <div className="flex items-end gap-0.5">
          <input ref={picker} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { add(e.target.files ?? []); e.target.value = ''; }} />
          <IconButton aria-label="Přidat fotku nebo video" disabled={!!progress} onClick={() => picker.current?.click()} className="text-muted"><ImagePlus size={23} /></IconButton>
          <IconButton aria-label="Sdílet návyk nebo výzvu" onClick={() => setSharing(true)} className="text-muted"><Share2 size={21} /></IconButton>
          <textarea ref={area} rows={1} aria-label="Zpráva" placeholder={quote ? 'Napiš odpověď' : 'Napiš zprávu'} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)}
            onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); add(e.clipboardData.files); } }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); void submit(); } }}
            className="min-h-11 min-w-0 flex-1 resize-none rounded-2xl bg-surface px-3.5 py-2.5 leading-6 placeholder:text-muted" />
          <IconButton aria-label="Odeslat" disabled={!!progress || (!text.trim() && !drafts.length)} onClick={() => void submit()} className="ml-1 bg-field text-on-field disabled:opacity-40 dark:bg-me dark:text-[#06130d]"><SendHorizontal size={20} /></IconButton>
        </div>
      </div>
      {sharing && <ShareSheet onClose={() => setSharing(false)} />}
    </div>
  );
}

export function Chat() {
  const { chat, queued, online } = useApp();
  const { snap, me, partner, today } = useData();
  const box = useRef<HTMLDivElement>(null), older = useRef<HTMLDivElement>(null), newer = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [search, setSearch] = useState(false);
  const [flash, setFlash] = useState<number | null>(null);
  const [light, setLight] = useState<{ media: Media[]; i: number } | null>(null);
  const [away, setAway] = useState(false);
  const [busy, setBusy] = useState(false);
  const list = useMemo(() => {
    if (chat.hasNewer) return chat.messages;
    const known = new Set(chat.messages.map((m) => m.id));
    return [...chat.messages, ...pendingMessages().filter((m) => !known.has(m.id))];
  }, [chat, queued]); // eslint-disable-line
  const lastId = list.at(-1)?.id;

  useEffect(() => { if (!chat.ready || chat.hasNewer) void openLatest().catch(() => {}); }, []); // eslint-disable-line
  useEffect(() => { if (document.visibilityState === 'visible' && !away) markRead(); }, [lastId, away, chat.ready]);

  // Seznam je column-reverse: drží se u konce a starší zprávy přibývají nahoře bez skoku.
  // Jen když nové zprávy přibydou dole a uživatel čte výš, je potřeba posun dorovnat.
  const prev = useRef({ height: 0, last: '' as string | undefined });
  useLayoutEffect(() => {
    const el = box.current!;
    if (prev.current.last && prev.current.last !== lastId && el.scrollTop < -80 && flash === null) el.scrollTop -= el.scrollHeight - prev.current.height;
    prev.current = { height: el.scrollHeight, last: lastId };
  }, [list, lastId]); // eslint-disable-line

  useEffect(() => {
    const io = new IntersectionObserver(async (es) => {
      for (const e of es) if (e.isIntersecting) { setBusy(true); await (e.target === older.current ? loadOlder() : loadNewer()).catch(() => {}); setBusy(false); }
    }, { root: box.current, rootMargin: '500px 0px' });
    if (older.current) io.observe(older.current);
    if (newer.current) io.observe(newer.current);
    return () => io.disconnect();
  }, [list[0]?.id, chat.hasNewer && lastId, chat.hasOlder, chat.ready]); // eslint-disable-line

  useEffect(() => {
    if (flash === null) return;
    document.getElementById(`m-${flash}`)?.scrollIntoView({ block: 'center' });
    const t = setTimeout(() => setFlash(null), 1800);
    return () => clearTimeout(t);
  }, [flash]);
  const bottom = async () => { if (chat.hasNewer) await openLatest().catch(() => {}); box.current?.scrollTo({ top: 0 }); };

  const rows: ReactNode[] = [];
  list.forEach((m, i) => {
    const d = dayOf(new Date(m.created_at)), before = list[i - 1], after = list[i + 1];
    if (!before || dayOf(new Date(before.created_at)) !== d)
      rows.push(<p key={`d-${m.id}`} className="py-3 text-center text-sm font-semibold text-muted first-letter:uppercase">{d === today ? 'Dnes' : d.slice(0, 4) === today.slice(0, 4) ? fmtLong(d) : fmtFull(d)}</p>);
    const tail = !after || after.sender_id !== m.sender_id || Date.parse(after.created_at) - Date.parse(m.created_at) > 5 * 60_000;
    const seen = m.sender_id === me.id && !m.pending && m.seq <= snap.partnerReadSeq && !list.slice(i + 1).some((x) => x.sender_id === me.id && x.seq <= snap.partnerReadSeq);
    rows.push(<Bubble key={m.id} m={m} tail={tail || seen} seen={seen} flash={flash === m.seq} selected={selected === m.id} onSelect={() => setSelected(selected === m.id ? null : m.id)} onMedia={(k) => setLight({ media: m.media, i: k })} />);
  });
  return (
    <div className="flex h-full flex-col bg-bg">
      <div className="bg-field pt-[env(safe-area-inset-top)] text-on-field"><header className="mx-auto flex min-h-16 max-w-3xl items-center justify-between px-4">
        <h1 className="truncate text-2xl font-bold">{partner?.display_name ?? 'Chat'}</h1><IconButton aria-label="Hledat v chatu" onClick={() => setSearch(true)}><Search size={22} /></IconButton></header></div>
      <div className="relative min-h-0 flex-1">
        <div ref={box} className="flex h-full flex-col-reverse overflow-y-auto overscroll-contain" onScroll={(e) => setAway(e.currentTarget.scrollTop < -300)}>
          <div className="mx-auto w-full max-w-3xl py-3">
            {chat.ready && chat.hasOlder && <div ref={older} className="py-4 text-center text-sm text-muted">{online ? 'Načítám starší zprávy…' : 'Starší zprávy se načtou po připojení.'}</div>}
            {chat.ready && !chat.hasOlder && list.length > 0 && <p className="px-6 py-4 text-center text-sm text-muted">Tady to začalo. Nic odsud nezmizí.</p>}
            {rows}
            {chat.hasNewer && <div ref={newer} className="h-8" />}
            {!list.length && <p className="px-8 py-16 text-center text-muted">{chat.ready ? partner ? 'Zatím je tu ticho. Napiš první zprávu.' : 'Zprávy tu počkají, až se parťák připojí.' : online ? 'Načítám…' : 'Jsi offline.'}</p>}
          </div>
        </div>
        {(away || chat.hasNewer) && <IconButton aria-label="Na nejnovější zprávy" onClick={() => void bottom()} className="absolute right-4 bottom-4 border border-line bg-raise shadow-md"><ArrowDown size={22} />{snap.unread > 0 && <span className="absolute -top-1 -right-1 min-w-5 rounded-full bg-partner px-1 text-[13px] font-bold text-[#1d0c03]">{snap.unread}</span>}</IconButton>}
        <span className="sr-only" role="status">{busy ? 'Načítám zprávy' : ''}</span>
      </div>
      <Composer />
      {search && <SearchPanel onClose={() => setSearch(false)} onPick={(h) => { setSearch(false); void jumpTo(h.seq).then(() => setFlash(h.seq), () => toast('Zprávu se nepodařilo načíst.', true)); }} />}
      {light && <Lightbox media={light.media} start={light.i} onClose={() => setLight(null)} />}
    </div>
  );
}
