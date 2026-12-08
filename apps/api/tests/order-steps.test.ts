import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * POST /v1/orders/{id}/start, /ready and /decline: a shop's own till takes
 * the portal's steps on a customer's order. Supabase is replaced by a fake
 * that answers the key lookup, the rate limiter and the step function, and
 * records what was called. The rules live in the database and are tested
 * there (supabase/tests/291_api_cart_orders.sql).
 */

const { rpc, createClient } = vi.hoisted(() => ({
  rpc: vi.fn(),
  createClient: vi.fn(),
}));
vi.mock('@supabase/supabase-js', () => ({ createClient }));

import { POST as start } from '../app/v1/orders/[id]/start/route';
import { POST as ready } from '../app/v1/orders/[id]/ready/route';
import { POST as decline } from '../app/v1/orders/[id]/decline/route';
import { POST as placeTest } from '../app/v1/test/orders/route';

type Result = { data: unknown; error: unknown };
type Handler = typeof start;

const ORDER_ID = '0f1e2d3c-4b5a-4697-8a8b-9c0d1e2f3a4b';
const MERCHANT_ID = '22222222-2222-4222-8222-222222222222';
const ORDER = { order_id: ORDER_ID, status: 'in_progress', stage: 'preparing' };
const KEY = {
  key_id: '11111111-1111-4111-8111-111111111111',
  merchant_id: MERCHANT_ID,
  scopes: ['public_read', 'merchant_read', 'merchant_write'],
  rate_limit: 60,
  environment: 'live',
};

function answer(result: Result, key: object = KEY) {
  rpc.mockImplementation(async (name: string) => {
    if (name === 'fn_api_key_lookup') return { data: [key], error: null };
    if (name === 'fn_api_request_spend') {
      return { data: [{ allowed: true, retry_after: 0, remaining: 55 }], error: null };
    }
    if (name === 'rpc_order_step_api' || name === 'rpc_order_step_api_test') return result;
    if (name === 'rpc_order_customer_api_test') return result;
    throw new Error(`unexpected rpc ${name}`);
  });
}
const calls = (name = 'rpc_order_step_api') => rpc.mock.calls.filter(([n]) => n === name);
const spentAs = () =>
  (rpc.mock.calls.find(([n]) => n === 'fn_api_request_spend')?.[1] as { p_operation?: string })
    ?.p_operation;

const post = (handler: Handler, step: string, body?: string, id = ORDER_ID) =>
  handler(
    new Request(`https://api.test/v1/orders/${id}/${step}`, {
      method: 'POST',
      headers: { 'x-api-key': 'a-till-key', 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body }),
    }),
    { params: { id } },
  );

const ok = (extra: object = {}) => ({
  data: { ok: true, changed: true, order: ORDER, previous_status: 'confirmed', ...extra },
  error: null,
});

let errorLog: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-anon-key');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-server-key');
  vi.stubEnv('API_TRUSTED_PROXY_IP_HEADER', '');
  createClient.mockReturnValue({ rpc });
  errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  errorLog.mockRestore();
});

describe('POST /v1/orders/{id}/start and /ready', () => {
  it('starts the order and answers with it', async () => {
    answer(ok());

    const res = await post(start, 'start');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      data: { order: ORDER, changed: true, previous_status: 'confirmed' },
      meta: { api_version: 'v1' },
    });
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(calls()[0]?.[1]).toEqual({
      p_api_key: 'a-till-key',
      p_order_id: ORDER_ID,
      p_step: 'start',
      p_reason: null,
      p_note: null,
    });
    expect(spentAs()).toBe('merchant_write');
  });

  it('takes {} as well as no body, and nothing else', async () => {
    answer(ok());

    expect((await post(start, 'start', '{}')).status).toBe(200);
    expect((await post(start, 'start', JSON.stringify({ note: 'x' }))).status).toBe(400);
    expect((await post(start, 'start', 'go')).status).toBe(400);
    expect((await post(start, 'start', undefined, 'not-an-id')).status).toBe(400);
    expect(calls()).toHaveLength(1);
  });

  it('says whether a rider search started when the order is ready', async () => {
    answer(ok({ rider_search: true, previous_status: 'in_progress' }));

    const res = await post(ready, 'ready');

    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({
      order: ORDER,
      changed: true,
      previous_status: 'in_progress',
      rider_search: true,
    });
    expect(calls()[0]?.[1]).toMatchObject({ p_step: 'ready' });
  });

  it('answers a step taken twice with changed false', async () => {
    answer({ data: { ...ok().data, changed: false, previous_status: 'in_progress' }, error: null });

    const res = await post(start, 'start');

    expect(res.status).toBe(200);
    expect((await res.json()).data.changed).toBe(false);
  });

  it('turns the database’s "not now" into 409 and its other refusals into 400', async () => {
    answer({
      data: null,
      error: {
        code: '22023',
        message: 'Wait for the customer’s payment before starting this order.',
        hint: 'awaiting_payment',
      },
    });
    const unpaid = await post(start, 'start');
    expect(unpaid.status).toBe(409);
    expect((await unpaid.json()).error).toMatchObject({
      code: 'conflict',
      message: 'Wait for the customer’s payment before starting this order.',
    });

    answer({ data: null, error: { code: '22023', message: 'Unknown step.', hint: '' } });
    expect((await post(start, 'start')).status).toBe(400);

    answer({ data: null, error: { code: 'P0002', message: 'Order not found.' } });
    expect((await post(ready, 'ready')).status).toBe(404);

    answer({ data: null, error: { code: '42501', message: 'That API key is not valid.' } });
    expect((await post(ready, 'ready')).status).toBe(401);
  });

  it('takes a test key’s step on its test order, in the sandbox', async () => {
    answer(ok(), { ...KEY, environment: 'test' });
    const test = await post(start, 'start');
    expect(test.status).toBe(200);
    expect(calls()).toHaveLength(0);
    expect(calls('rpc_order_step_api_test')[0]?.[1]).toEqual({
      p_api_key: 'a-till-key',
      p_order_id: ORDER_ID,
      p_step: 'start',
      p_reason: null,
      p_note: null,
    });
  });

  it('never reaches the database with an unbound key', async () => {
    answer(ok(), { ...KEY, merchant_id: null });
    expect((await post(start, 'start')).status).toBe(403);
    expect(calls()).toHaveLength(0);
  });

  it('needs merchant_write', async () => {
    answer(ok(), { ...KEY, scopes: ['public_read', 'merchant_read'] });

    expect((await post(start, 'start')).status).toBe(403);
    expect(calls()).toHaveLength(0);
  });
});

describe('POST /v1/orders/{id}/decline', () => {
  it('declines with the reason and answers with the refund', async () => {
    answer(ok({ refund_cents: 161625 }));

    const res = await post(
      decline,
      'decline',
      JSON.stringify({ reason: 'out_of_stock', note: 'No biryani left.' }),
    );

    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({
      order: ORDER,
      changed: true,
      previous_status: 'confirmed',
      refund_cents: 161625,
    });
    expect(calls()[0]?.[1]).toEqual({
      p_api_key: 'a-till-key',
      p_order_id: ORDER_ID,
      p_step: 'decline',
      p_reason: 'out_of_stock',
      p_note: 'No biryani left.',
    });
  });

  it('needs a reason from the list, and a note with other', async () => {
    answer(ok());

    expect((await post(decline, 'decline')).status).toBe(400);
    expect((await post(decline, 'decline', JSON.stringify({ reason: 'bored' }))).status).toBe(400);
    const other = await post(decline, 'decline', JSON.stringify({ reason: 'other' }));
    expect(other.status).toBe(400);
    expect((await other.json()).error.fields).toEqual({
      note: 'Required when the reason is other.',
    });
    expect(
      (await post(decline, 'decline', JSON.stringify({ reason: 'closing', refund: 0 }))).status,
    ).toBe(400);
    expect(calls()).toHaveLength(0);
  });

  it('refuses a started order with 409', async () => {
    answer({
      data: null,
      error: {
        code: '22023',
        message:
          'This order is preparing and can no longer be declined. Ask NexG support to cancel it.',
        hint: 'wrong_stage',
      },
    });

    const res = await post(decline, 'decline', JSON.stringify({ reason: 'closing' }));

    expect(res.status).toBe(409);
  });
});

describe('POST /v1/test/orders', () => {
  const TEST_KEY = { ...KEY, environment: 'test' };
  const ITEM = '5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a';
  const PLACED = {
    order_id: ORDER_ID,
    reference: 'TEST-261208-K7M2QX',
    channel: 'nexg',
    service: 'Sample item',
    quantity: 2,
    status: 'requested',
    stage: 'placed',
    fulfilment: 'delivery',
    payment_method: 'mpesa_stk',
    payment_status: 'paid',
    currency: 'KES',
    subtotal_cents: 100000,
    total_cents: 100000,
    scheduled_for: null,
    pickup_label: null,
    dropoff_label: null,
    created_at: '2026-12-08T09:00:00.000Z',
    branch: { branch_id: MERCHANT_ID, name: 'Main' },
    items: [],
    rider: null,
  };
  const placed = { data: { ok: true, order: PLACED }, error: null };
  const place = (body?: unknown) =>
    placeTest(
      new Request('https://api.test/v1/test/orders', {
        method: 'POST',
        headers: { 'x-api-key': 'a-till-key', 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );

  it('places one with no body, and answers 201 with the order', async () => {
    answer(placed, TEST_KEY);
    const res = await place();
    expect(res.status).toBe(201);
    expect((await res.json()).data.order).toEqual(PLACED);
    expect(calls('rpc_order_customer_api_test')[0]?.[1]).toEqual({
      p_api_key: 'a-till-key',
      p_order: {},
    });
  });

  it('passes the chosen items, fulfilment and payment on as sent', async () => {
    answer(placed, TEST_KEY);
    const body = {
      items: [{ item_id: ITEM, quantity: 3 }],
      fulfilment: 'pickup',
      payment_method: 'card',
      paid: false,
    };
    expect((await place(body)).status).toBe(201);
    expect(calls('rpc_order_customer_api_test')[0]?.[1]).toEqual({
      p_api_key: 'a-till-key',
      p_order: body,
    });
  });

  it('refuses a live key, an unknown field, and cash paid up front, before the database', async () => {
    answer(placed);
    expect((await place()).status).toBe(403);
    answer(placed, TEST_KEY);
    expect((await place({ colour: 'red' })).status).toBe(400);
    expect((await place({ payment_method: 'cash_on_delivery', paid: true })).status).toBe(400);
    expect(calls('rpc_order_customer_api_test')).toHaveLength(0);
  });

  it('turns the database’s refusals into the API’s errors', async () => {
    answer({ data: null, error: { code: '22023', message: 'No branch is yours.' } }, TEST_KEY);
    expect((await place({ branch_id: ITEM })).status).toBe(400);
    answer(
      { data: null, error: { code: 'P0005', message: 'This merchant has 500 test orders.' } },
      TEST_KEY,
    );
    expect((await place()).status).toBe(409);
  });
});
