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
 * Gap 13 (3 Dec 2026): a restaurant keeps its food on the cart and, once it lists a table, takes table bookings
 * (owner, 2 Dec 2026: "if the restaurant has an option for table reservation, use the option to book").
 */
test('a restaurant that lists a table takes table bookings', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'nexg-tables-'));
  const payload = await createPayload({
    sqliteUrl: 'file:' + path.join(dir, 'test.db').split(String.fromCharCode(92)).join('/'),
    cacheKey: randomUUID(),
    secret: 'tables-check-secret-is-long-and-not-production-12345678',
  });
  t.after(() => payload.destroy());
  const engine = new BookingEngine(payload, true, () => Date.parse('2030-01-02T06:00:00Z'));
  const owner = {
    businessId: 'resto',
    userId: 'owner',
    role: 'owner',
    expiresAt: Date.now() + 60_000_000,
  } as any;
  const customer = { ...owner, role: 'customer', userId: `account_${randomUUID()}` };
  const key = () => randomUUID();
  const configured = (await engine.configure(
    owner,
    { subcategoryId: 'fine_dining', published: true },
    key(),
  )) as any;

  const item = {
    name: 'Table for four',
    description: 'By the window.',
    priceMode: 'fixed',
    price: '0',
    fields: { duration_minutes: '120', party_max: '4' },
  } as any;
  const table = (await engine.addResource(
    owner,
    M.engineResourceInput(item, 'space'),
    key(),
  )) as any;
  const setup = M.tableReservationSetup(configured, owner.businessId, item, [table.id]);
  assert.ok(setup, 'tables are not on yet');
  const reconfigured = (await engine.configure(owner, setup as any, key())) as any;
  assert.equal(
    M.tableReservationSetup(reconfigured, owner.businessId, item, [table.id]),
    null,
    'nothing more to change',
  );
  const offering = (await engine.addOffering(
    owner,
    M.engineOfferingInput(item, 'SPACE_RESERVATION', [table.id]) as any,
    key(),
  )) as any;

  const made = (await engine.createBooking(
    customer,
    {
      offeringId: offering.id,
      customer: { name: 'Achieng' },
      startTime: '2030-01-03T19:00:00+03:00',
      quantity: 4,
    } as any,
    key(),
    true,
  )) as any;
  assert.equal(made.booking.status, 'confirmed', 'a free table is booked at once');
  await assert.rejects(
    () =>
      engine.createBooking(
        customer,
        {
          offeringId: offering.id,
          customer: { name: 'Big party' },
          startTime: '2030-01-04T19:00:00+03:00',
          quantity: 9,
        } as any,
        key(),
        true,
      ),
    'a party larger than the table is refused',
  );
});
