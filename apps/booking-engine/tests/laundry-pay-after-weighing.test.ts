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
 * Gap 9 (3 Dec 2026): laundry is paid after weighing (owner, 2 Dec 2026). A customer books a collection on NexG;
 * the laundry collects and weighs it, then prices it; the customer pays that price in full through NexG; only then
 * may the laundry approve processing. The offering is built the way the offerings editor publishes it.
 */
test('laundry: collect, weigh, price, pay in full, then process', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'nexg-laundry-'));
  const payload = await createPayload({
    sqliteUrl: 'file:' + path.join(dir, 'test.db').split(String.fromCharCode(92)).join('/'),
    cacheKey: randomUUID(),
    secret: 'laundry-check-secret-is-long-and-not-production-1234567',
  });
  t.after(() => payload.destroy());
  let now = Date.parse('2030-01-02T06:00:00Z');
  const engine = new BookingEngine(payload, true, () => now);
  const owner = {
    businessId: 'laundry-weighs',
    userId: 'owner',
    role: 'owner',
    expiresAt: Date.now() + 60_000_000,
  } as any;
  const customer = { ...owner, role: 'customer', userId: `account_${randomUUID()}` };
  const platform = { ...owner, role: 'platform', userId: 'nexg-payments' };
  const key = () => randomUUID();
  await engine.configure(owner, { subcategoryId: 'washing_dry_cleaning', published: true }, key());

  const item = {
    name: 'Wash and fold',
    description: 'Per kg, weighed on collection.',
    priceMode: 'unit',
    price: '200',
    fields: { processing_minutes: '240' },
  } as any;
  const plan = M.specialistPlan(item, 'LINKED_WINDOWS')!;
  const ids: Record<string, string> = {};
  for (const need of plan.needs)
    ids[need.role] = ((await engine.addResource(owner, need.input as any, key())) as any).id;
  const service = (await engine.addOffering(
    owner,
    M.engineOfferingInput(item, 'LINKED_WINDOWS', [], plan.setup(ids)) as any,
    key(),
  )) as any;

  const made = (await engine.createBooking(
    customer,
    {
      offeringId: service.id,
      customer: { name: 'Akinyi' },
      specialist: {
        model: 'LINKED_WINDOWS',
        incoming: { startTime: '2030-01-03T09:00:00+03:00', endTime: '2030-01-03T10:00:00+03:00' },
      },
    } as any,
    key(),
    true,
  )) as any;
  let booking = made.booking;
  assert.equal(booking.paymentState, 'not_required', 'nothing is paid to book a collection');

  const step = async (command: string, extra: any = {}) => {
    booking = (await engine.changeBooking(
      owner,
      booking.id,
      'workflow',
      { expectedVersion: booking.version, command, ...extra },
      key(),
    )) as any;
    return booking;
  };
  await step('ConfirmCollectionLeg');
  now = Date.parse('2030-01-03T06:00:00Z');
  await step('ConfirmGoodsCollected', { evidence: 'Collected two bags.' });
  now = Date.parse('2030-01-03T07:00:00Z');
  await step('ReceiveForProcessing', { evidence: 'Weighed 6 kg.' });

  // Weighed: the laundry prices it (6 kg at KES 200).
  await step('IssueSpecialistQuote', {
    scopeVersion: 1,
    serviceSubtotalMinor: 120000,
    evidence: 'Weighed 6 kg at KES 200 per kg.',
  });
  assert.equal(
    booking.paymentState,
    'awaiting_payment',
    'the weighed price waits for the customer',
  );
  assert.equal(booking.pricing.dueNowMinor, 120000, 'the whole price is due');

  const approve = () =>
    step('ApproveProcessingPrice', {
      approval: {
        version: 1,
        acceptedBy: 'Akinyi',
        acceptedAt: new Date(now).toISOString(),
        priceMinor: 120000,
      },
      processing: { startTime: '2030-01-03T10:00:00+03:00', endTime: '2030-01-03T14:00:00+03:00' },
      outgoing: { startTime: '2030-01-03T14:00:00+03:00', endTime: '2030-01-03T15:00:00+03:00' },
      workload: { quantityMinor: 6, unit: 'kg', scale: 0 },
    });
  await assert.rejects(approve, (e: any) => /payment/.test(e.message), 'no washing before payment');

  await assert.rejects(
    () =>
      engine.settlePayment(
        platform,
        booking.id,
        { provider: 'paystack', reference: 'L-1', amountMinor: 60000 },
        key(),
      ),
    (e: any) => e.code === 'payment_amount_mismatch',
    'only the full weighed price is taken',
  );
  booking = (await engine.settlePayment(
    platform,
    booking.id,
    { provider: 'paystack', reference: 'L-2', amountMinor: 120000 },
    key(),
  )) as any;
  assert.equal(booking.paymentState, 'provider_verified');
  assert.equal(booking.paidMinor, 120000);

  await approve();
  assert.equal(booking.specialist.state ?? booking.specialist.details?.state, 'PRICE_APPROVED');
});
