/*
 * Structural types only, with no app imports, so the booking engine's own
 * tests can load this file and check every mapping against the real engine
 * (apps/booking-engine/tests/editor-offerings.test.ts).
 */
type BookingModel = string;
/** The parts of an offerings-editor Offering (components/merchant/offerings/model.ts) used here. */
interface Offering {
  name: string;
  description: string;
  priceMode: 'fixed' | 'unit' | 'quote' | 'enquiry';
  price: string;
  fields: Record<string, string | number>;
}

/**
 * Turning a published offering from the offerings editor into its booking
 * engine offering (gap 7, 3 Dec 2026), so a business never has to link its
 * own offerings by hand. Pure: the server action in
 * app/merchant/offering-setup-actions.ts calls the engine with these inputs.
 *
 * The defaults are the Calendar form's own (components/merchant/booking/
 * workspace.tsx): no reservation fee, no prepayment policy of the merchant's
 * own (the engine takes public bookings in full through NexG), changes before
 * the start. A booked offering needs a real resource: the business's first
 * active one of the right kind, or a new one named after the offering.
 */

/** Models the engine keeps as requests: no resource is reserved for them. */
const REQUEST_MODELS = new Set<string>([
  'ORDER',
  'REQUEST_QUOTE',
  'LINKED_WINDOWS',
  'TOUR',
  'ENTITLEMENT',
  'PRODUCTION_DUE',
  'FREIGHT',
  'SERVICE_JOB',
]);

export type EngineResourceKind = 'staff' | 'space' | 'vehicle' | 'capacity_pool';

/** The kind of resource an offering reserves, or null for a request kept without one. */
export function resourceKindFor(model: BookingModel): EngineResourceKind | null {
  if (REQUEST_MODELS.has(model)) return null;
  switch (model) {
    case 'APPOINTMENT':
    case 'FIELD_VISIT':
      return 'staff';
    case 'SPACE_RESERVATION':
    case 'STORAGE':
      return 'space';
    case 'TRANSFER':
    case 'ASSET_INTERVAL':
      return 'vehicle';
    case 'SESSION_CAPACITY':
      return 'capacity_pool';
    default:
      return null;
  }
}

const num = (value: string | number | undefined, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : fallback;
};
const kesMinor = (value: string) => {
  const n = Number(String(value).replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
};

/** A new resource for an offering that has none of its kind yet: open every day, 08:00 to 20:00. */
export function engineResourceInput(item: Offering, kind: EngineResourceKind) {
  const places = num(
    item.fields.participant_limit ?? item.fields.group_size_max ?? item.fields.party_max,
    20,
  );
  const named: Record<EngineResourceKind, string> = {
    staff: 'Team',
    space: 'Space',
    vehicle: 'Vehicle',
    capacity_pool: `${item.name} places`.slice(0, 120),
  };
  return {
    name: named[kind],
    kind,
    quantity: kind === 'capacity_pool' ? places : 1,
    schedule: { days: [0, 1, 2, 3, 4, 5, 6], start: '08:00', end: '20:00' },
  };
}

/** The engine offering for an editor offering, given the resources it reserves. */
export function engineOfferingInput(
  item: Offering,
  model: BookingModel,
  resourceIds: string[],
): Record<string, unknown> {
  const request = REQUEST_MODELS.has(model);
  const quoting = item.priceMode === 'quote' || item.priceMode === 'enquiry';
  const priceMinor = kesMinor(item.price);
  const rental = model === 'ASSET_INTERVAL' || model === 'STORAGE';
  const pricingBasis = request
    ? 'indicative'
    : rental
      ? 'per_duration'
      : item.priceMode === 'unit'
        ? 'per_quantity'
        : 'per_booking';
  const duration = num(item.fields.duration_minutes, model === 'SPACE_RESERVATION' ? 120 : 60);
  return {
    name: item.name.slice(0, 160),
    description: item.description,
    model,
    ...(request ? {} : { durationMinutes: rental ? 60 * 24 : duration }),
    // Places in a session are counted in the pool's own unit (engine resources default to 'place').
    ...(model === 'SESSION_CAPACITY' ? { capacityUnit: 'place' } : {}),
    ...(rental ? { minDurationMinutes: 60 * 24, maxDurationMinutes: 60 * 24 * 30 } : {}),
    resourceIds,
    priceMinor: quoting ? 0 : priceMinor,
    currency: 'KES',
    intakeMode: request || quoting ? 'request_quote' : 'instant_after_requirements',
    bookingEnabled: true,
    pricingBasis,
    ...(rental ? { durationUnitMinutes: 60 * 24, minimumBillableUnits: 1 } : {}),
    ...(pricingBasis === 'per_quantity' ? { minimumBillableUnits: 1 } : {}),
    bufferBeforeMinutes: num(item.fields.buffer_before_minutes, 0) || 0,
    bufferAfterMinutes:
      num(item.fields.buffer_after_minutes ?? item.fields.turnover_minutes, 0) || 0,
    leadTimeMinutes: 60,
    horizonDays: 180,
    paymentPolicyId: 'NO_PREPAYMENT_V1',
    changePolicyId: 'CHANGE_BEFORE_START_V1',
    policyVersion: 1,
    active: true,
    // A quote's price range is a guide (owner, 2 Dec 2026); the listed price stands in for both ends.
    ...(model === 'REQUEST_QUOTE'
      ? {
          quoteRange: {
            minMinor: priceMinor || 100,
            maxMinor: Math.max(priceMinor, priceMinor || 100),
          },
        }
      : {}),
    ...(model === 'FIELD_VISIT' || model === 'TRANSFER'
      ? { serviceArea: { areas: ['Nairobi'] }, travelMinutes: num(item.fields.travel_minutes, 30) }
      : {}),
  };
}

/** A session's or departure's start from the editor ("YYYY-MM-DDTHH:mm", Nairobi time), as an engine time. */
export function sessionStart(item: Offering): string | null {
  const raw = String(item.fields.session_start ?? '');
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw)) return null;
  return `${raw}:00+03:00`;
}

/** The published dated session for a session offering, from the editor's start, length and places. */
export function sessionOccurrenceInput(item: Offering, offeringVersion: number) {
  const start = sessionStart(item);
  if (!start) return null;
  const minutes = num(item.fields.duration_minutes, 120);
  return {
    expectedVersion: offeringVersion,
    startTime: start,
    endTime: new Date(Date.parse(start) + minutes * 60_000).toISOString(),
    capacity: num(item.fields.participant_limit ?? item.fields.group_size_max, 20),
    published: true,
  };
}
