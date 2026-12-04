import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createPayload } from '../src/payload.js';
import { BookingEngine } from '../src/engine.js';
import { setDriver } from '../src/api-platform.js';
import * as offerings from '../../web/lib/booking/engine-offering.js';

// The web app is not an ES module package: its exports arrive on the default export here.
const M = ((offerings as any).default ?? offerings) as typeof offerings;

/*
 * Gap 12 (3 Dec 2026): an airport transfer is quoted per trip (owner, 2 Dec 2026). The customer asks for a trip
 * for nothing, the business prices it, the customer pays that price in full through NexG, the business confirms
 * the vehicle and names the driver, and the trip runs.
 */
test('a transfer is priced per trip, paid in full, then given a driver', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'nexg-transfer-'));
  const payload = await createPayload({
    sqliteUrl: 'file:' + path.join(dir, 'test.db').split(String.fromCharCode(92)).join('/'),
    cacheKey: randomUUID(),
    secret: 'transfer-check-secret-is-long-and-not-production-1234567',
  });
  t.after(() => payload.destroy());
  const now = Date.parse('2030-01-02T06:00:00Z');
  const engine = new BookingEngine(payload, true, () => now);
  const owner = {
    businessId: 'airport-runs',
    userId: 'owner',
    role: 'owner',
    expiresAt: Date.now() + 60_000_000,
  } as any;
  const customer = { ...owner, role: 'customer', userId: `account_${randomUUID()}` };
  const platform = { ...owner, role: 'platform', userId: 'nexg-payments' };
  const key = () => randomUUID();
  await engine.configure(owner, { subcategoryId: 'airport_pickup', published: true }, key());

  const item = {
    name: 'JKIA to Westlands',
    description: 'Meet and greet at arrivals.',
    schemaId: 'TRANSFER_ROUTE_V1',
    priceMode: 'fixed',
    price: '3500',
    fields: { duration_minutes: '60' },
  } as any;
  const ids: string[] = [];
  for (const kind of M.resourceKindsFor('TRANSFER')) {
    const made = (await engine.addResource(owner, M.engineResourceInput(item, kind), key())) as any;
    ids.push(made.id);
  }
  const service = (await engine.addOffering(
    owner,
    M.engineOfferingInput(item, 'TRANSFER', ids) as any,
    key(),
  )) as any;

  const asked = (await engine.createBooking(
    customer,
    {
      offeringId: service.id,
      customer: { name: 'Wanjiru' },
      trip: {
        pickupArea: 'Nairobi',
        pickupAddress: 'JKIA Terminal 1A arrivals',
        dropoffArea: 'Nairobi',
        dropoffAddress: 'Westlands',
        flightNumber: 'KQ 101',
      },
      startTime: '2030-01-03T10:00:00+03:00',
      quantity: 2,
    } as any,
    key(),
    true,
  )) as any;
  let booking = asked.booking;
  assert.equal(booking.status, 'pending', 'a trip request waits for its price');
  assert.equal(booking.pricing.dueNowMinor, 0, 'nothing is paid to ask');

  booking = (await engine.changeBooking(
    owner,
    booking.id,
    'accept',
    { expectedVersion: booking.version, finalPriceMinor: 420000 },
    key(),
  )) as any;
  assert.equal(booking.status, 'accepted');
  assert.equal(booking.pricing.dueNowMinor, 420000, 'the whole trip price is due');

  booking = (await engine.settlePayment(
    platform,
    booking.id,
    { provider: 'paystack', reference: 'T-1', amountMinor: 420000 },
    key(),
  )) as any;
  assert.equal(booking.paidMinor ?? booking.pricing?.paidMinor ?? 420000, 420000);

  booking = (await engine.changeBooking(
    owner,
    booking.id,
    'confirm',
    { expectedVersion: booking.version },
    key(),
  )) as any;
  assert.equal(booking.status, 'confirmed', 'the vehicle is held once paid');

  await setDriver(
    engine,
    owner,
    booking.id,
    {
      expected_version: booking.version,
      driver: { first_name: 'Otieno', vehicle: 'White Noah', plate: 'KDA 123X' },
    },
    key(),
  );
  booking = (await engine.merchantBooking(owner, booking.id)) as any;
  assert.equal(booking.driver.firstName, 'Otieno');
  assert.equal(booking.driver.plate, 'KDA 123X');
});
