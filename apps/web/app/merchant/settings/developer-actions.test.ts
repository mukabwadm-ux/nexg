import { beforeEach, describe, expect, it, vi } from 'vitest';

type Result = { data: unknown; error: unknown };

const { createClient, state } = vi.hoisted(() => {
  const state = {
    user: { id: 'user-1' } as { id: string } | null,
    tables: {} as Record<string, Result>,
    rpc: { data: [], error: null } as Result,
    /** Answers for one function by name; others get `rpc`. */
    rpcs: {} as Record<string, Result>,
    rpcCalls: [] as Array<[string, unknown]>,
    calls: [] as Array<[string, string, unknown[]]>,
  };
  function query(table: string) {
    const builder: Record<string, unknown> = new Proxy(
      {},
      {
        get(_target, prop) {
          if (prop === 'then') {
            return (resolve: (value: Result) => unknown) =>
              Promise.resolve(state.tables[table] ?? { data: null, error: null }).then(resolve);
          }
          return (...args: unknown[]) => {
            state.calls.push([table, String(prop), args]);
            return builder;
          };
        },
      },
    );
    return builder;
  }
  const createClient = vi.fn(() => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    from: (table: string) => query(table),
    rpc: async (name: string, args?: unknown) => {
      state.rpcCalls.push([name, args]);
      return state.rpcs[name] ?? state.rpc;
    },
  }));
  return { createClient, state };
});
vi.mock('@/lib/supabase/server', () => ({ createClient }));
const guard = vi.hoisted(() =>
  vi.fn(async (options: { merchantId?: string }) => ({
    merchantId: options.merchantId,
  })),
);
vi.mock('@/lib/merchant-action-access', () => ({ merchantActionClient: guard }));

import { loadDeveloperAccess, requestGoLive, revokeDeveloperKey } from './developer-actions';

const MERCHANT = '22222222-2222-4222-8222-222222222222';
const OTHER = '33333333-3333-4333-8333-333333333333';

/** One row as rpc_api_live_access answers it; 'none' until someone asks. */
const liveAccess = (patch: Record<string, unknown> = {}) => ({
  merchant_id: MERCHANT,
  state: 'none',
  request_note: null,
  requested_at: null,
  decision_note: null,
  decided_at: null,
  ...patch,
});

beforeEach(() => {
  vi.clearAllMocks();
  state.user = { id: 'user-1' };
  state.calls = [];
  state.rpcs = {};
  state.rpcCalls = [];
  state.rpcs.rpc_api_live_access = { data: [liveAccess()], error: null };
  state.tables = {
    merchant: { data: { status: 'live' }, error: null },
    merchant_user: { data: { role: 'owner' }, error: null },
    api_key: {
      data: [
        {
          id: 'k1',
          key_prefix: 'a1b2c3d4',
          environment: 'live',
          scopes: ['public_read'],
          state: 'active',
          created_at: '2026-11-14T08:00:00+00:00',
          last_used_at: null,
          expires_at: null,
        },
        {
          id: 'k2',
          key_prefix: 'nexg_test_9f8e',
          environment: 'test',
          scopes: ['merchant_write'],
          state: 'active',
          created_at: '2026-11-13T08:00:00+00:00',
          last_used_at: null,
          expires_at: '2026-11-15T08:00:00+00:00',
        },
        {
          id: 'k3',
          key_prefix: 'e5f6a7b8',
          environment: null,
          scopes: null,
          state: 'revoked',
          created_at: '2026-11-12T08:00:00+00:00',
          last_used_at: null,
          expires_at: null,
        },
      ],
      error: null,
    },
  };
  state.rpc = {
    data: [
      {
        id: 'e1',
        merchant_id: MERCHANT,
        url: 'https://hooks.example.com/nexg',
        environment: 'live',
        enabled: true,
        last_delivery_at: null,
        last_delivery_ok: null,
        last_status_code: null,
      },
      {
        id: 'e2',
        merchant_id: OTHER,
        url: 'https://other.example.com/nexg',
        environment: 'live',
        enabled: true,
        last_delivery_at: null,
        last_delivery_ok: null,
        last_status_code: null,
      },
    ],
    error: null,
  };
});

describe('loading developer access for Settings', () => {
  it('answers only for the current business', async () => {
    await loadDeveloperAccess(MERCHANT);
    expect(guard).toHaveBeenCalledWith({ access: 'support', merchantId: MERCHANT });
  });

  it('reads this business’s keys and endpoints, never a key hash', async () => {
    const access = await loadDeveloperAccess(MERCHANT);
    expect(access).toMatchObject({
      ok: true,
      isOwner: true,
      keys: [
        { prefix: 'a1b2c3d4', environment: 'live', state: 'active' },
        { prefix: 'nexg_test_9f8e', environment: 'test', state: 'expired' },
        { prefix: 'e5f6a7b8', environment: 'live', state: 'revoked', scopes: [] },
      ],
      endpoints: [{ id: 'e1', url: 'https://hooks.example.com/nexg' }],
    });
    const select = state.calls.find(
      ([table, method]) => table === 'api_key' && method === 'select',
    );
    expect(String(select?.[2][0])).not.toContain('key_hash');
    expect(state.calls).toContainEqual(['api_key', 'eq', ['merchant_id', MERCHANT]]);
  });

  it('keeps the keys when the endpoints cannot be read', async () => {
    state.rpc = {
      data: null,
      error: { message: 'A current signed-in account session is required.' },
    };
    const access = await loadDeveloperAccess(MERCHANT);
    expect(access).toMatchObject({ ok: true, endpoints: null });
  });

  it('refuses a malformed id, a missing session and a failed read', async () => {
    expect(await loadDeveloperAccess('not-an-id')).toEqual({
      ok: false,
      message: 'Developer access could not be loaded.',
    });
    expect(createClient).not.toHaveBeenCalled();

    state.user = null;
    expect(await loadDeveloperAccess(MERCHANT)).toEqual({
      ok: false,
      message: 'Sign in again to see developer access.',
    });

    state.user = { id: 'user-1' };
    state.tables.api_key = { data: null, error: { message: 'boom' } };
    expect(await loadDeveloperAccess(MERCHANT)).toEqual({
      ok: false,
      message: 'Developer access could not be loaded.',
    });
  });

  it('knows a team member is not the owner', async () => {
    state.tables.merchant_user = { data: { role: 'manager' }, error: null };
    expect(await loadDeveloperAccess(MERCHANT)).toMatchObject({ ok: true, isOwner: false });
  });
});

describe('revoking a key from Settings', () => {
  const KEY = '44444444-4444-4444-8444-444444444444';

  it('revokes through the database, with the reason trimmed, and reloads the list', async () => {
    state.rpcs.rpc_api_key_revoke = { data: true, error: null };
    const result = await revokeDeveloperKey(MERCHANT, KEY, '  Leaked  ');
    expect(state.rpcCalls[0]).toEqual([
      'rpc_api_key_revoke',
      { p_key_id: KEY, p_reason: 'Leaked' },
    ]);
    expect(result).toMatchObject({
      ok: true,
      message: 'Revoked. Anything still using that key is refused from now on.',
      access: { ok: true, keys: [{ prefix: 'a1b2c3d4' }, {}, {}] },
    });
  });

  it('leaves the reason out when there is none, and says when the key was already revoked', async () => {
    state.rpcs.rpc_api_key_revoke = { data: false, error: null };
    const result = await revokeDeveloperKey(MERCHANT, KEY, '   ');
    expect(state.rpcCalls[0]).toEqual(['rpc_api_key_revoke', { p_key_id: KEY }]);
    expect(result).toMatchObject({ ok: true, message: 'That key was already revoked.' });
  });

  it("passes on the database's refusal, such as a manager trying", async () => {
    state.rpcs.rpc_api_key_revoke = {
      data: null,
      error: { message: 'Not allowed to revoke this key.' },
    };
    expect(await revokeDeveloperKey(MERCHANT, KEY)).toEqual({
      ok: false,
      message: 'Not allowed to revoke this key.',
    });
  });

  it('refuses malformed ids and a missing session before asking the database', async () => {
    expect(await revokeDeveloperKey(MERCHANT, 'k1')).toEqual({
      ok: false,
      message: 'No such key.',
    });
    state.user = null;
    expect(await revokeDeveloperKey(MERCHANT, KEY)).toEqual({
      ok: false,
      message: 'Sign in again to revoke a key.',
    });
    expect(state.rpcCalls).toEqual([]);
  });
});

describe('going live with the API', () => {
  it('reads this business’s going-live state with the rest', async () => {
    state.rpcs.rpc_api_live_access = {
      data: [
        liveAccess({ merchant_id: OTHER, state: 'confirmed' }),
        liveAccess({
          state: 'refused',
          request_note: 'Tested orders.',
          requested_at: '2026-12-01T08:00:00+00:00',
          decision_note: 'Mark orders ready only when they are.',
          decided_at: '2026-12-02T08:00:00+00:00',
        }),
      ],
      error: null,
    };
    expect(await loadDeveloperAccess(MERCHANT)).toMatchObject({
      ok: true,
      goLive: {
        state: 'refused',
        requestNote: 'Tested orders.',
        requestedAt: '2026-12-01T08:00:00+00:00',
        decisionNote: 'Mark orders ready only when they are.',
        decidedAt: '2026-12-02T08:00:00+00:00',
        businessLive: true,
      },
    });
    expect(state.rpcCalls).toContainEqual(['rpc_api_live_access', { p_merchant_id: MERCHANT }]);
    expect(state.calls).toContainEqual(['merchant', 'eq', ['id', MERCHANT]]);
  });

  it('knows when the business itself is not live yet, or could not be read', async () => {
    state.tables.merchant = { data: { status: 'approved' }, error: null };
    expect(await loadDeveloperAccess(MERCHANT)).toMatchObject({
      goLive: { state: 'none', businessLive: false },
    });
    state.tables.merchant = { data: null, error: { message: 'boom' } };
    expect(await loadDeveloperAccess(MERCHANT)).toMatchObject({
      goLive: { state: 'none', businessLive: null },
    });
  });

  it('keeps the keys when the going-live state cannot be read', async () => {
    state.rpcs.rpc_api_live_access = { data: null, error: { message: 'boom' } };
    expect(await loadDeveloperAccess(MERCHANT)).toMatchObject({ ok: true, goLive: null });
    state.rpcs.rpc_api_live_access = { data: [{ state: 'maybe' }], error: null };
    expect(await loadDeveloperAccess(MERCHANT)).toMatchObject({ ok: true, goLive: null });
    state.rpcs.rpc_api_live_access = { data: [], error: null };
    expect(await loadDeveloperAccess(MERCHANT)).toMatchObject({ ok: true, goLive: null });
  });

  it('asks NexG for the owner, with the note trimmed, and reloads the screen', async () => {
    state.rpcs.rpc_api_live_access_request = {
      data: liveAccess({ state: 'requested', request_note: 'Tested orders.' }),
      error: null,
    };
    state.rpcs.rpc_api_live_access = {
      data: [liveAccess({ state: 'requested', request_note: 'Tested orders.' })],
      error: null,
    };
    const result = await requestGoLive(MERCHANT, '  Tested orders.  ');
    expect(guard).toHaveBeenCalledWith({ access: 'support', merchantId: MERCHANT });
    expect(state.rpcCalls[0]).toEqual([
      'rpc_api_live_access_request',
      { p_merchant_id: MERCHANT, p_note: 'Tested orders.' },
    ]);
    expect(result).toMatchObject({
      ok: true,
      message: 'Sent. NexG will check your connection and confirm it here.',
      access: { ok: true, goLive: { state: 'requested', requestNote: 'Tested orders.' } },
    });
  });

  it('leaves an empty note out, cuts a long one to 500 characters, and says when it is already on', async () => {
    state.rpcs.rpc_api_live_access_request = {
      data: liveAccess({ state: 'confirmed' }),
      error: null,
    };
    expect(await requestGoLive(MERCHANT, '   ')).toMatchObject({
      ok: true,
      message: 'Live changes are already on for this business.',
    });
    expect(state.rpcCalls[0]).toEqual(['rpc_api_live_access_request', { p_merchant_id: MERCHANT }]);

    state.rpcCalls = [];
    await requestGoLive(MERCHANT, 'x'.repeat(600));
    const [, args] = state.rpcCalls[0] as [string, { p_note: string }];
    expect(args.p_note).toHaveLength(500);
  });

  it('puts each refusal in plain words', async () => {
    const refuse = async (error: Record<string, unknown>) => {
      state.rpcs.rpc_api_live_access_request = { data: null, error };
      return requestGoLive(MERCHANT);
    };
    expect(
      await refuse({
        code: '42501',
        message: 'Only the owner of the business can ask NexG to go live.',
      }),
    ).toEqual({ ok: false, message: 'Only the owner of the business can ask NexG to go live.' });
    expect(
      await refuse({ code: '42501', message: 'A current signed-in account session is required.' }),
    ).toEqual({
      ok: false,
      message: 'For your security, sign in again, then ask NexG to go live.',
    });
    expect(
      await refuse({
        code: '22023',
        hint: 'merchant_not_live',
        message: 'Your business goes live on NexG first. Then ask to go live with the API.',
      }),
    ).toEqual({
      ok: false,
      message: 'Your business goes live on NexG first. Then ask to go live with the API.',
    });
    expect(await refuse({ code: 'XX000', message: 'relation does not exist' })).toEqual({
      ok: false,
      message: 'Your request could not be sent. Try again in a moment.',
    });
  });

  it('refuses a malformed id and a missing session before asking the database', async () => {
    expect(await requestGoLive('not-an-id')).toEqual({
      ok: false,
      message: 'Your request could not be sent. Try again in a moment.',
    });
    state.user = null;
    expect(await requestGoLive(MERCHANT)).toEqual({
      ok: false,
      message: 'Sign in again to ask NexG to go live.',
    });
    expect(state.rpcCalls).toEqual([]);
  });
});
