import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * PUT /v1/catalog/items, PUT /v1/catalog/stock, GET /v1/catalog/items?include=stock
 * and keys for one branch (20270393000100). Supabase is replaced by a fake
 * that answers the key lookup, the rate limiter and the catalogue functions,
 * and records what was called. The rules themselves live in the database
 * and are tested in supabase/tests/294_api_product_sync.sql.
 */

const { rpc, createClient } = vi.hoisted(() => ({
  rpc: vi.fn(),
  createClient: vi.fn(),
}));
vi.mock('@supabase/supabase-js', () => ({ createClient }));

import { authenticate } from '../lib/auth';
import { GET as listItems, PUT as syncItems } from '../app/v1/catalog/items/route';
import { PUT as setStock } from '../app/v1/catalog/stock/route';
import { GET as listReservations } from '../app/v1/reservations/route';

type Result = { data: unknown; error: unknown };

const MERCHANT_ID = '22222222-2222-4222-8222-222222222222';
const BRANCH_ID = '33333333-3333-4333-8333-333333333333';
const ITEM_ID = '8a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const KEY = {
  key_id: '11111111-1111-4111-8111-111111111111',
  merchant_id: MERCHANT_ID,
  scopes: ['public_read', 'merchant_read', 'catalogue_write'],
  rate_limit: 60,
  environment: 'live',
  branch_id: null,
};
const BRANCH_KEY = { ...KEY, branch_id: BRANCH_ID };

function answer(fn: (name: string, args: Record<string, unknown>) => Result, key: object = KEY) {
  rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => {
    if (name === 'fn_api_key_lookup') return { data: [key], error: null };
    if (name === 'fn_api_request_spend') {
      return { data: [{ allowed: true, retry_after: 0, remaining: 59 }], error: null };
    }
    if (name.startsWith('rpc_catalogue_')) return fn(name, args);
    throw new Error(`unexpected rpc ${name}`);
  });
}
const calls = (name: string) => rpc.mock.calls.filter(([n]) => n === name);

const put = (handler: (r: Request) => Promise<Response>, path: string, body: unknown) =>
  handler(
    new Request(`https://api.test${path}`, {
      method: 'PUT',
      headers: { 'x-api-key': 'a-catalogue-key', 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
const sync = (body: unknown) => put(syncItems, '/v1/catalog/items', body);
const stock = (body: unknown) => put(setStock, '/v1/catalog/stock', body);

let errorLog: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-anon-key');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-server-key');
  vi.stubEnv('API_TRUSTED_PROXY_IP_HEADER', '');
  vi.stubEnv('BOOKING_ENGINE_URL', 'https://engine.test');
  vi.stubEnv('BOOKING_BRIDGE_SECRET', 'secret');
  createClient.mockReturnValue({ rpc });
  errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  errorLog.mockRestore();
});

describe('PUT /v1/catalog/items', () => {
  it('sends the products to the database by code and answers what happened', async () => {
    const outcome = {
      ok: true,
      applied: true,
      created: 1,
      updated: 0,
      unchanged: 0,
      items: [{ code: 'HP-0231', action: 'created', item_id: ITEM_ID, variant_id: null }],
    };
    answer(() => ({ data: outcome, error: null }));
    const items = [
      { code: 'HP-0231', name: 'Silk eye mask', price_kes: 1800, section: 'Accessories' },
    ];

    const res = await sync({ items });

    expect(res.status).toBe(200);
    expect(calls('rpc_catalogue_items_sync_api')[0]?.[1]).toEqual({
      p_api_key: 'a-catalogue-key',
      p_items: items,
    });
    const body = await res.json();
    expect(body).toEqual({
      ok: true,
      data: {
        applied: true,
        created: 1,
        updated: 0,
        unchanged: 0,
        items: outcome.items,
      },
      meta: { api_version: 'v1' },
    });
  });

  it('refuses a malformed list without asking the database', async () => {
    answer(() => ({ data: null, error: null }));
    for (const body of [
      {},
      { items: [] },
      { items: [{ code: 'has space', name: 'x', price_kes: 10 }] },
      { items: [{ code: 'A1', price_kes: 10.5 }] },
      { items: [{ code: 'A1', colour: 'red' }] },
      { items: [{ code: 'A1' }, { code: 'a1' }] },
      { items: Array.from({ length: 101 }, (_, n) => ({ code: `C${n}` })) },
    ]) {
      const res = await sync(body);
      expect(res.status, JSON.stringify(body).slice(0, 60)).toBe(400);
    }
    expect(calls('rpc_catalogue_items_sync_api')).toHaveLength(0);
  });

  it('turns the database’s refusals into the API’s errors', async () => {
    const cases: [{ code: string; message: string }, number][] = [
      [{ code: '22023', message: 'Item 1 (A1): a new product needs name and price_kes.' }, 400],
      [{ code: '23505', message: 'The code A1 is already used by another product.' }, 409],
      [{ code: '42501', message: 'A branch key sends its branch’s stock only.' }, 403],
      [{ code: '42501', message: 'That API key is not valid.' }, 401],
    ];
    for (const [error, status] of cases) {
      answer(() => ({ data: null, error }));
      const res = await sync({ items: [{ code: 'A1' }] });
      expect(res.status, error.message).toBe(status);
      expect((await res.json()).error.message).toBe(error.message);
    }
  });
});

describe('PUT /v1/catalog/stock', () => {
  it('sends the counts by code, null to stop counting', async () => {
    const lines = [
      { code: 'HP-0231', on_hand: 14, branch_id: BRANCH_ID },
      { code: 'HP-0107', on_hand: null, branch_id: BRANCH_ID },
    ];
    answer(() => ({ data: { ok: true, applied: true, lines: [] }, error: null }));

    const res = await stock({ stock: lines });

    expect(res.status).toBe(200);
    expect(calls('rpc_catalogue_stock_set_api')[0]?.[1]).toEqual({
      p_api_key: 'a-catalogue-key',
      p_lines: lines,
    });
  });

  it('refuses a malformed count without asking the database', async () => {
    answer(() => ({ data: null, error: null }));
    for (const line of [
      { code: 'A1', on_hand: -1 },
      { code: 'A1', on_hand: 1.5 },
      { code: 'A1' },
      { code: '', on_hand: 1 },
      { code: 'A1', on_hand: 1, branch_id: 'not-a-uuid' },
    ]) {
      const res = await stock({ stock: [line] });
      expect(res.status, JSON.stringify(line)).toBe(400);
    }
    const twice = await stock({
      stock: [
        { code: 'A1', on_hand: 1, branch_id: BRANCH_ID },
        { code: 'a1', on_hand: 2, branch_id: BRANCH_ID },
      ],
    });
    expect(twice.status).toBe(400);
    expect(calls('rpc_catalogue_stock_set_api')).toHaveLength(0);
  });

  it('answers 404 when the database knows none of the codes', async () => {
    answer(() => ({
      data: null,
      error: {
        code: 'P0002',
        message: 'No product or version has the code ZZ9. Nothing was saved.',
      },
    }));
    const res = await stock({ stock: [{ code: 'ZZ9', on_hand: 1 }] });
    expect(res.status).toBe(404);
  });
});

describe('GET /v1/catalog/items?include=stock', () => {
  const list = (query = '') =>
    listItems(
      new Request(`https://api.test/v1/catalog/items${query}`, { headers: { 'x-api-key': 'k' } }),
    );

  it('asks for counts only when include=stock is sent', async () => {
    answer(() => ({ data: { ok: true, items: [] }, error: null }));
    await list();
    await list('?include=stock');
    expect(calls('rpc_catalogue_items_api').map(([, args]) => args)).toEqual([
      { p_api_key: 'k' },
      { p_api_key: 'k', p_include_stock: true },
    ]);
  });

  it('refuses another include', async () => {
    answer(() => ({ data: { ok: true, items: [] }, error: null }));
    const res = await list('?include=photos');
    expect(res.status).toBe(400);
    expect(calls('rpc_catalogue_items_api')).toHaveLength(0);
  });
});

describe('keys for one branch', () => {
  it('carries the branch from the key lookup', async () => {
    answer(() => ({ data: null, error: null }), BRANCH_KEY);
    const credential = await authenticate(
      new Request('https://api.test/v1/orders', { headers: { 'x-api-key': 'k' } }),
    );
    expect(credential.branchId).toBe(BRANCH_ID);
    expect(credential.merchantId).toBe(MERCHANT_ID);
  });

  it('refuses a branch on a key with no merchant', async () => {
    answer(() => ({ data: null, error: null }), { ...BRANCH_KEY, merchant_id: null });
    await expect(
      authenticate(new Request('https://api.test/v1/orders', { headers: { 'x-api-key': 'k' } })),
    ).rejects.toThrow('The API key could not be checked.');
  });

  it('keeps bookings, which have no branches yet, from a branch key', async () => {
    answer(() => ({ data: null, error: null }), BRANCH_KEY);
    const res = await listReservations(
      new Request('https://api.test/v1/reservations', { headers: { 'x-api-key': 'k' } }),
    );
    expect(res.status).toBe(403);
    expect((await res.json()).error.message).toMatch(/one branch/);
    // Refused before any token is spent or the booking engine is asked.
    expect(calls('fn_api_request_spend')).toHaveLength(0);
  });
});
