/**
 * NexG confirms each merchant's API connection before it goes live (owner,
 * 7 Dec 2026). A merchant owner asks from the merchant portal; staff with
 * super_admin or merchant_ops confirm or refuse in Admin. Until confirmed,
 * the owner cannot issue a live key that makes changes (merchant_write).
 *
 * The rules live in supabase/migrations/20270391000100_api_live_access.sql.
 * This file only reads what rpc_api_live_access_staff answers and puts it in
 * plain words, for the merchant page card and the Settings › API list.
 */

export type LiveAccessState = 'requested' | 'confirmed' | 'refused';

/** One merchant's row as rpc_api_live_access_staff answers it. */
export interface LiveAccessRow {
  merchant_id: string;
  trading_name: string | null;
  city: string | null;
  state: LiveAccessState;
  request_note: string | null;
  requested_at: string;
  decision_note: string | null;
  decided_at: string | null;
  /** The staff member's display name. */
  decided_by: string | null;
  /** Active test keys. */
  test_keys: number;
  last_test_call: string | null;
  /** Active live keys that may make changes. */
  live_change_keys: number;
}

/** What staff can do from the card. Withdraw is a refusal after a confirm. */
export type LiveAccessDecision = 'confirm' | 'refuse' | 'withdraw';

const STATES = new Set<LiveAccessState>(['requested', 'confirmed', 'refused']);

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value : null);
const count = (value: unknown) => {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

/** The staff list, tolerant of a missing or odd answer. Unknown rows are dropped. */
export function parseLiveAccessRows(data: unknown): LiveAccessRow[] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((raw): LiveAccessRow[] => {
    if (!raw || typeof raw !== 'object') return [];
    const r = raw as Record<string, unknown>;
    const id = text(r.merchant_id);
    const state = r.state as LiveAccessState;
    const requestedAt = text(r.requested_at);
    if (!id || !STATES.has(state) || !requestedAt) return [];
    return [
      {
        merchant_id: id,
        trading_name: text(r.trading_name),
        city: text(r.city),
        state,
        request_note: text(r.request_note),
        requested_at: requestedAt,
        decision_note: text(r.decision_note),
        decided_at: text(r.decided_at),
        decided_by: text(r.decided_by),
        test_keys: count(r.test_keys),
        last_test_call: text(r.last_test_call),
        live_change_keys: count(r.live_change_keys),
      },
    ];
  });
}

/** The requests still waiting for NexG, oldest first, so the longest wait is on top. */
export function waitingForNexg(rows: LiveAccessRow[]): LiveAccessRow[] {
  return rows
    .filter((r) => r.state === 'requested')
    .sort((a, b) => Date.parse(a.requested_at) - Date.parse(b.requested_at));
}

/** 5 Dec 2026, in Nairobi time. */
export const liveAccessDay = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    timeZone: 'Africa/Nairobi',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

/** 5 Dec 2026, 14:30, in Nairobi time. */
export const liveAccessWhen = (iso: string) =>
  `${liveAccessDay(iso)}, ${new Date(iso).toLocaleTimeString('en-GB', {
    timeZone: 'Africa/Nairobi',
    hour: '2-digit',
    minute: '2-digit',
  })}`;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Whether they have practised with test keys, in a few words. */
export function practiceSummary(row: Pick<LiveAccessRow, 'test_keys' | 'last_test_call'>): string {
  const keys = row.test_keys > 0 ? plural(row.test_keys, 'test key', 'test keys') : 'No test keys';
  const call = row.last_test_call
    ? `last test call ${liveAccessWhen(row.last_test_call)}`
    : 'no test calls yet';
  return `${keys}, ${call}`;
}

/** The status pill: a short label and its tone. */
export function liveAccessBadge(state: LiveAccessState | 'none'): {
  label: string;
  className: string;
} {
  switch (state) {
    case 'requested':
      return { label: 'Waiting for NexG', className: 'bg-warning-bg text-warning' };
    case 'confirmed':
      return { label: 'Confirmed', className: 'bg-success-bg text-success' };
    case 'refused':
      return { label: 'Not confirmed', className: 'bg-danger-bg text-danger' };
    default:
      return { label: 'Not asked yet', className: 'bg-border/50 text-muted' };
  }
}

/** One sentence on where things stand. */
export function liveAccessHeadline(row: LiveAccessRow | null): string {
  if (!row) {
    return 'Not asked yet. The owner asks from their merchant portal (Settings, API and webhooks) once their developer has built with test keys.';
  }
  const by = row.decided_by ? ` by ${row.decided_by}` : '';
  switch (row.state) {
    case 'requested':
      return `Waiting for NexG since ${liveAccessWhen(row.requested_at)}.`;
    case 'confirmed':
      return row.decided_at
        ? `Confirmed on ${liveAccessDay(row.decided_at)}${by}. Their live keys may make changes.`
        : 'Confirmed. Their live keys may make changes.';
    case 'refused':
      return row.decided_at
        ? `Refused or withdrawn on ${liveAccessDay(row.decided_at)}${by}. Their live keys cannot make changes.`
        : 'Refused or withdrawn. Their live keys cannot make changes.';
  }
}

export const NOTE_MAX = 500;
