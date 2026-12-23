import { useEffect, useMemo, useState } from 'react';
import { today } from '@/lib/dates';
import { buildIndex } from '@/lib/metrics';
import { backend, useApp } from '@/lib/store';

/** Dnešek, který se přetočí i v appce nechané otevřené přes půlnoc. */
export function useToday() {
  const [t, setT] = useState(() => today());
  useEffect(() => {
    const check = () => setT(today());
    const i = setInterval(check, 30_000);
    document.addEventListener('visibilitychange', check);
    return () => { clearInterval(i); document.removeEventListener('visibilitychange', check); };
  }, []);
  return t;
}
export function useData() {
  const snap = useApp().snap!;
  const t = useToday();
  const ix = useMemo(() => buildIndex(snap, t), [snap, t]);
  const habits = useMemo(() => snap.habits.filter((h) => !h.archived_at), [snap.habits]);
  // Kruhy a souhrnné statistiky stojí jen na tom, co vidí oba, aby oběma ukazovaly totéž.
  const shared = useMemo(() => habits.filter((h) => h.mode !== 'private'), [habits]);
  return { snap, ix, today: t, habits, shared, me: snap.me, partner: snap.partner };
}

// Podepsané adresy médií se žádají po dávkách, jedna žádost na vykreslení.
let batch: { paths: Set<string>; done: Promise<Record<string, string>> } | null = null;
function getUrl(path: string) {
  if (!batch) {
    const paths = new Set<string>();
    batch = { paths, done: new Promise((r) => setTimeout(r, 0)).then(() => { batch = null; return backend.mediaUrls([...paths]); }) };
  }
  batch.paths.add(path);
  return batch.done.then((u) => u[path] ?? null);
}
export function useMediaUrl(path: string | null) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setUrl(null);
    if (path) getUrl(path).then((u) => { if (live) setUrl(u); }).catch(() => {});
    return () => { live = false; };
  }, [path]);
  return url;
}
