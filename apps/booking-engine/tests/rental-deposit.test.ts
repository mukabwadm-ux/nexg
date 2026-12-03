import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createPayload } from '../src/payload.js';
import { BookingEngine } from '../src/engine.js';
import * as offerings from '../../web/lib/booking/engine-offering.js';

// The web app is not an ES module package: its exports arrive on the default export here.
const M = ((offerings as any).default ?? offerings) as typeof offerings;

/*
 * Gap 11 (3 Dec 2026): a rental's deposit is paid with the rental through NexG and owed back once the vehicle is
 * returned (owner, 11 Nov 2026: "per day + deposit, at booking, deposit back on return").
 */
test('a rental is paid with its deposit, and the deposit is owed back on return', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'nexg-rental-'));
  const payload = await createPayload({
    sqliteUrl: 'file:' + path.join(dir, 'test.db').split(String.fromCharCode(92)).join('/'),
    cacheKey: randomUUID(),
    secret: 'rental-check-secret-is-long-and-not-production-12345678',
  });
  t.after(() => payload.destroy());
  let now = Date.parse('2030-01-02T06:00:00Z');
  const engine = new BookingEngine(payload, true, () => now);
  const owner = {
    businessId: 'car-hire',
    userId: 'owner',
    role: 'owner',
    expiresAt: Date.now() + 60_000_000,
  } as any;
  const customer = { ...owner, role: 'customer', userId: `account_${randomUUID()}` };
  const platform = { ...owner, role: 'platform', userId: 'nexg-payments' };
  const key = () => randomUUID();
  await engine.configure(owner, { subcategoryId: 'car_rental', published: true }, key());

  const item = {
    name: 'Toyota Prado',
    description: 'Self drive.',
    priceMode: 'fixed',
    price: '6500',
    fields: {},
  } as any;
  const van = (await engine.addResource(
    owner,
    M.engineResourceInput(item, 'vehicle') as any,
    key(),
  )) as any;
  const service = (await engine.addOffering(
    owner,
    {
      ...(M.engineOfferingInput(item, 'ASSET_INTERVAL', [van.id]) as any),
      rentalTerms: { depositMinor: 2000000, terms: 'Deposit back on return, less any damage.' },
    },
    key(),
  )) as any;

  const made = (await engine.createBooking(
    customer,
    {
      offeringId: service.id,
      customer: { name: 'Akinyi' },
      startTime: '2030-01-03T09:00:00+03:00',
      endTime: '2030-01-05T09:00:00+03:00',
    } as any,
    key(),
    true,
  )) as any;
  let booking = made.booking;
  assert.equal(booking.status, 'held');
  assert.equal(booking.pricing.securityDepositMinor, 2000000);
  assert.equal(booking.pricing.dueNowMinor, 2 * 650000 + 2000000, 'two days plus the deposit');

  booking = (await engine.settlePayment(
    platform,
    booking.id,
    { provider: 'paystack', reference: 'R-1', amountMinor: 3300000 },
    key(),
  )) as any;
  assert.equal(booking.status, 'confirmed');

  now = Date.parse('2030-01-03T06:00:00Z');
  booking = (await engine.changeBooking(
    owner,
    booking.id,
    'check_out',
    { expectedVersion: booking.version },
    key(),
  )) as any;
  now = Date.parse('2030-01-05T06:00:00Z');
  booking = (await engine.changeBooking(
    owner,
    booking.id,
    'return',
    { expectedVersion: booking.version, completionEvidence: 'Returned with a full tank.' },
    key(),
  )) as any;
  assert.equal(booking.status, 'completed');
  assert.equal(booking.pricing.refundDueMinor, 2000000, 'the deposit is owed back');
});
