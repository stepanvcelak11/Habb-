'use client';
import { type ReactNode, useState } from 'react';
import { errorText } from '@/lib/errors';
import { backend, refresh, signOut, toast, useApp } from '@/lib/store';
import { Button, Field } from './ui';

function Shell({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  return (
    <main className="h-full overflow-y-auto bg-field text-on-field"><div className="mx-auto flex min-h-full max-w-md flex-col justify-center px-5 pt-[max(24px,env(safe-area-inset-top))] pb-[max(24px,env(safe-area-inset-bottom))]">
      <img src="/icons/icon-192.png" alt="" width={72} height={72} className="-ml-1" />
      <h1 className="mt-4 text-4xl font-bold">{title}</h1><p className="mt-2 text-on-field-muted">{lead}</p>
      <div className="mt-6 rounded-3xl bg-bg p-5 text-ink">{children}</div></div></main>);
}
function useSubmit() {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const run = (fn: () => Promise<unknown>) => async (e?: { preventDefault(): void }) => {
    e?.preventDefault(); setBusy(true); setError('');
    try { await fn(); } catch (x) { setError(errorText(x)); } finally { setBusy(false); }
  };
  return { busy, run, error: error && <p role="alert" className="mt-3 text-[15px] text-bad">{error}</p> };
}

export function Auth() {
  const [mode, setMode] = useState<'in' | 'up' | 'reset'>('in');
  const [name, setName] = useState(''), [email, setEmail] = useState(''), [password, setPassword] = useState(''), [info, setInfo] = useState('');
  const { busy, run, error } = useSubmit();
  const go = (m: typeof mode) => { setMode(m); setInfo(''); };
  const submit = run(async () => {
    if (mode === 'in') await backend.signIn(email.trim(), password);
    else if (mode === 'reset') { await backend.requestReset(email.trim()); setInfo('Pokud účet existuje, přišel ti e-mail s odkazem.'); }
    else if (!(await backend.signUp(email.trim(), password, name.trim()))) { setInfo('Potvrď registraci odkazem v e-mailu a pak se přihlas.'); setMode('in'); }
  });
  return (
    <Shell title="Habb" lead="Návyky ve dvou. Bez důkazů, bez žebříčků.">
      <form onSubmit={submit} className="-mt-4">
        {mode === 'up' && <Field label="Jak ti říkat"><input className="field-input" required maxLength={40} autoComplete="given-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>}
        <Field label="E-mail"><input className="field-input" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        {mode !== 'reset' && <Field label="Heslo" hint={mode === 'up' ? 'Aspoň 8 znaků.' : undefined}><input className="field-input" type="password" required minLength={mode === 'up' ? 8 : undefined} autoComplete={mode === 'up' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>}
        {error}{info && <p role="status" className="mt-3 text-[15px]">{info}</p>}
        <Button type="submit" disabled={busy} className="mt-5 w-full">{mode === 'in' ? 'Přihlásit se' : mode === 'up' ? 'Vytvořit účet' : 'Poslat odkaz'}</Button>
      </form>
      <div className="mt-2 flex flex-wrap justify-between text-[15px] font-semibold text-muted *:min-h-11">
        {mode !== 'in' ? <button type="button" onClick={() => go('in')}>Už mám účet</button> : <><button type="button" onClick={() => go('up')}>Vytvořit účet</button><button type="button" onClick={() => go('reset')}>Zapomenuté heslo</button></>}</div>
    </Shell>);
}

export function NewPassword() {
  const [password, setPassword] = useState('');
  const { busy, run, error } = useSubmit();
  return <Shell title="Nové heslo" lead="Zvol si nové heslo k účtu."><form className="-mt-4" onSubmit={run(async () => { await backend.setPassword(password); toast('Heslo je změněné.'); })}>
    <Field label="Heslo" hint="Aspoň 8 znaků."><input className="field-input" type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
    {error}<Button type="submit" disabled={busy} className="mt-5 w-full">Uložit heslo</Button></form></Shell>;
}

export function Pairing() {
  const { snap } = useApp();
  const invited = new URLSearchParams(location.search).get('kod') ?? '';
  const [code, setCode] = useState(invited);
  const { busy, run, error } = useSubmit();
  return (
    <Shell title={`Ahoj, ${snap!.me.display_name}`} lead="Habb je pro dva. Jeden dvojici založí, druhý zadá kód.">
      <form onSubmit={run(async () => { await backend.joinPair(code); await refresh(); })}>
        <h2 className="text-lg font-bold">Mám kód od parťáka</h2>
        <input className="field-input mt-2 text-center text-xl! font-bold tracking-[.2em] uppercase" aria-label="Kód dvojice" required maxLength={12} autoComplete="off" autoCapitalize="characters" placeholder="ABCD2345" value={code} onChange={(e) => setCode(e.target.value)} />
        <Button type="submit" disabled={busy || code.trim().length < 8} className="mt-3 w-full">Připojit se</Button></form>
      {error}
      <div className="mt-6 border-t border-line pt-5"><h2 className="text-lg font-bold">Začínám já</h2><p className="text-[15px] text-muted">Dostaneš kód, který parťákovi pošleš.</p>
        <Button tone="soft" disabled={busy} className="mt-3 w-full" onClick={run(async () => { await backend.createPair(); await refresh(); })}>Založit dvojici</Button></div>
      <Button tone="plain" className="mt-3 w-full text-muted" onClick={() => void signOut()}>Odhlásit se</Button>
    </Shell>);
}
