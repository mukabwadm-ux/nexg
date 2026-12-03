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
  schemaId?: string;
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

/** Every resource kind an offering reserves together: a transfer needs a vehicle and a driver (gap 12). */
export function resourceKindsFor(model: BookingModel): EngineResourceKind[] {
  if (model === 'TRANSFER') return ['vehicle', 'staff'];
  const kind = resourceKindFor(model);
  return kind ? [kind] : [];
}

const num = (value: string | number | undefined, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : fallback;
};
const kesMinor = (value: string) => {
  const n = Number(String(value).replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
};

/** A new resource for an offering that has none of its kind yet: open every day, 08:00 to 20:00 (tables to 23:00). */
export function engineResourceInput(item: Offering, kind: EngineResourceKind) {
  const places = num(
    item.fields.participant_limit ?? item.fields.group_size_max ?? item.fields.party_max,
    20,
  );
  const named: Record<EngineResourceKind, string> = {
    staff: item.schemaId === 'TRANSFER_ROUTE_V1' ? 'Drivers' : 'Team',
    space: 'Space',
    vehicle: 'Vehicle',
    capacity_pool: `${item.name} places`.slice(0, 120),
  };
  // A table seats its largest party; a vehicle carries its passenger limit (gaps 12 and 13).
  const seats =
    kind === 'space'
      ? num(item.fields.party_max, 6)
      : kind === 'vehicle'
        ? num(item.fields.passenger_limit, 4)
        : null;
  return {
    name: named[kind],
    kind,
    quantity: kind === 'capacity_pool' ? places : kind === 'space' ? seats! : 1,
    ...(seats ? { partyCapacity: seats } : {}),
    // Tables stay open for dinner.
    schedule: {
      days: [0, 1, 2, 3, 4, 5, 6],
      start: '08:00',
      end: kind === 'space' ? '23:00' : '20:00',
    },
  };
}

/** The engine offering for an editor offering, given the resources it reserves. */
export function engineOfferingInput(
  item: Offering,
  model: BookingModel,
  resourceIds: string[],
  /** A specialist workflow's typed setup (specialistPlan), which makes it a native workflow. */
  specialistSetup?: Record<string, unknown>,
): Record<string, unknown> {
  const request = REQUEST_MODELS.has(model);
  // An airport transfer is quoted per trip (owner, 2 Dec 2026; gap 12): the listed price is only a guide.
  const quoting =
    item.priceMode === 'quote' || item.priceMode === 'enquiry' || model === 'TRANSFER';
  const priceMinor = kesMinor(item.price);
  const rental = model === 'ASSET_INTERVAL' || model === 'STORAGE';
  // A specialist workflow with a set price: a tour is priced per person, the rest per job.
  const specialistPrice = Boolean(specialistSetup) && !quoting && priceMinor > 0;
  const pricingBasis = specialistPrice
    ? model === 'TOUR'
      ? 'per_quantity'
      : 'per_booking'
    : request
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
    intakeMode: specialistSetup
      ? model === 'TOUR' && specialistPrice
        ? 'instant_after_requirements'
        : 'merchant_approval'
      : request || quoting
        ? 'request_quote'
        : 'instant_after_requirements',
    ...(specialistSetup ? { specialistSetup } : {}),
    ...(specialistPrice && model === 'TOUR'
      ? { capacityUnit: 'place', minimumBillableUnits: 1 }
      : {}),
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
    // A rental's deposit from the editor (deposit_kes): paid with the rental, owed back on return (gap 11).
    ...(rental && kesMinor(String(item.fields.deposit_kes ?? '')) > 0
      ? {
          rentalTerms: {
            depositMinor: kesMinor(String(item.fields.deposit_kes)),
            terms:
              'The deposit is paid with the rental and refunded on return, less any agreed deductions.',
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

/** A resource a specialist setup needs, by its role in the setup. */
export interface SpecialistResourceNeed {
  role: 'staff' | 'vehicle' | 'pool' | 'guide';
  input: Record<string, unknown>;
}

const allDays = [0, 1, 2, 3, 4, 5, 6];
const workDays = [1, 2, 3, 4, 5, 6];
const schedule = (days = allDays) => ({ days, start: '08:00', end: '18:00' });
const poolInput = (name: string, unit: string, scale: number, quantity: number) => ({
  name: name.slice(0, 120),
  kind: 'capacity_pool',
  quantity,
  capacityUnit: unit,
  quantityScale: scale,
  schedule: schedule(),
});

/**
 * The typed setup for the six specialist workflows (gap 8, 3 Dec 2026), so an
 * offering published from the editor is a native workflow, not a request the
 * business cannot accept. Defaults follow the owner's decisions: laundry is
 * collected, weighed and priced before work (assessment), service jobs start
 * with a diagnosis, quotes are priced first. Returns the resources it needs by
 * role, and the setup to send once their ids are known; null for other models.
 */
export function specialistPlan(
  item: Offering,
  model: BookingModel,
): {
  needs: SpecialistResourceNeed[];
  /**
   * An offering to create first, which the setup then covers: a membership's visit (its scope).
   * Given the resource ids, it returns that offering's engine input.
   */
  companion?: (
    ids: Partial<Record<SpecialistResourceNeed['role'], string>>,
  ) => Record<string, unknown>;
  setup: (
    ids: Partial<Record<SpecialistResourceNeed['role'], string>>,
    companionId?: string,
  ) => Record<string, unknown>;
} | null {
  const base = { model, version: 1, supplierComponents: [] };
  const places = num(item.fields.participant_limit ?? item.fields.group_size_max, 20);
  switch (model) {
    case 'TOUR':
      return {
        needs: [
          {
            role: 'guide',
            input: { name: 'Guide', kind: 'staff', quantity: 1, schedule: schedule() },
          },
          { role: 'pool', input: poolInput(`${item.name} places`, 'place', 0, places) },
        ],
        setup: (ids) => ({
          ...base,
          mode: 'shared',
          itinerary: (item.description || item.name).slice(0, 2000),
          itineraryVersion: 1,
          resourceIds: [ids.guide],
          poolResourceId: ids.pool,
          minimumParticipants: num(item.fields.group_size_min, 1),
          maximumParticipants: places,
        }),
      };
    case 'LINKED_WINDOWS': {
      const minutes = num(item.fields.processing_minutes, 24 * 60);
      return {
        needs: [
          {
            role: 'staff',
            input: {
              name: 'Collection and return',
              kind: 'staff',
              quantity: 1,
              schedule: schedule(workDays),
            },
          },
          { role: 'pool', input: poolInput('Processing (kg)', 'kg', 0, 100) },
        ],
        setup: (ids) => ({
          ...base,
          promiseMode: 'ASSESSMENT_REQUIRED',
          incomingMethod: 'MERCHANT_COLLECTION',
          outgoingMethod: 'MERCHANT_RETURN',
          incomingResourceIds: [ids.staff],
          outgoingResourceIds: [ids.staff],
          processingResourceId: ids.pool,
          processingUnit: 'kg',
          quantityScale: 0,
          minimumProcessingMinutes: minutes,
          maximumProcessingMinutes: minutes * 2,
          calendarBasis: 'business_calendar',
          workingDays: workDays,
          opens: '08:00',
          closes: '18:00',
        }),
      };
    }
    case 'PRODUCTION_DUE':
      return {
        needs: [{ role: 'pool', input: poolInput('Production (items)', 'item', 0, 20) }],
        setup: (ids) => ({
          ...base,
          capacityPoolId: ids.pool,
          capacityUnit: 'item',
          quantityScale: 0,
          preparationLeadMinutes: num(item.fields.preparation_minutes, 24 * 60),
          cutoffLocalTime: '16:00',
          workingDays: workDays,
          approvalMode: 'not_required_for_fixed_specification',
          handoffResourceIds: [],
        }),
      };
    case 'ENTITLEMENT':
      return {
        needs: [
          {
            role: 'staff',
            input: { name: 'Front desk', kind: 'staff', quantity: 1, schedule: schedule() },
          },
        ],
        // A membership covers visits: members book a visit with no extra charge.
        companion: (ids) =>
          engineOfferingInput(
            {
              name: `${item.name} visit`.slice(0, 160),
              description: `A visit included in ${item.name}.`,
              priceMode: 'fixed',
              price: '0',
              fields: { duration_minutes: 60 },
            },
            'APPOINTMENT',
            ids.staff ? [ids.staff] : [],
          ),
        setup: (_ids, companionId) => ({
          ...base,
          planId: 'plan-1',
          planVersion: 1,
          scopeOfferingIds: companionId ? [companionId] : [],
          validity: { mode: 'relative_to_activation', duration: { value: 1, unit: 'month' } },
          credits: [],
          renewal: 'manual',
          creditCancellation: 'restore_before_start',
        }),
      };
    case 'FREIGHT':
      return {
        needs: [
          {
            role: 'vehicle',
            input: { name: 'Vehicle', kind: 'vehicle', quantity: 1, schedule: schedule() },
          },
          { role: 'pool', input: poolInput('Cargo (kg)', 'kg', 0, 1000) },
        ],
        setup: (ids) => ({
          ...base,
          legs: [
            {
              id: 'leg-1',
              origin: 'Nairobi',
              destination: 'Destination',
              resourceIds: [ids.vehicle],
              dimensions: [{ resourceId: ids.pool, unit: 'kg', scale: 0 }],
            },
          ],
          requiresDocuments: false,
          requiresClearance: false,
          finalMode: 'delivery',
        }),
      };
    case 'SERVICE_JOB':
      return {
        needs: [
          {
            role: 'staff',
            input: { name: 'Team', kind: 'staff', quantity: 1, schedule: schedule(workDays) },
          },
        ],
        setup: (ids) => ({
          ...base,
          jobSchedulingMode: 'scheduled_intake',
          assessmentMode: 'diagnosis_required',
          resourceIds: [ids.staff],
          durationMinutes: num(item.fields.duration_minutes, 60),
          partsRequired: false,
          partsEvidenceKind: 'authorized_manual_reference',
          custodyMode: 'customer_retains',
          custodyResourceIds: [],
          // The customer keeps the goods; the engine still asks for a holding time, which is then unused.
          custodyDurationMinutes: 60,
        }),
      };
    default:
      return null;
  }
}

/** A business's booking setup as the engine's workspace returns it (the parts used here). */
export interface EngineConfiguration {
  subcategoryId: string;
  answers?: Record<string, unknown>;
  operationalAnswers?: Record<string, unknown>;
  bookingSetup?: Record<string, unknown>;
  canonicalAnswers?: Record<string, unknown>;
  published?: boolean;
  revision?: number;
}

interface SpacePolicy {
  spaces: {
    resource_id: string;
    minimum_party_size: number;
    maximum_party_size: number;
    active: boolean;
  }[];
  combinations: unknown[];
  turnover_minutes?: number;
}

/**
 * The setup that also opens table bookings for a business whose main work is
 * something else, a restaurant's food cart (owner, 2 Dec 2026: "if the
 * restaurant has an option for table reservation, use the option to book";
 * gap 13). It keeps every answer already given and adds the tables to the
 * space policy. Null when the setup already takes these tables.
 */
export function tableReservationSetup(
  configuration: EngineConfiguration,
  businessId: string,
  item: Offering,
  tableIds: string[],
): Record<string, unknown> | null {
  const canonical = { ...(configuration.canonicalAnswers ?? {}) };
  const policy = (canonical.BQ_SPACE_POLICY as SpacePolicy | undefined) ?? {
    spaces: [],
    combinations: [],
  };
  const authority = Array.isArray(canonical.Q_DATA_AUTHORITY)
    ? (canonical.Q_DATA_AUTHORITY as { data_class?: string }[])
    : [];
  const missing = tableIds.filter((id) => !policy.spaces.some((s) => s.resource_id === id));
  const hasAuthority = authority.some((a) => a.data_class === 'reservations');
  if (canonical.BQ_OFFERS_TABLE_RESERVATIONS === true && !missing.length && hasAuthority)
    return null;
  const partyMax = num(item.fields.party_max ?? item.fields.participant_limit, 6);
  return {
    subcategoryId: configuration.subcategoryId,
    answers: configuration.answers ?? {},
    operationalAnswers: configuration.operationalAnswers ?? {},
    bookingSetup: configuration.bookingSetup ?? {},
    published: configuration.published === true,
    ...(configuration.revision ? { expectedVersion: configuration.revision } : {}),
    canonicalAnswers: {
      ...canonical,
      BQ_OFFERS_TABLE_RESERVATIONS: true,
      Q_DATA_AUTHORITY: hasAuthority
        ? authority
        : [
            ...authority,
            {
              data_class: 'reservations',
              authority: 'NEXG_AUTHORITATIVE',
              owner_reference: 'nexg-booking-engine',
              scope: { business_id: businessId },
            },
          ],
      BQ_SPACE_POLICY: {
        ...policy,
        spaces: [
          ...policy.spaces,
          ...missing.map((id) => ({
            resource_id: id,
            minimum_party_size: num(item.fields.party_min, 1),
            maximum_party_size: partyMax,
            active: true,
          })),
        ],
        combinations: policy.combinations ?? [],
        turnover_minutes: policy.turnover_minutes ?? (num(item.fields.turnover_minutes, 15) || 15),
      },
    },
  };
}
