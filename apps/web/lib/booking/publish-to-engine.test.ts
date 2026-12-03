import { beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  forward: vi.fn(),
  enabled: vi.fn(),
  identity: vi.fn(),
  bootstrap: vi.fn(),
  bootstrapIdentity: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('./bridge', () => ({
  forwardBookingRequest: mock.forward,
  bookingEngineEnabledForMerchant: mock.enabled,
  bootstrapMerchantBooking: mock.bootstrap,
}));
vi.mock('./identity', () => ({ merchantBookingIdentity: mock.identity }));
vi.mock('./onboarding-bootstrap', () => ({
  merchantBookingBootstrapIdentity: mock.bootstrapIdentity,
}));

import { linkOfferingToEngine } from './publish-to-engine';

const identity = {
  businessId: '12345678-1234-4234-8234-123456789abc',
  userId: 'u1',
  role: 'owner',
};
const offering = (schemaId: string, fields: Record<string, string> = {}) =>
  ({
    id: 'item-1',
    schemaId,
    name: 'Swedish massage',
    description: 'Sixty minutes.',
    priceMode: 'fixed',
    price: '3000',
    fields,
    resources: [],
    history: [],
  }) as never;
const json = (body: unknown, status = 200) => Response.json(body, { status });

beforeEach(() => {
  for (const fn of Object.values(mock)) fn.mockReset();
  mock.identity.mockResolvedValue(identity);
  mock.enabled.mockReturnValue(true);
});

describe('publishing a booked offering creates its engine offering (gap 7)', () => {
  it('reuses a staff resource and creates the offering', async () => {
    mock.forward.mockImplementation(async (_request: Request, parts: string[]) => {
      if (parts[0] === 'workspace') return json({ resources: [{ id: 'staff-1', kind: 'staff' }] });
      if (parts[0] === 'offerings') return json({ id: 'off-1', version: 1 }, 201);
      return json({}, 404);
    });
    const link = await linkOfferingToEngine(offering('SERVICE_APPOINTMENT_V1'));
    expect(link).toEqual({ linked: true, offeringId: 'off-1' });
    const created = mock.forward.mock.calls.find(([, parts]) => parts[0] === 'offerings')!;
    const body = await (created[0] as Request).json();
    expect(body).toMatchObject({
      model: 'APPOINTMENT',
      resourceIds: ['staff-1'],
      priceMinor: 300000,
    });
    expect((created[0] as Request).headers.get('idempotency-key')).toBeTruthy();
    expect(mock.forward.mock.calls.some(([, parts]) => parts[0] === 'resources')).toBe(false);
  });

  it('adds a pool of places and publishes the dated session for a ticket', async () => {
    mock.forward.mockImplementation(async (_request: Request, parts: string[]) => {
      if (parts[0] === 'workspace') return json({ resources: [] });
      if (parts[0] === 'resources') return json({ id: 'pool-1' }, 201);
      if (parts[0] === 'offerings' && parts.length === 1)
        return json({ id: 'off-2', version: 1 }, 201);
      if (parts[2] === 'occurrences') return json({ id: 'occ-1' }, 201);
      return json({}, 404);
    });
    const link = await linkOfferingToEngine(
      offering('EVENT_TICKET_V1', {
        session_start: '2030-02-01T18:00',
        duration_minutes: '120',
        participant_limit: '40',
      }),
    );
    expect(link).toEqual({ linked: true, offeringId: 'off-2' });
    const occurrence = mock.forward.mock.calls.find(([, parts]) => parts[2] === 'occurrences')!;
    expect(await (occurrence[0] as Request).json()).toMatchObject({
      startTime: '2030-02-01T18:00:00+03:00',
      capacity: 40,
      published: true,
    });
  });

  it('leaves cart items, linked items and businesses without the engine alone', async () => {
    expect(await linkOfferingToEngine(offering('PRODUCT_CATALOG_V1'))).toMatchObject({
      linked: false,
      reason: 'not_booked',
    });
    expect(
      await linkOfferingToEngine({
        ...(offering('SERVICE_APPOINTMENT_V1') as object),
        bookingOfferingId: 'off-9',
      } as never),
    ).toEqual({ linked: true, offeringId: 'off-9' });
    mock.enabled.mockReturnValue(false);
    expect(await linkOfferingToEngine(offering('SERVICE_APPOINTMENT_V1'))).toMatchObject({
      linked: false,
      reason: 'engine_off',
    });
    expect(mock.forward).not.toHaveBeenCalled();
  });

  it('never throws when the engine refuses', async () => {
    mock.forward.mockImplementation(async (_request: Request, parts: string[]) =>
      parts[0] === 'workspace'
        ? json({ resources: [{ id: 'staff-1', kind: 'staff' }] })
        : json({ title: 'Choose your business specialty first.' }, 422),
    );
    expect(await linkOfferingToEngine(offering('SERVICE_APPOINTMENT_V1'))).toEqual({
      linked: false,
      reason: 'failed',
      message: 'Choose your business specialty first.',
    });
  });
});
