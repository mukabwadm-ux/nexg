'use server';

import { z } from 'zod';

import { merchantActionClient } from '@/lib/merchant-action-access';
import { createClient } from '@/lib/supabase/server';

/**
 * What Settings › API & webhooks shows a real workspace: the business's API
 * keys and webhook endpoints. Keys and endpoints are created in the developer
 * console on api.nexgapp.com, where a key is shown once; the owner can
 * revoke a key here too (revokeDeveloperKey), and ask NexG to go live with
 * the API (requestGoLive), which lets live keys make changes once NexG
 * confirms.
 *
 * Row-level security decides what comes back: members of the merchant read
 * its key records (never the key, and the hash is not selected); webhook
 * endpoints come from rpc_api_webhook_endpoints, which answers for the
 * merchants the person owns.
 */

export interface DeveloperKey {
  id: string;
  prefix: string;
  environment: 'live' | 'test';
  scopes: string[];
  /** The branch a key serves, for a key made for one branch; null for the whole business. */
  branchName: string | null;
  state: 'active' | 'expired' | 'revoked';
  createdAt: string;
  lastUsedAt: string | null;
}

export interface DeveloperEndpoint {
  id: string;
  url: string;
  environment: 'live' | 'test';
  enabled: boolean;
  lastDeliveryAt: string | null;
  lastDeliveryOk: boolean | null;
  lastStatusCode: number | null;
}

/**
 * Going live with the API: NexG confirms a business's connection before its
 * live keys may make changes (start, ready and decline orders; accept, price
 * and step bookings; book NexG services). From rpc_api_live_access.
 */
export interface GoLiveAccess {
  state: 'none' | 'requested' | 'confirmed' | 'refused';
  requestNote: string | null;
  requestedAt: string | null;
  /** NexG's note: what to fix after a refusal, or a word on confirming. */
  decisionNote: string | null;
  decidedAt: string | null;
  /** Whether the business itself is live on NexG; null when it could not be read. */
  businessLive: boolean | null;
}

export type DeveloperAccess =
  | {
      ok: true;
      isOwner: boolean;
      keys: DeveloperKey[];
      /** Null when the endpoints could not be read; the keys still show. */
      endpoints: DeveloperEndpoint[] | null;
      /** Null when the going-live state could not be read; the rest still shows. */
      goLive: GoLiveAccess | null;
    }
  | { ok: false; message: string };

const KeyRow = z.object({
  id: z.string(),
  key_prefix: z.string(),
  branch_id: z.string().nullable().optional(),
  environment: z.string().nullable().optional(),
  scopes: z.array(z.string()).nullable(),
  state: z.string(),
  created_at: z.string(),
  last_used_at: z.string().nullable(),
  expires_at: z.string().nullable(),
});

const EndpointRow = z.object({
  id: z.string(),
  merchant_id: z.string(),
  url: z.string(),
  environment: z.enum(['live', 'test']),
  enabled: z.boolean(),
  last_delivery_at: z.string().nullable(),
  last_delivery_ok: z.boolean().nullable(),
  last_status_code: z.number().nullable(),
});

const LiveAccessRow = z.object({
  merchant_id: z.string(),
  state: z.enum(['none', 'requested', 'confirmed', 'refused']),
  request_note: z.string().nullable().optional(),
  requested_at: z.string().nullable().optional(),
  decision_note: z.string().nullable().optional(),
  decided_at: z.string().nullable().optional(),
});
type LiveAccessRow = z.infer<typeof LiveAccessRow>;

function toGoLive(row: LiveAccessRow, businessLive: boolean | null): GoLiveAccess {
  return {
    state: row.state,
    requestNote: row.request_note ?? null,
    requestedAt: row.requested_at ?? null,
    decisionNote: row.decision_note ?? null,
    decidedAt: row.decided_at ?? null,
    businessLive,
  };
}

/** The going-live row for this business, from the array rpc_api_live_access returns. */
function readGoLive(
  result: { data: unknown; error: unknown },
  merchantId: string,
  businessLive: boolean | null,
): GoLiveAccess | null {
  if (result.error) return null;
  const rows = z.array(LiveAccessRow).safeParse(result.data ?? []);
  if (!rows.success) return null;
  const row = rows.data.find((r) => r.merchant_id === merchantId);
  return row ? toGoLive(row, businessLive) : null;
}

export async function loadDeveloperAccess(merchantId: string): Promise<DeveloperAccess> {
  if (!z.string().uuid().safeParse(merchantId).success) {
    return { ok: false, message: 'Developer access could not be loaded.' };
  }
  const supabase = createClient();
  // Only the current business: an owner of several sees one at a time.
  await merchantActionClient({ access: 'support', merchantId });
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, message: 'Sign in again to see developer access.' };

  const [membership, keys, endpoints, liveAccess, merchant, branches] = await Promise.all([
    supabase
      .from('merchant_user')
      .select('role')
      .eq('merchant_id', merchantId)
      .eq('user_id', user.id)
      .maybeSingle(),
    supabase
      .from('api_key')
      .select(
        'id, key_prefix, branch_id, environment, scopes, state, created_at, last_used_at, expires_at',
      )
      .eq('merchant_id', merchantId)
      .order('created_at', { ascending: false })
      .limit(50),
    supabase.rpc('rpc_api_webhook_endpoints'),
    supabase.rpc('rpc_api_live_access', { p_merchant_id: merchantId }),
    supabase.from('merchant').select('status').eq('id', merchantId).maybeSingle(),
    supabase.from('merchant_branch').select('id, name, is_primary').eq('merchant_id', merchantId),
  ]);
  // Branch names for keys made for one branch. Unreadable: the key still shows, as one branch's.
  const branchName = new Map(
    ((branches.data ?? []) as { id: string; name: string | null; is_primary: boolean }[]).map(
      (b) => [b.id, b.name ?? (b.is_primary ? 'Main branch' : 'Branch')] as const,
    ),
  );
  const status = merchant.error ? undefined : (merchant.data as { status?: string } | null)?.status;
  const businessLive = status === undefined ? null : status === 'live';

  if (keys.error) return { ok: false, message: 'Developer access could not be loaded.' };
  const keyRows = z.array(KeyRow).safeParse(keys.data ?? []);
  if (!keyRows.success) return { ok: false, message: 'Developer access could not be loaded.' };

  const now = Date.now();
  const endpointRows = endpoints.error
    ? null
    : z.array(EndpointRow).safeParse(endpoints.data ?? []);

  return {
    ok: true,
    isOwner: (membership.data as { role?: string } | null)?.role === 'owner',
    keys: keyRows.data.map((k) => ({
      id: k.id,
      prefix: k.key_prefix,
      environment: k.environment === 'test' ? 'test' : 'live',
      scopes: k.scopes ?? [],
      branchName: k.branch_id ? (branchName.get(k.branch_id) ?? 'One branch') : null,
      state:
        k.state !== 'active'
          ? 'revoked'
          : k.expires_at && Date.parse(k.expires_at) <= now
            ? 'expired'
            : 'active',
      createdAt: k.created_at,
      lastUsedAt: k.last_used_at,
    })),
    endpoints:
      endpointRows && endpointRows.success
        ? endpointRows.data
            .filter((e) => e.merchant_id === merchantId)
            .map((e) => ({
              id: e.id,
              url: e.url,
              environment: e.environment,
              enabled: e.enabled,
              lastDeliveryAt: e.last_delivery_at,
              lastDeliveryOk: e.last_delivery_ok,
              lastStatusCode: e.last_status_code,
            }))
        : null,
    goLive: readGoLive(liveAccess, merchantId, businessLive),
  };
}

export type RevokeOutcome =
  | { ok: true; message: string; access: DeveloperAccess }
  | { ok: false; message: string };

/**
 * Revokes one of the business's API keys. rpc_api_key_revoke decides who
 * may: the business owner, in a current session, as only the owner may
 * issue a key. The key stops working at once and cannot be switched back on.
 */
export async function revokeDeveloperKey(
  merchantId: string,
  keyId: string,
  reason?: string,
): Promise<RevokeOutcome> {
  const uuid = z.string().uuid();
  if (!uuid.safeParse(merchantId).success || !uuid.safeParse(keyId).success) {
    return { ok: false, message: 'No such key.' };
  }
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, message: 'Sign in again to revoke a key.' };
  await merchantActionClient({ access: 'support', merchantId });
  const { data: key, error: keyError } = await supabase
    .from('api_key')
    .select('id')
    .eq('id', keyId)
    .eq('merchant_id', merchantId)
    .maybeSingle();
  if (keyError || !key) return { ok: false, message: 'No such key.' };

  const why = reason?.trim().slice(0, 200);
  const { data, error } = await supabase.rpc('rpc_api_key_revoke', {
    p_key_id: keyId,
    ...(why ? { p_reason: why } : {}),
  });
  if (error) return { ok: false, message: error.message || 'The key could not be revoked.' };

  return {
    ok: true,
    message:
      data === false
        ? 'That key was already revoked.'
        : 'Revoked. Anything still using that key is refused from now on.',
    access: await loadDeveloperAccess(merchantId),
  };
}

export type GoLiveOutcome =
  | { ok: true; message: string; access: DeveloperAccess }
  | { ok: false; message: string };

const GO_LIVE_FAILED = 'Your request could not be sent. Try again in a moment.';
const NOTE_LIMIT = 500;

/** Plain words for each way rpc_api_live_access_request can refuse. */
function goLiveRefusal(error: { code?: string; message?: string; hint?: string | null }): string {
  if (error.hint === 'merchant_not_live') {
    return 'Your business goes live on NexG first. Then ask to go live with the API.';
  }
  if (error.code === '42501') {
    return /session/i.test(error.message ?? '')
      ? 'For your security, sign in again, then ask NexG to go live.'
      : 'Only the owner of the business can ask NexG to go live.';
  }
  return GO_LIVE_FAILED;
}

/**
 * The owner asks NexG to go live with the API. rpc_api_live_access_request
 * decides who may (the owner, in a current session, of a live business);
 * asking again while NexG is checking, or once confirmed, changes nothing.
 */
export async function requestGoLive(merchantId: string, note?: string): Promise<GoLiveOutcome> {
  if (!z.string().uuid().safeParse(merchantId).success) {
    return { ok: false, message: GO_LIVE_FAILED };
  }
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, message: 'Sign in again to ask NexG to go live.' };
  await merchantActionClient({ access: 'support', merchantId });

  const said = (note ?? '').trim().slice(0, NOTE_LIMIT);
  const { data, error } = await supabase.rpc('rpc_api_live_access_request', {
    p_merchant_id: merchantId,
    ...(said ? { p_note: said } : {}),
  });
  if (error) return { ok: false, message: goLiveRefusal(error) };
  const row = LiveAccessRow.safeParse(data);

  return {
    ok: true,
    message:
      row.success && row.data.state === 'confirmed'
        ? 'Live changes are already on for this business.'
        : 'Sent. NexG will check your connection and confirm it here.',
    access: await loadDeveloperAccess(merchantId),
  };
}
