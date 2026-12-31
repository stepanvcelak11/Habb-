export type Day = string; // YYYY-MM-DD v místním čase uživatele

export interface Profile { id: string; display_name: string; timezone: string }
export interface Pair { id: string; invite_code: string | null; freeze_backdate_days: number }

export type HabitKind = 'binary' | 'count' | 'duration';
export interface Habit {
  id: string; owner_id: string; /** private = vidí jen vlastník */ mode: 'together' | 'solo' | 'private'; title: string; icon: string;
  kind: HabitKind; target: number; unit: string; weekly_target: number | null;
  start_day: Day; archived_at: string | null;
}
export interface HabitLog { habit_id: string; user_id: string; day: Day; value: number; target: number; effort: number | null }
export interface Checkin { user_id: string; day: Day; energy: number }

export type FreezeReason = 'sick' | 'travel' | 'rest' | 'other';
export interface Freeze {
  id: string; user_id: string; habit_id: string | null; start_day: Day; end_day: Day;
  reason: FreezeReason; note: string; backdated: boolean;
}
export interface Challenge {
  id: string; created_by: string; title: string; icon: string; kind: 'days' | 'sum'; scope: 'each' | 'joint';
  /** Obojí null = výzva navždy: bez konce a bez cílového čísla. */
  target: number | null; end_day: Day | null;
  unit: string; start_day: Day;
}
/** Vyplněné je právě jedno z habit_id a challenge_id. */
export interface DayComment { id: string; user_id: string; habit_id: string | null; challenge_id: string | null; day: Day; body: string; created_at: string;
  /** Vyplněné = důvod nesplnění, který platí ode dne `day` až do tohoto dne. */ until?: Day | null }
export interface ChallengeLog { challenge_id: string; user_id: string; day: Day; value: number }

/** Karta v chatu nese otisk textu, takže zůstane čitelná i po přejmenování nebo archivaci. */
/** note = citace poznámky druhého, na kterou zpráva odpovídá. */
export interface Card { type: 'habit' | 'challenge' | 'freeze' | 'note'; ref: string; icon: string; title: string; detail: string }
export interface Media {
  kind: 'image' | 'video'; path: string; thumb_path: string | null; mime: string;
  width: number; height: number; duration: number | null; size: number;
}
export interface Reaction { user_id: string; emoji: string }
export interface Message {
  id: string; seq: number; sender_id: string; kind: 'text' | 'ping' | 'card'; body: string; card: Card | null;
  created_at: string; media: Media[]; reactions: Reaction[]; pending?: boolean;
}

export interface Tables {
  habits: Habit; habit_logs: HabitLog; day_checkins: Checkin; freezes: Freeze;
  challenges: Challenge; challenge_logs: ChallengeLog; day_comments: DayComment;
}
export type TableName = keyof Tables;
export type Data = { [K in TableName]: Tables[K][] };

export interface Snapshot extends Data {
  me: Profile; partner: Profile | null; pair: Pair | null; partnerReadSeq: number; myReadSeq: number; unread: number;
}
