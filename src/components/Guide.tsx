'use client';
import { useData } from './hooks';
import { Button, Sheet } from './ui';

export function Guide({ onClose }: { onClose: () => void }) {
  const { partner } = useData();
  const name = partner?.display_name ?? 'parťák';
  const steps: [string, string][] = [
    ['Splnil se cíl? Klepni na kolečko vpravo.', `Zelené kolečko je tvoje. Oranžové ukazuje, jak je na tom ${name}.`],
    ['Nesplnil se? Napiš proč.', 'Druhý den se Habb zeptá na důvod. Když jsi třeba na akci, může jeden důvod platit i na další dny.'],
    ['Chceš vědět víc? Klepni na název.', 'Najdeš tam komentáře, zápis za včerejšek a poslední čtyři týdny.'],
    ['Nový cíl přidáš dole v záložce Cíle.', 'Návyk je pravidelný, třeba každý den. Výzva je něco navíc, s termínem nebo navždy.'],
    ['Nemoc nebo cesta? Použij Freeze.', 'Omluví vybrané dny a série se nepřeruší.'],
  ];
  return (
    <Sheet title="Jak Habb funguje" onClose={onClose} footer={<Button onClick={onClose}>Rozumím</Button>}>
      <ol className="grid gap-4 py-2">{steps.map(([t, d], i) => (
        <li key={t} className="flex gap-3"><span className="grid size-8 shrink-0 place-items-center rounded-full bg-me-soft font-bold text-me">{i + 1}</span><p><b className="block">{t}</b><span className="text-[15px] text-muted">{d}</span></p></li>))}</ol>
    </Sheet>);
}
