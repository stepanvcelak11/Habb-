import type { Card, Data, Media, Message, Profile, Snapshot, TableName } from './types';

type Row = Record<string, unknown>;
/** Serializovatelná změna: jde uložit do offline fronty a zopakovat. */
export type Op =
  | { t: 'insert'; table: TableName; row: Row; local: Row }     // local = celý řádek pro okamžité zobrazení
  | { t: 'upsert'; table: TableName; row: Row; local: Row }
  | { t: 'update'; table: TableName; key: Row; patch: Row }
  | { t: 'delete'; table: TableName; key: Row }
  | { t: 'send'; id: string; kind: Message['kind']; body: string; card: Card | null; media: Media[]; at: string }
  | { t: 'react'; message: string; emoji: string; on: boolean };

/** Síťová chyba – má smysl zkusit znovu. Vše ostatní je odmítnutí serverem. */
export class RetryLater extends Error {}

export type PageQuery = { before?: number; after?: number; limit: number };
export interface SearchHit { id: string; seq: number; sender_id: string; body: string; created_at: string }

export interface Listener {
  row(table: TableName, type: 'put' | 'delete', row: Row): void;
  message(id: string): void;
  messageGone(id: string): void;
  /** Něco zásadního se změnilo nebo se obnovilo spojení → načíst znovu. */
  reload(): void;
}

export interface Backend {
  demo: boolean;
  onAuth(cb: (state: { userId: string | null; recovery: boolean }) => void): () => void;
  signIn(email: string, password: string): Promise<void>;
  /** false = Supabase vyžaduje potvrzení e-mailu */
  signUp(email: string, password: string, name: string): Promise<boolean>;
  signOut(): Promise<void>;
  requestReset(email: string): Promise<void>;
  setPassword(password: string): Promise<void>;
  createPair(): Promise<void>;
  joinPair(code: string): Promise<void>;
  updateProfile(patch: Partial<Pick<Profile, 'display_name' | 'timezone'>>): Promise<void>;
  setBackdateDays(days: number): Promise<void>;

  load(): Promise<Snapshot>;
  subscribe(l: Listener): () => void;
  apply(op: Op): Promise<void>;

  messages(q: PageQuery): Promise<Message[]>;              // vždy vzestupně podle seq
  message(id: string): Promise<Message | null>;
  search(q: string): Promise<SearchHit[]>;
  markRead(seq: number): Promise<void>;
  deleteMessage(m: Message): Promise<void>;
  upload(file: Blob, ext: string): Promise<string>;
  mediaUrls(paths: string[]): Promise<Record<string, string>>;

  pushKey: string | null;
  savePush(s: PushSubscriptionJSON): Promise<void>;
  dropPush(endpoint: string): Promise<void>;
}

export const KEYS: Record<TableName, string[]> = {
  habits: ['id'], habit_logs: ['habit_id', 'user_id', 'day'], day_checkins: ['user_id', 'day'], freezes: ['id'],
  challenges: ['id'], challenge_logs: ['challenge_id', 'user_id', 'day'], day_comments: ['id'],
};
const same = (table: TableName, a: Row, b: Row) => KEYS[table].every((k) => a[k] === b[k]);

export function patchRow<D extends Data>(data: D, table: TableName, type: 'put' | 'delete', row: Row): D {
  const rows = data[table] as unknown as Row[];
  const i = rows.findIndex((r) => same(table, r, row));
  const next = type === 'delete' ? rows.filter((_, j) => j !== i)
    : i < 0 ? [...rows, row] : rows.map((r, j) => (j === i ? { ...r, ...row } : r));
  return { ...data, [table]: next };
}

/** Totéž, co udělá server, ale hned na klientovi. */
export function applyLocal<D extends Data>(data: D, op: Op): D {
  switch (op.t) {
    case 'insert': case 'upsert': return patchRow(data, op.table, 'put', op.local);
    case 'delete': return patchRow(data, op.table, 'delete', op.key);
    case 'update': {
      const row = (data[op.table] as unknown as Row[]).find((r) => same(op.table, r, op.key));
      return row ? patchRow(data, op.table, 'put', { ...row, ...op.patch }) : data;
    }
    default: return data;
  }
}
