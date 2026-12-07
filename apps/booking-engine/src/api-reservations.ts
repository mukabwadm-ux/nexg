/**
 * Reservations as NexG's public API shows them to the business that owns them
 * (GET /v1/reservations on api.nexgapp.com), and the summary its webhook
 * events carry.
 *
 * Built from the merchant view (BookingEngine.bookingView), so nothing that
 * view hides (the customer's token, booking code and reference, the accepted
 * configuration) can reach the API. On top of that only named fields are
 * copied: a new field on a booking stays inside the engine until it is added
 * here on purpose.
 *
 * - No contact details. A customer booking keeps none (owner, 19 Nov 2026),
 *   and a booking the business entered itself already has them there.
 * - The status is one of the API's five words (requested, confirmed,
 *   in_progress, completed, cancelled); `stage` keeps the engine's own word.
 * - The event summary leaves out the guest's name, the trip's addresses and
 *   the notes: events are stored by NexG for 30 days, so a system reads those
 *   with GET /v1/reservations/{id} instead.
 */
import { BookingError } from './types.js';

type Doc = Record<string, any>;

export type ApiStatus = 'requested' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled';

export interface ApiReservationSummary {
  id: string;
  /** A reservation holds time or capacity; a request waits for the business to accept it. */
  kind: 'reservation' | 'request';
  status: ApiStatus;
  stage: string;
  offering: { id: string | null; name: string | null; model: string | null };
  starts_at: string | null;
  ends_at: string | null;
  quantity: number | null;
  payment_state: string | null;
  version: number;
  updated_at: string | null;
}

export interface ApiReservation extends ApiReservationSummary {
  occurrence_id: string | null;
  resource_ids: string[];
  ticket_type: { id: string; name: string | null } | null;
  capacity_unit: string | null;
  guest_name: string | null;
  trip: {
    pickup_area: string | null;
    pickup_address: string | null;
    dropoff_area: string | null;
    dropoff_address: string | null;
    /** The customer's flight, for a pickup at the airport. */
    flight_number: string | null;
  } | null;
  /** review_required: paid, then cancelled, and NexG Finance owes the customer a refund. */
  refund_state: string | null;
  service_location: { area: string | null; address: string | null } | null;
  notes: string | null;
  currency: 'KES';
  total_cents: number | null;
  paid_cents: number;
  checked_in_at: string | null;
  /** nexg: the customer booked on NexG. merchant: the business entered it. */
  booked_on: 'nexg' | 'merchant';
  created_at: string | null;
  /** Who is coming, as the business set it: shown to the customer too. Never a phone number. */
  driver: ApiDriver | null;
  /** A price-first quote (or a trip priced per request) still waiting for the business's price. */
  price_required: boolean;
  /** The range a quote's business gave as a guide. */
  price_guide: { min_cents: number; max_cents: number } | null;
  /** A rental's deposit, and whether it is owed back now that the rental was returned. */
  deposit: { amount_cents: number; return_due: boolean } | null;
  /** A specialist booking's own workflow, and the steps the business can take next. */
  workflow: ApiWorkflow | null;
}

export interface ApiWorkflow {
  state: string;
  summary: string | null;
  next_steps: string[];
  scope_version: number | null;
}

export interface ApiDriver {
  first_name: string;
  vehicle: string;
  plate: string | null;
  assigned_at: string | null;
  /** The last position the business's system sent, while the trip is on. */
  location: { latitude: number; longitude: number; at: string } | null;
}

const CANCELLED = new Set([
  'cancelled',
  'expired',
  'no-show',
  'no_show',
  'declined',
  'rejected',
  'withdrawn',
]);

/** The API's word for a booking, from the merchant view's status and work state. */
export function apiStatus(view: Doc): ApiStatus {
  const stage = String(view.status ?? '');
  if (CANCELLED.has(stage)) return 'cancelled';
  if (stage === 'completed' || view.workState === 'completed' || view.custodyState === 'released')
    return 'completed';
  if (stage === 'in_progress' || view.workState === 'in_progress' || view.custodyState === 'in_use')
    return 'in_progress';
  if (['confirmed', 'accepted', 'active'].includes(stage) || view.workState === 'accepted')
    return view.arrivedAt ? 'in_progress' : 'confirmed';
  return 'requested';
}

function text(value: unknown, max = 500): string | null {
  return typeof value === 'string' && value.trim() ? value.slice(0, max) : null;
}

function instant(value: unknown): string | null {
  if (typeof value !== 'string' && !(value instanceof Date)) return null;
  const at = Date.parse(String(value instanceof Date ? value.toISOString() : value));
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
}

function whole(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) ? value : null;
}

/** One reservation for the API, from the merchant view and its stored record. */
export function apiReservation(
  view: Doc,
  doc: Doc,
  collection: 'reservations' | 'booking-requests',
): ApiReservation {
  const trip = view.trip && typeof view.trip === 'object' ? view.trip : null;
  const place =
    view.customerLocation && typeof view.customerLocation === 'object'
      ? view.customerLocation
      : null;
  const ticket = view.ticketType && typeof view.ticketType === 'object' ? view.ticketType : null;
  return {
    id: String(view.id),
    kind: collection === 'booking-requests' ? 'request' : 'reservation',
    status: apiStatus(view),
    stage: text(view.status, 40) ?? 'unknown',
    offering: {
      id: text(view.offeringId, 128),
      name: text(view.offeringName, 200),
      model: text(view.model, 40),
    },
    starts_at: instant(view.startTime),
    ends_at: instant(view.endTime),
    quantity: whole(view.quantity),
    payment_state: text(view.paymentState, 40),
    version: whole(view.version) ?? 1,
    updated_at: instant(doc.updatedAt),
    occurrence_id: text(view.occurrenceId, 128),
    resource_ids: Array.isArray(view.resourceIds)
      ? view.resourceIds.filter((id: unknown) => typeof id === 'string').slice(0, 50)
      : [],
    ticket_type:
      ticket && typeof ticket.id === 'string'
        ? { id: ticket.id.slice(0, 128), name: text(ticket.name, 200) }
        : null,
    capacity_unit: text(view.capacityUnit, 40),
    guest_name: text(view.customer?.name, 120),
    trip: trip
      ? {
          pickup_area: text(trip.pickupArea, 200),
          pickup_address: text(trip.pickupAddress, 500),
          dropoff_area: text(trip.dropoffArea, 200),
          dropoff_address: text(trip.dropoffAddress, 500),
          flight_number: text(trip.flightNumber, 10),
        }
      : null,
    refund_state: text(view.refundState, 40),
    service_location: place
      ? { area: text(place.area, 200), address: text(place.address, 500) }
      : null,
    notes: text(view.notes, 2000),
    currency: 'KES',
    total_cents: whole(view.priceMinor),
    paid_cents: whole(view.paidMinor) ?? 0,
    checked_in_at: instant(view.arrivedAt),
    booked_on: doc.nexg?.bookingCode ? 'nexg' : 'merchant',
    created_at: instant(doc.createdAt),
    driver: driverOf(view.driver),
    price_required: priceRequired(view),
    price_guide: priceGuide(view.quoteRange),
    deposit: depositOf(view),
    workflow: workflowOf(view.specialist),
  };
}

/** Steps that take a booking off the merchant's hands: a member books on NexG. */
const CUSTOMER_ONLY_STEPS = new Set(['RedeemEntitlement', 'BookEntitledOffering']);

/**
 * A quote asked under the price-first rule (owner, 2 Dec 2026), or a trip the
 * business prices per request, while it waits for the business's price.
 */
function priceRequired(view: Doc): boolean {
  const quote =
    view.priceFirstQuote === true || (view.model === 'REQUEST_QUOTE' && !!view.quoteRange);
  return quote && view.pricing?.finalMinor === undefined && apiStatus(view) === 'requested';
}

function priceGuide(range: unknown): ApiReservation['price_guide'] {
  const r = range && typeof range === 'object' ? (range as Doc) : null;
  const min = whole(r?.minMinor);
  const max = whole(r?.maxMinor);
  return min !== null && max !== null ? { min_cents: min, max_cents: max } : null;
}

function depositOf(view: Doc): ApiReservation['deposit'] {
  const amount = whole(view.pricing?.securityDepositMinor);
  return amount !== null && amount > 0
    ? { amount_cents: amount, return_due: view.depositReturnDue === true }
    : null;
}

function workflowOf(value: unknown): ApiWorkflow | null {
  const work = value && typeof value === 'object' ? (value as Doc) : null;
  const state = text(work?.state, 60);
  if (!work || !state) return null;
  const steps = Array.isArray(work.availableCommands) ? work.availableCommands : [];
  return {
    state,
    summary: text(work.summary, 300),
    next_steps: [
      ...new Set(
        steps.filter(
          (step: unknown): step is string =>
            typeof step === 'string' &&
            /^[A-Z][A-Za-z]{2,60}$/.test(step) &&
            !CUSTOMER_ONLY_STEPS.has(step),
        ),
      ),
    ],
    scope_version: whole(work.scopeVersion),
  };
}

function driverOf(value: unknown): ApiDriver | null {
  const driver = value && typeof value === 'object' ? (value as Doc) : null;
  const firstName = text(driver?.firstName, 60);
  const vehicle = text(driver?.vehicle, 80);
  if (!firstName || !vehicle) return null;
  const spot = driver?.location && typeof driver.location === 'object' ? driver.location : null;
  const at = instant(spot?.at);
  return {
    first_name: firstName,
    vehicle,
    plate: text(driver?.plate, 20),
    assigned_at: instant(driver?.assignedAt),
    location:
      spot && typeof spot.latitude === 'number' && typeof spot.longitude === 'number' && at
        ? { latitude: spot.latitude, longitude: spot.longitude, at }
        : null,
  };
}

/** A flight number as airlines print it: KQ 101, KQ101, EK 719. */
export function normalizeFlightNumber(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  const raw = typeof value === 'string' ? value.trim().toUpperCase().replace(/\s+/g, '') : '';
  if (!/^[A-Z0-9]{2}[A-Z]?\d{1,4}[A-Z]?$/.test(raw))
    throw new BookingError(
      422,
      'A flight number is the airline code and the number, for example KQ 101.',
      'invalid_flight_number',
    );
  const match = /^([A-Z0-9]{2}[A-Z]?)(\d{1,4}[A-Z]?)$/.exec(raw)!;
  return `${match[1]} ${match[2]}`;
}

/**
 * The driver a business sets on a reservation through the API: a first name,
 * the vehicle and its plate. Anything else, a phone number above all, is
 * refused, because the customer sees what is stored here.
 */
export function normalizeDriver(value: unknown): {
  firstName: string;
  vehicle: string;
  plate: string | null;
} {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new BookingError(
      422,
      'Send the driver as first_name, vehicle and plate, or null to remove the driver.',
      'invalid_driver',
    );
  const input = value as Doc;
  if (Object.keys(input).some((key) => !['first_name', 'vehicle', 'plate'].includes(key)))
    throw new BookingError(
      422,
      'A driver has only first_name, vehicle and plate. Never send a phone number: the customer sees these.',
      'invalid_driver',
    );
  const firstName = typeof input.first_name === 'string' ? input.first_name.trim() : '';
  if (!firstName || firstName.length > 60 || /\d/.test(firstName))
    throw new BookingError(
      422,
      'The driver’s first name is required: at most 60 characters, no digits.',
      'invalid_driver',
    );
  const vehicle = typeof input.vehicle === 'string' ? input.vehicle.trim() : '';
  if (!vehicle || vehicle.length > 80)
    throw new BookingError(
      422,
      'Describe the vehicle in at most 80 characters, for example White Toyota Noah.',
      'invalid_driver',
    );
  let plate: string | null = null;
  if (input.plate !== undefined && input.plate !== null) {
    const raw = typeof input.plate === 'string' ? input.plate.trim() : '';
    if (!/^[A-Za-z0-9][A-Za-z0-9 -]{0,18}[A-Za-z0-9]$/.test(raw))
      throw new BookingError(
        422,
        'A plate is 2 to 20 letters, digits, spaces or dashes, for example KDA 123A.',
        'invalid_driver',
      );
    plate = raw.toUpperCase().replace(/\s+/g, ' ');
  }
  return { firstName, vehicle, plate };
}

/* ═══════════════════════════════════════════════════════ offerings and resources */

export interface ApiDeparture {
  id: string;
  starts_at: string;
  ends_at: string;
  capacity: number;
  published: boolean;
  resource_ids: string[];
  version: number;
}

export interface ApiOffering {
  id: string;
  name: string | null;
  model: string | null;
  active: boolean;
  booking_enabled: boolean;
  currency: 'KES';
  price_cents: number | null;
  pricing_basis: string;
  duration_minutes: number | null;
  capacity: number | null;
  capacity_unit: string | null;
  resource_ids: string[];
  version: number;
  /** Dated departures or sessions that have not ended, for tours and classes; empty otherwise. */
  departures: ApiDeparture[];
}

export interface ApiClosure {
  id: string;
  starts_at: string;
  ends_at: string;
  reason: string | null;
}

export interface ApiResource {
  id: string;
  name: string | null;
  kind: string | null;
  quantity: number | null;
  active: boolean;
  schedule: { days: number[]; start: string; end: string } | null;
  /** Times it is closed (busy elsewhere, maintenance) that have not ended. */
  closures: ApiClosure[];
  version: number;
}

/** An offering from BookingEngine.offeringView, with its current departures. */
export function apiOffering(
  view: Doc,
  departures: {
    id: string;
    startTime: string;
    endTime: string;
    capacity: number;
    published: boolean;
    resourceIds: string[];
    version: number;
  }[],
): ApiOffering {
  return {
    id: String(view.id),
    name: text(view.name, 200),
    model: text(view.model, 40),
    active: view.active !== false,
    booking_enabled: view.bookingEnabled !== false,
    currency: 'KES',
    price_cents: whole(view.priceMinor),
    pricing_basis: text(view.pricingBasis, 40) ?? 'per_booking',
    duration_minutes: whole(view.durationMinutes),
    capacity: whole(view.capacity),
    capacity_unit: text(view.capacityUnit, 40),
    resource_ids: Array.isArray(view.resourceIds)
      ? view.resourceIds.filter((id: unknown) => typeof id === 'string').slice(0, 50)
      : [],
    version: whole(view.version) ?? 1,
    departures: departures
      .map((d) => ({
        id: d.id,
        starts_at: d.startTime,
        ends_at: d.endTime,
        capacity: d.capacity,
        published: d.published,
        resource_ids: d.resourceIds,
        version: d.version,
      }))
      .sort((a, b) => (a.starts_at < b.starts_at ? -1 : a.starts_at > b.starts_at ? 1 : 0))
      .slice(0, 200),
  };
}

/** A resource from BookingEngine.resourceView, with the closures that have not ended. */
export function apiResource(view: Doc, now: number): ApiResource {
  const hours = view.schedule && typeof view.schedule === 'object' ? view.schedule : null;
  return {
    id: String(view.id),
    name: text(view.name, 200),
    kind: text(view.kind, 40),
    quantity: whole(view.quantity),
    active: view.active !== false,
    schedule:
      hours && Array.isArray(hours.days) && typeof hours.start === 'string'
        ? {
            days: hours.days.filter((day: unknown) => Number.isInteger(day)),
            start: hours.start,
            end: String(hours.end),
          }
        : null,
    closures: (Array.isArray(view.closures) ? view.closures : [])
      .filter((closure: Doc) => Date.parse(closure?.endTime) > now)
      .map((closure: Doc) => ({
        id: String(closure.id),
        starts_at: instant(closure.startTime) ?? '',
        ends_at: instant(closure.endTime) ?? '',
        reason: text(closure.reason, 300),
      }))
      .sort((a: ApiClosure, b: ApiClosure) => (a.starts_at < b.starts_at ? -1 : 1))
      .slice(0, 200),
    version: whole(view.version) ?? 1,
  };
}

/** What a webhook event carries: no name, addresses or notes. */
export function apiReservationSummary(reservation: ApiReservation): ApiReservationSummary {
  const {
    id,
    kind,
    status,
    stage,
    offering,
    starts_at,
    ends_at,
    quantity,
    payment_state,
    version,
    updated_at,
  } = reservation;
  return {
    id,
    kind,
    status,
    stage,
    offering,
    starts_at,
    ends_at,
    quantity,
    payment_state,
    version,
    updated_at,
  };
}

export interface ReservationPageOptions {
  /** Only reservations changed after this instant. */
  updatedAfter?: string;
  /** The next_cursor of the previous page. */
  cursor?: string;
  limit?: number;
}

function cursorOf(item: ApiReservation): string {
  return Buffer.from(`${item.updated_at ?? ''}|${item.id}`).toString('base64url');
}

function after(item: ApiReservation, at: string, id: string): boolean {
  const mine = item.updated_at ?? '';
  return mine > at || (mine === at && item.id > id);
}

/**
 * A page of reservations, oldest change first, so a system can page forward
 * and keep the last updated_at as its bookmark.
 */
export function reservationPage(items: ApiReservation[], options: ReservationPageOptions = {}) {
  const limit = options.limit ?? 25;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    throw new BookingError(400, 'Ask for between 1 and 100 reservations.', 'invalid_limit');
  let since: string | null = null;
  if (options.updatedAfter !== undefined) {
    since = instant(options.updatedAfter);
    if (!since)
      throw new BookingError(400, 'updated_after must be a date and time.', 'invalid_time');
  }
  let start: { at: string; id: string } | null = null;
  if (options.cursor !== undefined) {
    const decoded = Buffer.from(options.cursor, 'base64url').toString('utf8');
    const separator = decoded.lastIndexOf('|');
    if (options.cursor.length > 300 || separator < 0 || !decoded.slice(separator + 1))
      throw new BookingError(400, 'That cursor was not issued here.', 'invalid_cursor');
    start = { at: decoded.slice(0, separator), id: decoded.slice(separator + 1) };
  }
  const sorted = items
    .filter((item) => since === null || (item.updated_at !== null && item.updated_at > since))
    .sort((a, b) =>
      (a.updated_at ?? '') === (b.updated_at ?? '')
        ? a.id < b.id
          ? -1
          : a.id > b.id
            ? 1
            : 0
        : (a.updated_at ?? '') < (b.updated_at ?? '')
          ? -1
          : 1,
    )
    .filter((item) => start === null || after(item, start.at, start.id));
  const page = sorted.slice(0, limit);
  return {
    items: page,
    next_cursor: sorted.length > limit ? cursorOf(page[page.length - 1]!) : null,
  };
}
