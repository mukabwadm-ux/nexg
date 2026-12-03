import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createPayload } from '../src/payload.js';
import { BookingEngine } from '../src/engine.js';
import { addOccurrence } from '../src/occurrences.js';
import * as offerings from '../../web/lib/booking/engine-offering.js';

// The web app is not an ES module package: its exports arrive on the default export here.
const M = ((offerings as any).default ?? offerings) as typeof offerings;

/*
 * Gap 7 (3 Dec 2026): publishing an offering in the merchant's offerings editor creates its booking engine
 * offering. Every booked editor type is mapped (apps/web/lib/booking/engine-offering.ts) and checked here against
 * the real engine: its resource, its offering and, for a dated session, its published occurrence.
 */

const cases: [string, string, string, Record<string, string>, string, string][] = [
  // schemaId, model, subcategory, fields, priceMode, price
  [
    'SERVICE_APPOINTMENT_V1',
    'APPOINTMENT',
    'swedish_massage',
    { duration_minutes: '60' },
    'fixed',
    '3000',
  ],
  [
    'FIELD_SERVICE_V1',
    'FIELD_VISIT',
    'swedish_massage',
    { duration_minutes: '90' },
    'fixed',
    '4000',
  ],
  ['RENTAL_ASSET_V1', 'ASSET_INTERVAL', 'car_rental', {}, 'fixed', '6500'],
  ['TRANSFER_ROUTE_V1', 'TRANSFER', 'airport_pickup', { duration_minutes: '60' }, 'fixed', '2500'],
  [
    'EVENT_TICKET_V1',
    'SESSION_CAPACITY',
    'concerts_festivals',
    { session_start: '2030-02-01T18:00', duration_minutes: '120', participant_limit: '40' },
    'fixed',
    '1500',
  ],
  [
    'SPACE_RESERVATION_V1',
    'SPACE_RESERVATION',
    'fine_dining',
    { duration_minutes: '120' },
    'fixed',
    '0',
  ],
  ['REQUEST_QUOTE_V1', 'REQUEST_QUOTE', 'personal_assistance', {}, 'quote', ''],
  ['TOUR_PACKAGE_V1', 'TOUR', 'city_cultural_tours', {}, 'fixed', '5000'],
];

test('every booked editor type, specialist workflows too, becomes an engine offering', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'nexg-map-'));
  const payload = await createPayload({
    sqliteUrl: 'file:' + path.join(dir, 'test.db').split(String.fromCharCode(92)).join('/'),
    cacheKey: randomUUID(),
    secret: 'mapping-check-secret-is-long-and-not-production-123456',
  });
  t.after(() => payload.destroy());
  const now = Date.parse('2030-01-01T00:00:00Z');
  const engine = new BookingEngine(payload, true, () => now);
  for (const [schemaId, model, sub, fields, priceMode, price] of cases) {
    await t.test(schemaId, async () => {
      const owner = {
        businessId: `map-${schemaId.toLowerCase()}`,
        userId: 'owner',
        role: 'owner',
        expiresAt: Date.now() + 60000,
      } as any;
      await engine.configure(owner, { subcategoryId: sub, published: true }, randomUUID());
      const item = {
        id: randomUUID(),
        name: `Test ${model}`,
        description: 'A test offering.',
        schemaId,
        priceMode,
        price,
        unit: '',
        fields,
        resources: [],
      } as any;
      const kind = M.resourceKindFor(model);
      const ids: string[] = [];
      if (kind) {
        const r = await engine.addResource(owner, M.engineResourceInput(item, kind), randomUUID());
        ids.push((r as any).id);
      }
      const made = (await engine.addOffering(
        owner,
        M.engineOfferingInput(item, model, ids) as any,
        randomUUID(),
      )) as any;
      assert.ok(made.id);
      if (model === 'SESSION_CAPACITY') {
        const occurrence = M.sessionOccurrenceInput(item, made.version);
        assert.ok(occurrence);
        await addOccurrence(engine, owner, made.id, occurrence, randomUUID());
      }
    });
  }
  for (const [model, sub, fields, price] of specialists) {
    await t.test(model, async () => {
      const owner = {
        businessId: `specialist-${model.toLowerCase()}`,
        userId: 'owner',
        role: 'owner',
        expiresAt: Date.now() + 60000,
      } as any;
      await engine.configure(owner, { subcategoryId: sub, published: true }, randomUUID());
      const item = {
        name: `Test ${model}`,
        description: 'A test offering.',
        priceMode: price ? 'fixed' : 'quote',
        price,
        fields,
      } as any;
      const plan = M.specialistPlan(item, model);
      assert.ok(plan, 'a specialist model has a plan');
      const ids: Record<string, string> = {};
      for (const need of plan!.needs) {
        const made = (await engine.addResource(owner, need.input as any, randomUUID())) as any;
        ids[need.role] = made.id;
      }
      const companion = plan!.companion
        ? ((await engine.addOffering(owner, plan!.companion(ids) as any, randomUUID())) as any)
        : undefined;
      const offering = (await engine.addOffering(
        owner,
        M.engineOfferingInput(item, model, [], plan!.setup(ids, companion?.id)) as any,
        randomUUID(),
      )) as any;
      assert.ok(offering.id);
      const workspace = (await engine.workspace(owner)) as any;
      const view = workspace.offerings.find((o: any) => o.id === offering.id);
      assert.equal(view.executionMode, 'native_workflow', `${model} runs as a native workflow`);
      if (model === 'TOUR') {
        const departure = M.sessionOccurrenceInput(item, offering.version);
        assert.ok(departure);
        await addOccurrence(engine, owner, offering.id, departure, randomUUID());
      }
    });
  }
});

/*
 * Gap 8 (3 Dec 2026): the six specialist workflows get a typed setup from the editor's own fields, so they are
 * native workflows the business can accept and run, not requests stuck at execution_adapter_required.
 */
const specialists: [string, string, Record<string, string>, string][] = [
  // model, subcategory, fields, price
  [
    'TOUR',
    'city_cultural_tours',
    {
      participant_limit: '12',
      group_size_min: '2',
      session_start: '2030-02-03T08:00',
      duration_minutes: '240',
    },
    '5000',
  ],
  ['LINKED_WINDOWS', 'washing_dry_cleaning', { processing_minutes: '1440' }, '200'],
  ['PRODUCTION_DUE', 'personalized_gifts', { preparation_minutes: '2880' }, '2500'],
  ['ENTITLEMENT', 'gym', {}, '4000'],
  ['SERVICE_JOB', 'electronics_repairs', { duration_minutes: '90' }, ''],
  ['FREIGHT', 'parcel_package_delivery', {}, ''],
];
