# Habb: návyky ve dvou

PWA pro dvojici přátel: společné i osobní návyky, freeze, sezónní výzvy, chat s neomezenou historií a statistiky.
Next.js 16, React 19, TypeScript, Tailwind 4, Supabase (Auth, Postgres, Realtime, Storage), Web Push.

## Vyzkoušet lokálně

```bash
npm install
```
```bash
npm run dev
```

Bez proměnných prostředí běží **ukázkový režim** s vymyšlenými daty. S nimi (viz `.env.example`) se připojí k Supabase.

## Nasazení zdarma (asi 15 minut)

### 1. Supabase
1. Na [supabase.com](https://supabase.com) založ projekt (Free, region Frankfurt).
2. **SQL Editor → New query**, vlož celý obsah [`supabase/migrations/20261223000000_init.sql`](supabase/migrations/20261223000000_init.sql) a dej **Run**. Vytvoří tabulky, oprávnění, úložiště i realtime. Spouští se jen jednou.
3. **Authentication → Sign In / Providers → Email**: vypni **Confirm email**. Vestavěný e-mail Supabase doručuje jen členům tvého týmu, takže by se parťák nezaregistroval.
4. V nastavení API klíčů si zkopíruj **Project URL** a **publishable** (nebo starší **anon**) klíč. Tajný `secret`/`service_role` klíč aplikace nepotřebuje, nikam ho nedávej.

### 2. Klíče pro notifikace (volitelné)
```bash
npx web-push generate-vapid-keys
```

### 3. Vercel
1. Na [vercel.com/new](https://vercel.com/new) se přihlas přes GitHub a importuj tenhle repozitář. Nic nepřenastavuj.
2. Do **Environment Variables** přidej:

| Proměnná | Hodnota |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | publishable / anon klíč |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Public Key z kroku 2 |
| `VAPID_PRIVATE_KEY` | Private Key z kroku 2 |

3. **Deploy**. Odkaz je pak v projektu pod **Domains** (`něco.vercel.app`). Pošli právě tenhle; adresy jednotlivých nasazení chtějí přihlášení k Vercelu.
4. V Supabase **Authentication → URL Configuration** nastav tenhle odkaz jako **Site URL**.

Proměnné `NEXT_PUBLIC_*` se zapékají při buildu: po jejich změně dej ve Vercelu **Redeploy**.

### 4. Spárování
Založ si účet, klepni na **Založit dvojici** a pošli pozvánku. Parťák se zaregistruje a zadá kód (platí jednou).
Pak v Supabase vypni **Allow new users to sign up**, ať se nikdo další nezaregistruje.

## Instalace na telefon

**iPhone (iOS 16.4+):** otevři odkaz v Safari → **Sdílet** → **Přidat na plochu**. Pak Habb spusť z ikony, přihlas se a v Nastavení zapni notifikace (na iPhonu fungují jen z nainstalované verze).

**Android:** otevři odkaz v Chromu → nabídka **⋮** → **Přidat na plochu / Instalovat aplikaci**, nebo tlačítko v Nastavení Habb.

## Limity bezplatných tarifů
- Supabase Free: databáze 500 MB, média 1 GB, soubor nejvýš 50 MB. Fotky se proto před odesláním zmenšují, videa nad 12 MB převádějí na 720p, pokud to prohlížeč umí.
- Projekt bez provozu se po týdnu uspí; probudíš ho v administraci. Při denním používání se to nestane.

## Architektura

```
src/app/                 stránka, layout, /api/push (jediný serverový kód)
src/components/          obrazovky: Today, Chat, Stats, Manage + formuláře a listy
src/lib/metrics.ts       všechny výpočty (čisté funkce, metrics.test.ts)
src/lib/store.ts         stav, offline fronta, chat
src/lib/backend.ts       rozhraní datové vrstvy
  supabase-backend.ts    skutečný server
  demo-backend.ts        ukázka v paměti
public/sw.js             service worker: offline start, push
supabase/migrations/     schéma, RLS, storage, realtime
```

Obrazovka = poslední známý stav serveru + fronta neodeslaných změn. Zápis je vidět okamžitě, přežije restart bez signálu a odmítnutá změna se sama vrátí.

### Datový model

| Tabulka | K čemu |
|---|---|
| `profiles`, `pairs`, `pair_members` | uživatelé a dvojice; klíč `(pair_id, slot 1/2)` nepustí třetího |
| `habits` | typ `binary/count/duration`, cíl, `weekly_target`, režim `together/solo/private` (private vidí jen vlastník) |
| `habit_logs` | hodnota za den, náročnost 1–5 a **cíl platný v den záznamu** |
| `day_checkins` | energie dne 1–5 |
| `freezes` | období, důvod, volitelně jen jeden návyk, příznak „zadáno zpětně“ |
| `day_comments` | komentáře k návyku nebo výzvě za konkrétní den; s vyplněným `until` je to důvod nesplnění platný do toho dne |
| `challenges`, `challenge_logs` | výzvy: dny nebo součet, každý svůj cíl nebo společný; `target` a `end_day` null = navždy |
| `messages`, `message_media`, `message_reactions` | chat, přílohy, reakce |
| `push_subscriptions` | zařízení pro notifikace |

Každý řádek patří dvojici a Row Level Security pouští jen její členy; zapisovat jde jen za sebe. Média jsou v soukromém úložišti za dočasnými podepsanými odkazy.

### Jak se počítá
- **Série:** freeze ji nepřeruší ani neprodlouží. U týdenních návyků se počítá po týdnech.
- **Úspěšnost 30 dní:** splněné ÷ hodnocené dny. Freeze a dosud nesplněný dnešek jsou mimo jmenovatel; splnění během freeze se počítá.
- **Týdenní cíl a freeze:** cíl se poměrně sníží (3× týdně a 4 dny nemoc = 1×), celý zmražený týden je neutrální.
- **Výzvy a freeze:** cíl ve dnech klesne jen o dny, které se už nevejdou. Kilometry freeze nemění.
- **Rytmus dvojice:** ze dnů, kdy společný návyk splnil aspoň jeden, podíl těch, kdy oba. Dny omluveného parťáka se vynechají.
- **Energie:** Pearsonova korelace energie dne a podílu splněných návyků, od 10 dnů.

## Kontroly

```bash
npm test
```
```bash
npm run typecheck
```

Integrační test oprávnění potřebuje Docker a běžící `npx supabase start`:
```bash
npm run test:db
```
