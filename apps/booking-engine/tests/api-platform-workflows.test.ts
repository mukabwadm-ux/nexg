import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createPayload } from '../src/payload.js';
import { BookingEngine } from '../src/engine.js';
import { platformAccept, platformStart, platformStep } from '../src/api-platform.js';
import { BookingError } from '../src/types.js';
import * as offerings from '../../web/lib/booking/engine-offering.js';

// The web app is not an ES module package: its exports arrive on the default export here.
const M = ((offerings as any).default ?? offerings) as typeof offerings;

// Each test opens its own SQLite database; see booking.integration.test.ts.
process.env.PAYLOAD_FORCE_DRIZZLE_PUSH = 'true';

function refused(status: number, code: string) {
  return (error: unknown) =>
    error instanceof BookingError && error.status === status && error.code === code;
}

async function engineFor(name: string, at: () => number) {
  const dir = await mkdtemp(path.join(tmpdir(), `nexg-api-${name}-`));
  const payload = await createPayload({
    sqliteUrl: 'file:' + path.join(dir, 'test.db').split(String.fromCharCode(92)).join('/'),
    cacheKey: randomUUID(),
    secret: `api-${name}-check-secret-is-long-and-not-production-1234567`,
  });
  return { payload, engine: new BookingEngine(payload, true, at) };
}

/*
 * NexG API, 7 Dec 2026: an outside system prices a quote (the owner's 2 Dec rule: price first, then the customer
 * pays in full) and runs a specialist workflow step by step, under the same rules as the merchant console.
 */
test('an outside system prices a trip request through the API', async (t) => {
  const now = Date.parse('2030-01-02T06:00:00Z');
  const { payload, engine } = await engineFor('transfer', () => now);
  t.after(() => payload.destroy());
  const owner = {
    businessId: 'airport-runs',
    userId: 'owner',
    role: 'owner',
    expiresAt: Date.now() + 60_000_000,
  } as any;
  const customer = { ...owner, role: 'customer', userId: `account_${randomUUID()}` };
  const api = { ...owner, role: 'platform', userId: 'api_key_k9' };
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
  for (const kind of M.resourceKindsFor('TRANSFER'))
    ids.push(
      ((await engine.addResource(owner, M.engineResourceInput(item, kind), key())) as any).id,
    );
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
      },
      startTime: '2030-01-03T10:00:00+03:00',
      quantity: 2,
    } as any,
    key(),
    true,
  )) as any;
  const id = asked.booking.id;

  let reservation = await engine.platformReservation(api, id);
  assert.equal(reservation.status, 'requested');
  assert.equal(reservation.price_required, true, 'a trip priced per request waits for its price');
  assert.equal(reservation.workflow, null, 'a transfer has no specialist steps');

  await assert.rejects(
    () => platformAccept(engine, api, id, { expected_version: reservation.version }, key()),
    refused(422, 'final_price_required'),
    'a quote is never accepted without its price',
  );
  reservation = await platformAccept(
    engine,
    api,
    id,
    { expected_version: reservation.version, final_price_cents: 420000 },
    key(),
  );
  assert.equal(reservation.price_required, false, 'priced now');
  assert.equal(reservation.total_cents, 420000, "at the business's price");
  assert.equal(reservation.payment_state, 'awaiting_payment', 'the customer pays it in full');

  await assert.rejects(
    () =>
      platformAccept(
        engine,
        api,
        id,
        { expected_version: reservation.version, final_price_cents: 1 },
        key(),
      ),
    refused(422, 'invalid_input'),
    'a price is only sent once, for a quote',
  );
});

test('an outside system runs a laundry pickup step by step through the API', async (t) => {
  let now = Date.parse('2030-01-02T06:00:00Z');
  const { payload, engine } = await engineFor('laundry', () => now);
  t.after(() => payload.destroy());
  const owner = {
    businessId: 'laundry-weighs',
    userId: 'owner',
    role: 'owner',
    expiresAt: Date.now() + 60_000_000,
  } as any;
  const customer = { ...owner, role: 'customer', userId: `account_${randomUUID()}` };
  const api = { ...owner, role: 'platform', userId: 'api_key_k9' };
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
  const id = made.booking.id;

  let reservation = await engine.platformReservation(api, id);
  assert.ok(reservation.workflow, 'laundry runs through its own steps');
  assert.ok(reservation.workflow.next_steps.includes('ConfirmCollectionLeg'));
  assert.ok(
    !reservation.workflow.next_steps.includes('ReceiveCustomerDropoff'),
    'a collected load is never received as a drop-off',
  );

  await assert.rejects(
    () => platformAccept(engine, api, id, { expected_version: reservation.version }, key()),
    refused(422, 'specialist_command_required'),
  );
  await assert.rejects(
    () => platformStart(engine, api, id, { expected_version: reservation.version }, key()),
    (e: unknown) => e instanceof BookingError && e.status === 422,
    'the plain steps never skip the workflow',
  );
  await assert.rejects(
    () =>
      platformStep(
        engine,
        api,
        id,
        { expected_version: reservation.version, step: 'ConfirmGoodsCollected', note: 'Early.' },
        key(),
      ),
    refused(409, 'invalid_transition'),
    'only a listed next step is taken',
  );
  await assert.rejects(
    () =>
      platformStep(
        engine,
        api,
        id,
        { expected_version: reservation.version, step: 'ConfirmCollectionLeg', colour: 'blue' },
        key(),
      ),
    refused(422, 'invalid_input'),
    'unknown fields are refused',
  );

  const step = async (body: Record<string, unknown>) => {
    reservation = await platformStep(
      engine,
      api,
      id,
      { expected_version: reservation.version, ...body },
      key(),
    );
    return reservation;
  };
  await step({ step: 'ConfirmCollectionLeg' });
  now = Date.parse('2030-01-03T06:00:00Z');
  await assert.rejects(
    () =>
      platformStep(
        engine,
        api,
        id,
        { expected_version: reservation.version, step: 'ConfirmGoodsCollected' },
        key(),
      ),
    refused(422, 'invalid_input'),
    'a step that records what happened needs its note',
  );
  await step({ step: 'ConfirmGoodsCollected', note: 'Collected two bags.' });
  now = Date.parse('2030-01-03T07:00:00Z');
  await step({ step: 'ReceiveForProcessing', note: 'Weighed 6 kg.' });
  await step({ step: 'IssueSpecialistQuote', price_cents: 120000, note: '6 kg at KES 200.' });
  assert.equal(
    reservation.payment_state,
    'awaiting_payment',
    'the weighed price waits for payment',
  );

  await engine.settlePayment(
    { ...owner, role: 'platform', userId: 'nexg-payments' },
    id,
    { provider: 'paystack', reference: 'L-API-1', amountMinor: 120000 },
    key(),
  );
  reservation = await engine.platformReservation(api, id);
  await assert.rejects(
    () =>
      platformStep(
        engine,
        api,
        id,
        { expected_version: reservation.version, step: 'ApproveProcessingPrice' },
        key(),
      ),
    refused(422, 'customer_agreement_required'),
  );
  await step({
    step: 'ApproveProcessingPrice',
    customer_agreed: true,
    workload: 6,
    processing: { starts_at: '2030-01-03T10:00:00+03:00', ends_at: '2030-01-03T14:00:00+03:00' },
    return_window: { starts_at: '2030-01-03T14:00:00+03:00', ends_at: '2030-01-03T15:00:00+03:00' },
  });
  assert.equal(reservation.workflow?.state, 'PRICE_APPROVED');
});

/*
 * 8 Dec 2026: a repair that starts with a diagnosis. The shared rules need the customer's agreement before the work
 * is opened up, so StartDiagnosis takes customer_agreed as the other acceptances do, and still records its note.
 */
test('an outside system starts a diagnosis once the customer agreed it', async (t) => {
  const now = Date.parse('2030-01-09T06:00:00Z');
  const { payload, engine } = await engineFor('repair', () => now);
  t.after(() => payload.destroy());
  const owner = {
    businessId: 'tyre-bay',
    userId: 'owner',
    role: 'owner',
    expiresAt: Date.now() + 60_000_000,
  } as any;
  const customer = { ...owner, role: 'customer', userId: `account_${randomUUID()}` };
  const api = { ...owner, role: 'platform', userId: 'api_key_k9' };
  const key = () => randomUUID();
  await engine.configure(owner, { subcategoryId: 'tire_service', published: true }, key());
  const resource = async (name: string, kind: string) =>
    (
      (await engine.addResource(
        owner,
        {
          name,
          kind,
          quantity: 1,
          capacityUnit: 'place',
          quantityScale: 0,
          schedule: { days: [0, 1, 2, 3, 4, 5, 6], start: '08:00', end: '20:00' },
        } as any,
        key(),
      )) as any
    ).id as string;
  const bay = await resource('Diagnostic bay', 'space');
  const tech = await resource('Tyre technician', 'staff');
  const holding = await resource('Vehicle holding space', 'space');
  const service = (await engine.addOffering(
    owner,
    {
      name: 'Slow leak check',
      model: 'SERVICE_JOB',
      resourceIds: [bay, tech, holding],
      durationMinutes: 60,
      priceMinor: 100000,
      currency: 'KES',
      intakeMode: 'merchant_approval',
      active: true,
      bookingEnabled: true,
      leadTimeMinutes: 0,
      horizonDays: 3650,
      paymentPolicyId: 'NO_PREPAYMENT_V1',
      changePolicyId: 'CHANGE_BEFORE_START_V1',
      policyVersion: 1,
      specialistSetup: {
        model: 'SERVICE_JOB',
        version: 1,
        supplierComponents: [],
        jobSchedulingMode: 'queue',
        assessmentMode: 'diagnosis_required',
        resourceIds: [bay, tech],
        durationMinutes: 30,
        partsRequired: false,
        partsEvidenceKind: 'authorized_manual_reference',
        custodyMode: 'merchant_holds',
        custodyResourceIds: [holding],
        custodyDurationMinutes: 120,
      },
    } as any,
    key(),
  )) as any;
  const made = (await engine.createBooking(
    customer,
    {
      offeringId: service.id,
      customer: { name: 'Otieno' },
      specialist: {
        model: 'SERVICE_JOB',
        jobDescription: 'A slow leak in the front left tyre.',
        completionPromise: '2030-01-09T18:00:00+03:00',
      },
    } as any,
    key(),
    true,
  )) as any;
  const id = made.booking.id;

  let reservation = await engine.platformReservation(api, id);
  reservation = await platformStep(
    engine,
    api,
    id,
    {
      expected_version: reservation.version,
      step: 'AcceptServiceIntake',
      note: 'The car is in the holding bay.',
    },
    key(),
  );
  assert.ok(reservation.workflow?.next_steps.includes('StartDiagnosis'));

  await assert.rejects(
    () =>
      platformStep(
        engine,
        api,
        id,
        { expected_version: reservation.version, step: 'StartDiagnosis', note: 'Checking.' },
        key(),
      ),
    refused(422, 'customer_agreement_required'),
    'a diagnosis waits for the customer to agree it',
  );
  await assert.rejects(
    () =>
      platformStep(
        engine,
        api,
        id,
        { expected_version: reservation.version, step: 'StartDiagnosis', customer_agreed: true },
        key(),
      ),
    refused(422, 'invalid_input'),
    'and records what was done',
  );
  reservation = await platformStep(
    engine,
    api,
    id,
    {
      expected_version: reservation.version,
      step: 'StartDiagnosis',
      customer_agreed: true,
      note: 'The customer agreed the check; the technician began.',
    },
    key(),
  );
  assert.ok(
    reservation.workflow?.next_steps.includes('IssueServiceQuote'),
    `the diagnosis is under way: ${reservation.workflow?.state}`,
  );
});
