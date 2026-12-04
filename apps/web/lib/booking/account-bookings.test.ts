import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({ forward: vi.fn(), record: vi.fn() }));
vi.mock('./bridge', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  forwardBookingRequest: mock.forward,
}));
vi.mock('./app-session', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  recordAppBooking: mock.record,
}));

import { loadAccountEngineBookings } from './account-bookings';

const merchant = '12345678-1234-4234-8234-123456789abc';
const user = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const row = (id: string, status: string) => ({
  id: `row-${id}`,
  merchant_id: merchant,
  engine_booking_id: id,
  customer_token: 'secret-token-'.padEnd(43, 'x'),
  customer_ref: `account_${user}`,
  title: 'Wedding reception',
  status,
  starts_at: null,
  ends_at: null,
  total_cents: null,
  payment_state: status === 'accepted' ? 'awaiting_payment' : 'not_required',
  amount_due_cents: status === 'accepted' ? 20000000 : null,
  hold_expires_at: null,
  booking_code: null,
  created_at: '2026-12-03T08:00:00Z',
});

/** A Supabase client stand-in: the saved rows, then the merchant names. */
function client(rows: unknown[]) {
  const chain = (data: unknown) => {
    const q: Record<string, unknown> = {};
    for (const k of ['select', 'is', 'order', 'in']) q[k] = () => q;
    q.limit = () => Promise.resolve({ data, error: null });
    q.then = (resolve: (v: unknown) => unknown) => resolve({ data, error: null });
    return q;
  };
  return {
    from: (table: string) =>
      table === 'merchant_public'
        ? chain([{ id: merchant, trading_name: 'Akinyi Events' }])
        : chain(rows),
  };
}

beforeEach(() => {
  mock.forward.mockReset();
  mock.record.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe('Account > Bookings: booking engine bookings', () => {
  it('lists the saved bookings with the business name, and never the private token', async () => {
    vi.stubEnv('BOOKING_ENGINE_URL', '');
    const list = await loadAccountEngineBookings(client([row('bk1', 'accepted')]));
    expect(list).toHaveLength(1);
    expect(list![0]).toMatchObject({
      id: 'row-bk1',
      merchantName: 'Akinyi Events',
      paymentState: 'awaiting_payment',
      amountDueCents: 20000000,
    });
    expect(JSON.stringify(list)).not.toContain('secret-token');
    expect(mock.forward).not.toHaveBeenCalled();
  });

  it('reads open bookings from the engine again while it runs, but not finished ones', async () => {
    vi.stubEnv('BOOKING_ENGINE_URL', 'https://booking.example.test');
    vi.stubEnv('BOOKING_BRIDGE_SECRET', 's'.repeat(40));
    mock.forward.mockResolvedValue(Response.json({ id: 'bk1', status: 'accepted' }));
    await loadAccountEngineBookings(client([row('bk1', 'pending'), row('bk2', 'completed')]));
    expect(mock.forward).toHaveBeenCalledTimes(1);
    const [, parts, identity, audience, options] = mock.forward.mock.calls[0]!;
    expect(parts).toEqual(['bookings', 'bk1']);
    expect(identity).toEqual({ businessId: merchant, userId: `account_${user}`, role: 'customer' });
    expect(audience).toBe('customer');
    expect(options).toMatchObject({ appSession: true });
    expect(mock.record).toHaveBeenCalledWith(
      expect.anything(),
      merchant,
      ['bookings', 'bk1'],
      'GET',
      { id: 'bk1', status: 'accepted' },
      null,
    );
  });
});
