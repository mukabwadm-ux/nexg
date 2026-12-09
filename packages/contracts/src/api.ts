/**
 * @nexg/contracts/api — the public API surface.
 *
 * The public API reads what the `_public` views already allow
 * a visitor to see. It adds no new permission: every field here
 * is a field the view already publishes, and the view is what
 * decides that. The API's job is a stable, versioned, paginated
 * shape over that, not a second set of rules.
 *
 * Three decisions worth writing down.
 *
 * **The view is the permission, the schema is the promise.**
 * `merchant_public` is `security_invoker = false` and filters
 * to `status = 'live'`, and it deliberately omits legal name,
 * contact details and settlement account. A schema that named
 * those fields would be a schema asking to be violated by the
 * next person to write a query. So the schemas below name only
 * what the views publish, and the API reads the views.
 *
 * **Every list is a cursor, and every cursor has a tiebreak.**
 * `page()` in this package already refuses offsets, because an
 * offset page re-reads rows that have shifted under it and skips
 * one silently. That needs a stable sort to be true, so each
 * list below is sorted by a time column, then the id. Two rows
 * that land in the same millisecond still have an order, so no
 * row is skipped and none is returned twice.
 *
 * **Money crosses as an integer.** `Money` is cents, and a
 * `price_kes` column is whole shillings. Both are integers, and
 * neither is ever a float. That is the same rule the ledger
 * holds, and it is why the API does not need a separate money
 * type for each.
 */
import { z } from 'zod';

import { IdempotencyKey, Money, PageRequest, Uuid } from './index';

export { IdempotencyKey, Uuid };

/* ════════════════════════════════════════════════════════════════════════════ the envelope */

/**
 * A page of results, as it goes over the wire.
 *
 * `next_cursor` is null when there is no next page, rather than
 * an empty string, because "there is no next page" and "the next
 * page is the one you just had" are different and a client that
 * cannot tell them apart will loop.
 */
export const PageEnvelope = <T extends z.ZodTypeAny>(item: T) =>
  z
    .object({
      ok: z.literal(true),
      data: z
        .object({
          items: z.array(item),
          next_cursor: z.string().nullable(),
        })
        .strict(),
      meta: z
        .object({
          api_version: z.literal('v1'),
          /** The limit the server actually applied, after clamping. */
          limit: z.number().int().positive(),
        })
        .strict(),
    })
    .strict();

export type PageEnvelope<T extends z.ZodTypeAny> = z.infer<ReturnType<typeof PageEnvelope<T>>>;

/**
 * What every endpoint returns when it cannot.
 *
 * `code` is the part a program branches on and `message` is the
 * part a person reads. The database raises its exceptions as
 * prose — "A phone number is how we reach you about your
 * guests." — and that prose must not be the only thing a client
 * has to work with, or every client ends up matching on English.
 */
export const ApiError = z
  .object({
    ok: z.literal(false),
    error: z
      .object({
        /** A stable, machine-readable code. See `ERROR_CODES`. */
        code: z.string(),
        /** A sentence for the person reading it. */
        message: z.string(),
        /** Field-level problems, keyed by field name. */
        fields: z.record(z.string()).optional(),
      })
      .strict(),
    meta: z
      .object({
        api_version: z.literal('v1'),
      })
      .strict(),
  })
  .strict();

export type ApiError = z.infer<typeof ApiError>;

/**
 * The codes a client may branch on.
 *
 * A small closed set on purpose. A code that is invented per
 * endpoint is a code no client can rely on, and the moment a
 * client starts matching on the message instead, the message
 * becomes an API it cannot change.
 */
export const ERROR_CODES = {
  invalid_request: 'The request was not in a shape we understand.',
  not_found: 'That does not exist.',
  method_not_allowed: 'That is not something this endpoint does.',
  conflict:
    'That cannot be done in its current state, such as cancelling a booking a rider already has.',
  rate_limited: 'Too many requests. Give it a moment.',
  internal_error: 'Something went wrong on our side.',
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;

/* ════════════════════════════════════════════════════════════════════════════ the resources */

/**
 * A merchant, as the public is allowed to see it.
 *
 * Every field here is a column of `merchant_public`. There is
 * no legal name, no contact phone, no contact email and no
 * settlement account, because the view does not publish them.
 *
 * `listed_at` is guaranteed non-null: a merchant has status='live'
 * if and only if went_live_at is set (DB constraint).
 */
export const PublicMerchant = z
  .object({
    id: Uuid,
    trading_name: z.string(),
    /** The taxonomy vertical. `other` carries the free text beside it. */
    category: z.string(),
    category_other: z.string().nullable(),
    cover_photo_path: z.string().nullable(),
    featured: z.boolean(),
    city_slug: z.string(),
    city_name: z.string(),
    branch_name: z.string().nullable(),
    branch_address: z.string().nullable(),
    branch_latitude: z.number().nullable(),
    branch_longitude: z.number().nullable(),
    /** When it went live, which is when a visitor could first see it. */
    listed_at: z.string(),
    explore_visible: z.boolean().nullable(),
    concierge_pick: z.boolean().nullable(),
    accepting_orders: z.boolean().nullable(),
    pay_on_delivery_enabled: z.boolean().nullable(),
    pay_on_delivery_cap_kes: z.number().int().nullable(),
    prep_minutes: z.number().int().nullable(),
    busy_mode_until: z.string().nullable(),
    closed_early_at: z.string().nullable(),
    /** The merchant this one replicates (for chains). */
    parent_merchant_id: Uuid.nullable(),
    /** Subcategory within the main taxonomy. */
    subcategory: z.string().nullable(),
  })
  .strict();

export type PublicMerchant = z.infer<typeof PublicMerchant>;

/**
 * One open branch of a listed merchant.
 *
 * Every branch, not only the primary one that `PublicMerchant` describes.
 * Nothing a rider or the merchant's team uses internally: no rider phone,
 * no pickup instructions, no reason a branch is paused.
 */
export const PublicBranch = z
  .object({
    id: Uuid,
    name: z.string().nullable(),
    address: z.string().nullable(),
    latitude: z.number().nullable(),
    longitude: z.number().nullable(),
    /** The branch the merchant's own fields describe. */
    is_primary: z.boolean(),
    /** `physical` for a place guests visit; other values for mobile or online service. */
    place_type: z.string(),
    /** A public phone number or email for the branch, when the merchant gives one. */
    contact: z.string().nullable(),
    /** Not taking orders or bookings for now. */
    paused: z.boolean(),
    /** Today's hours in Nairobi time, HH:MM:SS. */
    opens_today: z.string().nullable(),
    closes_today: z.string().nullable(),
    closed_today: z.boolean().nullable(),
  })
  .strict();

export type PublicBranch = z.infer<typeof PublicBranch>;

/**
 * One item on a merchant's menu.
 *
 * `price_kes` is whole shillings, which is an integer. A float
 * here would be approximately a price, and the difference between
 * approximately and exactly is the difference between a
 * merchant being paid the right amount.
 */
export const CatalogueItem = z
  .object({
    id: Uuid,
    merchant_id: Uuid,
    section_id: Uuid.nullable(),
    name: z.string(),
    description: z.string().nullable(),
    price_kes: z.number().int().nonnegative(),
    available: z.boolean().nullable(),
    age_restricted: z.boolean().nullable(),
    highlighted: z.boolean().nullable(),
    sort: z.number().int().nullable(),
  })
  .strict();

export type CatalogueItem = z.infer<typeof CatalogueItem>;

/** How many of a product, or of a version, one branch has, when the shop counts them. */
export const BranchStock = z
  .object({
    branch_id: Uuid,
    on_hand: z.number().int().nonnegative(),
    updated_at: z.string(),
  })
  .strict();

export type BranchStock = z.infer<typeof BranchStock>;

/** A version of a product (a size, a colour), with the shop's own code and its counts. */
export const CatalogueVariantStock = z
  .object({
    variant_id: Uuid,
    code: z.string().nullable(),
    price_kes: z.number().int().nonnegative(),
    available: z.boolean(),
    stock: z.array(BranchStock),
  })
  .strict();

export type CatalogueVariantStock = z.infer<typeof CatalogueVariantStock>;

/**
 * An item as GET /v1/catalog/items?include=stock answers it: the catalogue
 * item, with the shop's own code, its section's name, whether it is sold out,
 * whether it needs the buyer's ID, its counts per branch and its versions.
 * Without include=stock the answer is CatalogueItem, unchanged.
 */
export const MerchantCatalogueItem = CatalogueItem.extend({
  code: z.string().nullable(),
  section: z.string(),
  sold_out: z.boolean(),
  requires_buyer_id: z.boolean(),
  stock: z.array(BranchStock),
  variants: z.array(CatalogueVariantStock),
}).strict();

export type MerchantCatalogueItem = z.infer<typeof MerchantCatalogueItem>;

/** One product's outcome in PUT /v1/catalog/items. */
export const CatalogueSyncResult = z
  .object({
    code: z.string(),
    action: z.enum(['created', 'updated', 'unchanged']),
    /** Null for a new product with a test key, which saves nothing. */
    item_id: Uuid.nullable(),
    variant_id: Uuid.nullable(),
  })
  .strict();

export type CatalogueSyncResult = z.infer<typeof CatalogueSyncResult>;

/** One count's outcome in PUT /v1/catalog/stock. */
export const StockSetResult = z
  .object({
    code: z.string(),
    branch_id: Uuid,
    on_hand: z.number().int().nonnegative().nullable(),
    item_id: Uuid,
    variant_id: Uuid.nullable(),
  })
  .strict();

export type StockSetResult = z.infer<typeof StockSetResult>;

/**
 * A delivery zone, as the public is allowed to see it.
 *
 * Note: `zone_bounds` is security_invoker (the RLS policy decides),
 * while the others are security_definer (the view's WHERE is the rule).
 */
export const PublicZone = z
  .object({
    id: Uuid,
    city_id: Uuid,
    name: z.string(),
    tier: z.string().nullable(),
    eta_min: z.number().int().nullable(),
    eta_max: z.number().int().nullable(),
    cod_allowed: z.boolean().nullable(),
    west: z.number().nullable(),
    south: z.number().nullable(),
    east: z.number().nullable(),
    north: z.number().nullable(),
  })
  .strict();

export type PublicZone = z.infer<typeof PublicZone>;

/**
 * One ticket price for an event, at the organiser's face value.
 *
 * `event.ticket_bands` is a jsonb list. The console that writes it
 * insists on a label and a positive price, but the price may arrive
 * as a number or as numeric text, so it is read as either and always
 * sent as a number. Anything else on a band is left out.
 */
export const TicketBand = z.object({
  label: z.string(),
  price_kes: z.coerce.number().positive(),
  currency: z.string().optional(),
});

export type TicketBand = z.infer<typeof TicketBand>;

/**
 * An experience (event), as the public is allowed to see it.
 *
 * Sorted by starts_at. Events in the past are filtered out by the view.
 *
 * `ticket_bands` and `suggested_blocks` are jsonb lists (`[]` when
 * empty, never null). They were typed as objects here once, which no
 * stored row could match, so every listing with an event in it failed.
 * `suggested_blocks` is free-form JSON from the experiences console,
 * so its entries are passed through as they are stored.
 */
export const PublicEvent = z
  .object({
    id: Uuid,
    city_id: Uuid,
    name: z.string().nullable(),
    category: z.string().nullable(),
    venue_name: z.string().nullable(),
    venue_address: z.string().nullable(),
    starts_at: z.string().nullable(),
    ends_at: z.string().nullable(),
    doors_at: z.string().nullable(),
    cover_path: z.string().nullable(),
    featured: z.boolean().nullable(),
    anchor_slot: z.string().nullable(),
    organiser_name: z.string().nullable(),
    organiser_url: z.string().nullable(),
    ticket_url: z.string().nullable(),
    ticket_bands: z.array(TicketBand),
    nexg_can_hold_tickets: z.boolean().nullable(),
    practical_note: z.string().nullable(),
    suggested_blocks: z.array(z.unknown()),
  })
  .strict();

export type PublicEvent = z.infer<typeof PublicEvent>;

/**
 * "Can you deliver here?": the body of POST /v1/delivery/check. The same
 * four fields a ride or courier booking takes, so a caller can check a trip
 * and then book it with the same values.
 */
export const DeliveryCheckRequest = z
  .object({
    pickup_lat: z.number().min(-90).max(90),
    pickup_lng: z.number().min(-180).max(180),
    dropoff_lat: z.number().min(-90).max(90),
    dropoff_lng: z.number().min(-180).max(180),
  })
  .strict();

export type DeliveryCheckRequest = z.infer<typeof DeliveryCheckRequest>;

/** Why a trip cannot be delivered. A lasting reason is reported before a pause. */
export const DeliveryRefusal = z.enum([
  'pickup_not_served',
  'dropoff_not_served',
  'too_far',
  'dropoff_paused',
]);

export type DeliveryRefusal = z.infer<typeof DeliveryRefusal>;

/**
 * One end of a checked trip. `served` says whether NexG works there at all;
 * the zone is named only when it is a live one.
 */
export const DeliveryPickup = z
  .object({ served: z.boolean(), zone_id: Uuid.nullable(), zone_name: z.string().nullable() })
  .strict();

export type DeliveryPickup = z.infer<typeof DeliveryPickup>;

/** The drop-off end. A paused zone is served but paused: NexG delivers there, not this minute. */
export const DeliveryDropoff = DeliveryPickup.extend({ paused: z.boolean() }).strict();

export type DeliveryDropoff = z.infer<typeof DeliveryDropoff>;

/**
 * The answer to POST /v1/delivery/check, at `data`.
 *
 * The ETA and the fee are given only when the trip is deliverable. The fee
 * is the rate card's (a base for the first kilometre, a rate for each
 * further commenced one) and is not binding: an order is priced when it is
 * placed.
 */
export const DeliveryCheck = z
  .object({
    deliverable: z.boolean(),
    reason: DeliveryRefusal.nullable(),
    message: z.string().nullable(),
    city_slug: z.string().nullable(),
    city_name: z.string().nullable(),
    pickup: DeliveryPickup,
    dropoff: DeliveryDropoff,
    distance_km: z.number().nonnegative(),
    max_distance_km: z.number().int().nullable(),
    eta_min: z.number().int().nullable(),
    eta_max: z.number().int().nullable(),
    delivery_fee_cents: Money.nullable(),
    currency: z.literal('KES'),
  })
  .strict();

export type DeliveryCheck = z.infer<typeof DeliveryCheck>;

/* ════════════════════════════════════════════════════════════════════════════ the requests */

/**
 * The query a list endpoint accepts.
 *
 * Reuses `PageRequest` from this package so that every list in
 * the system takes the same two parameters, whatever it is
 * listing. The API adds filters on top, one at a time, and only
 * where the view can answer them.
 */
export const ListRequest = PageRequest.extend({
  /**
   * Query strings are text: `?limit=5` arrives as "5". `PageRequest`
   * expects a number, so without coercion every limit was refused.
   */
  limit: z.coerce.number().int().min(1).max(100).default(25),
  /** A city slug. Omit for every city. */
  city: z.string().max(64).optional(),
  /** A taxonomy vertical, e.g. `pharmacy`. */
  category: z.string().max(64).optional(),
  /** A free-text search over the fields the view publishes. */
  q: z.string().max(120).optional(),
}).strict();

export type ListRequest = z.infer<typeof ListRequest>;

export { PageRequest };
/* ════════════════════════════════════════════════════════════════════════════ the write path */

/**
 * A booking for a service, made through the API.
 *
 * The caller says how many and when. It does not say what it costs,
 * because a caller that can state a price can state zero, and a
 * merchant asking for a discount is a conversation rather than a field
 * in a request. The price is read from the fee settings when the
 * booking is placed.
 */
export const ServiceBooking = z
  .object({
    /** The service code, e.g. `airport_transfer`. */
    service: z.string().min(1).max(64),
    /**
     * How many units. For a transfer, that is passengers. A flat-priced
     * service, such as a venue booking, costs the same whatever the number.
     */
    quantity: z.number().int().min(1).max(60).default(1),
    /** Where we collect from. Required for a ride or a courier. */
    pickup_label: z.string().max(240).optional(),
    pickup_lat: z.number().min(-90).max(90).optional(),
    pickup_lng: z.number().min(-180).max(180).optional(),
    /** Where we are going. Required for a ride or a courier. */
    dropoff_label: z.string().max(240).optional(),
    dropoff_lat: z.number().min(-90).max(90).optional(),
    dropoff_lng: z.number().min(-180).max(180).optional(),
    /** When. Optional: a booking can be "as soon as possible". */
    scheduled_for: z.string().datetime({ offset: true }).optional(),
    /** The people travelling. Names and numbers, for the rider. */
    passengers: z
      .array(
        z
          .object({
            name: z.string().max(120).optional(),
            phone: z.string().max(32).optional(),
            /** A flight number, when the trip starts at an airport. */
            flight: z.string().max(32).optional(),
          })
          .strict(),
      )
      .max(60)
      .optional(),
    /**
     * How it is paid. Only `on_account` today: the booking is charged to
     * the merchant's account with NexG. The database also knows M-Pesa
     * and card, but nothing yet collects either for an API booking, so
     * accepting them would leave orders that nobody can pay.
     */
    payment_method: z.enum(['on_account']).default('on_account'),
    /** Anything the driver should know. */
    note: z.string().max(1000).optional(),
  })
  .strict();

export type ServiceBooking = z.infer<typeof ServiceBooking>;

/**
 * What a booking comes back as: `data.booking` in the answer to
 * POST /v1/orders. A retry with the same Idempotency-Key gets the same
 * receipt, and the full order is GET /v1/orders/{order_id}.
 *
 * `total_cents` is what the booking cost, frozen at the moment it was
 * placed. It is not a quote and it will not change: the money on an
 * order is stored, not recomputed, because a figure that moves is a
 * figure two people can be shown different values of.
 */
export const BookingReceipt = z
  .object({
    order_id: Uuid,
    reference: z.string(),
    service: z.string(),
    quantity: z.number().int().positive(),
    total_cents: Money,
    currency: z.literal('KES'),
    payment_method: z.string(),
    scheduled_for: z.string().nullable(),
  })
  .strict();

export type BookingReceipt = z.infer<typeof BookingReceipt>;

/**
 * The header a write carries.
 *
 * `Idempotency-Key` is required on every write. Without it, a retry
 * after a timeout makes a second order, and a second airport transfer
 * is a second pickup that nobody asked for.
 */
export const IdempotencyHeader = z
  .object({
    'idempotency-key': IdempotencyKey,
  })
  .strict();

export type IdempotencyHeader = z.infer<typeof IdempotencyHeader>;

/**
 * The services a merchant can book.
 */
export const ApiService = z
  .object({
    code: z.string(),
    label: z.string(),
    kind: z.enum(['ride', 'booking', 'courier', 'experience']),
    unit_label: z.string(),
    active: z.boolean(),
  })
  .strict();

export type ApiService = z.infer<typeof ApiService>;

/**
 * A booking, read back.
 *
 * The receipt you get from `POST /v1/orders` is the answer to the
 * question "did you book it?". This is the answer to "where is it
 * now?", which is the question a merchant asks ten minutes later.
 *
 * The shape is deliberately flat and deliberately thin. A merchant's
 * own order is not public data, so none of the fields here are the
 * kind the catalogue publishes; and a caller that has a key bound to
 * the merchant does not need a separate "read your orders" concept
 * to be told the stage of an order it placed.
 */
/**
 * A booking's status: the same five words for every kind of booking. The
 * stage beside it says where the booking is in its own workflow.
 */
export const BookingStatus = z.enum([
  'requested',
  'confirmed',
  'in_progress',
  'completed',
  'cancelled',
]);
export type BookingStatus = z.infer<typeof BookingStatus>;

/** Where a booking's rider is: the last position the rider's app sent. */
export const ApiBookingRiderLocation = z
  .object({
    latitude: z.number(),
    longitude: z.number(),
    /** When the rider's app sent this position. */
    at: z.string(),
  })
  .strict();

export type ApiBookingRiderLocation = z.infer<typeof ApiBookingRiderLocation>;

/**
 * The rider carrying a booking, as a merchant may see them: the first name,
 * the vehicle and its plate once a rider has the delivery job, and where the
 * rider is from pickup until delivery. Never a phone number or a surname.
 */
export const ApiBookingRider = z
  .object({
    first_name: z.string(),
    vehicle: z.enum(['motorbike', 'bicycle', 'car', 'tuktuk']),
    /** Null for a bicycle, or when none is on record. */
    plate: z.string().nullable(),
    /** When this rider took the job. */
    assigned_at: z.string().nullable(),
    /** Only from pickup until delivery: null before pickup, after delivery, or with no position yet. */
    location: ApiBookingRiderLocation.nullable(),
  })
  .strict();

export type ApiBookingRider = z.infer<typeof ApiBookingRider>;

/** One line of a customer's order: what, which version, how many, at what price. */
export const ApiOrderLine = z
  .object({
    line_id: Uuid,
    /** The catalogue item (GET /v1/catalog/items). Null for a line with no item, such as a custom one. */
    item_id: Uuid.nullable(),
    name: z.string(),
    /** The version chosen, for example `Large · Red`. */
    variant: z.string().nullable(),
    /** Your own code on that version, as you set it in your catalogue. */
    sku: z.string().nullable(),
    quantity: z.number().int().positive(),
    /** What one counts as, for example `kg` or `bunch`. */
    unit: z.string().nullable(),
    unit_price_cents: Money,
    total_cents: Money,
    /** The customer's note on this line. */
    note: z.string().nullable(),
    /** The words for a gift card. */
    message: z.string().nullable(),
  })
  .strict();

export type ApiOrderLine = z.infer<typeof ApiOrderLine>;

/** The branch of the business that prepares an order. */
export const ApiOrderBranch = z.object({ branch_id: Uuid, name: z.string().nullable() }).strict();

export type ApiOrderBranch = z.infer<typeof ApiOrderBranch>;

export const ApiOrder = z
  .object({
    order_id: Uuid,
    reference: z.string(),
    /** `nexg`: a customer ordered on NexG. `api`: a service you booked with POST /v1/orders. */
    channel: z.enum(['nexg', 'api']),
    service: z.string(),
    quantity: z.number().int().positive(),
    /** requested, confirmed, in_progress, completed or cancelled. */
    status: BookingStatus,
    /** Where the booking is in its own workflow, for example `picked_up`. */
    stage: z.string(),
    /** `delivery`, `pickup` (the customer collects it) or `digital`. */
    fulfilment: z.string(),
    payment_method: z.string(),
    payment_status: z.string(),
    currency: z.literal('KES'),
    /** What the lines come to, before NexG's fees. */
    subtotal_cents: Money,
    total_cents: Money,
    scheduled_for: z.string().nullable(),
    pickup_label: z.string().nullable(),
    dropoff_label: z.string().nullable(),
    created_at: z.string(),
    /** The branch that prepares it. Null for a service you booked. */
    branch: ApiOrderBranch.nullable(),
    /** What the customer ordered. Empty for a service you booked. */
    items: z.array(ApiOrderLine),
    /** Who is carrying it, once a rider has the delivery job. Null until then, and after a cancellation. */
    rider: ApiBookingRider.nullable(),
  })
  .strict();

export type ApiOrder = z.infer<typeof ApiOrder>;

/**
 * POST /v1/orders/{id}/decline: the reason the customer is shown. `other`
 * needs a note.
 */
export const OrderDecline = z
  .object({
    reason: z.enum(['out_of_stock', 'closing', 'too_busy', 'cannot_deliver', 'other']),
    note: z.string().min(1).max(300).optional(),
  })
  .strict();

export type OrderDecline = z.infer<typeof OrderDecline>;

/* ════════════════════════════════════════════════════════════════════════════ reservations */

/** What was booked: the business's offering, as it was named when the booking was made. */
export const ApiReservationOffering = z
  .object({
    id: z.string().nullable(),
    name: z.string().nullable(),
    /** How it is booked, for example `TRANSFER`, `TOUR`, `APPOINTMENT` or `ASSET_INTERVAL`. */
    model: z.string().nullable(),
  })
  .strict();

export type ApiReservationOffering = z.infer<typeof ApiReservationOffering>;

/**
 * A reservation as a webhook event carries it: what, when, how many and
 * where it stands. No name, addresses or notes: NexG keeps events for 30
 * days, so read those with `GET /v1/reservations/{id}`.
 */
export const ApiReservationSummary = z
  .object({
    id: z.string(),
    /** `reservation` holds a time, seat or vehicle; `request` waits for the business to accept it. */
    kind: z.enum(['reservation', 'request']),
    /** requested, confirmed, in_progress, completed or cancelled. */
    status: BookingStatus,
    /** The booking engine's own word, for example `held` (waiting for payment) or `expired`. */
    stage: z.string(),
    offering: ApiReservationOffering,
    starts_at: z.string().nullable(),
    ends_at: z.string().nullable(),
    /** Seats, passengers or units, as the offering counts them. */
    quantity: z.number().int().nullable(),
    /** For example `awaiting_payment`, `paid` or `not_required`. */
    payment_state: z.string().nullable(),
    /** Goes up with every change, so an older copy can be told from a newer one. */
    version: z.number().int(),
    updated_at: z.string().nullable(),
  })
  .strict();

export type ApiReservationSummary = z.infer<typeof ApiReservationSummary>;

/** Where a transfer starts and ends, as the customer gave it. */
export const ApiReservationTrip = z
  .object({
    pickup_area: z.string().nullable(),
    pickup_address: z.string().nullable(),
    dropoff_area: z.string().nullable(),
    dropoff_address: z.string().nullable(),
    /** The customer's flight for an airport pickup, as airlines print it: `KQ 101`. */
    flight_number: z.string().nullable(),
  })
  .strict();

export type ApiReservationTrip = z.infer<typeof ApiReservationTrip>;

/**
 * Who is coming for a reservation, as the business set it: a first name, the
 * vehicle and its plate. The customer sees it too. Never a phone number.
 */
export const ApiReservationDriver = z
  .object({
    first_name: z.string(),
    /** For example `White Toyota Noah`. */
    vehicle: z.string(),
    plate: z.string().nullable(),
    assigned_at: z.string().nullable(),
    /** Where the driver last was, as your system sent it. Null until it sends one. */
    location: ApiBookingRiderLocation.nullable(),
  })
  .strict();

export type ApiReservationDriver = z.infer<typeof ApiReservationDriver>;

/**
 * A reservation: a tour seat, a transfer, a rental, an appointment, or a
 * request waiting for the business, booked by a customer on NexG or entered
 * by the business itself. These live in NexG's booking engine, not among
 * orders, and only the business that owns them can read them.
 *
 * Never a phone number or an email address: a customer booking keeps none,
 * and the business has its own copy of a booking it entered.
 */
/** A rental's deposit. */
export const ApiReservationDeposit = z
  .object({
    amount_cents: Money,
    /** true: it was returned, and NexG Finance owes the deposit back to the customer. */
    return_due: z.boolean(),
  })
  .strict();

export type ApiReservationDeposit = z.infer<typeof ApiReservationDeposit>;

/**
 * Where a specialist booking is in its own workflow, and the steps the
 * business can take next with POST /v1/reservations/{id}/steps.
 */
export const ApiReservationWorkflow = z
  .object({
    /** The workflow's own word, for example `RECEIVED_FOR_PROCESSING` or `IN_TRANSIT`. */
    state: z.string(),
    summary: z.string().nullable(),
    /** The steps it can take now, for example `ConfirmGoodsCollected`. Empty once it is finished. */
    next_steps: z.array(z.string()),
    /** The scope (itinerary, specification or setup) version a price or acceptance refers to. */
    scope_version: z.number().int().nullable(),
  })
  .strict();

export type ApiReservationWorkflow = z.infer<typeof ApiReservationWorkflow>;

export const ApiReservation = ApiReservationSummary.extend({
  /** The departure or session, for a tour or class with set times. */
  occurrence_id: z.string().nullable(),
  /** The vehicles, rooms, staff or places it holds. */
  resource_ids: z.array(z.string()),
  ticket_type: z.object({ id: z.string(), name: z.string().nullable() }).strict().nullable(),
  /** What quantity counts, for example `place` or `asset`. */
  capacity_unit: z.string().nullable(),
  /** The name the booking is under. */
  guest_name: z.string().nullable(),
  /** A transfer's pickup and drop-off. Null for anything that is not a trip. */
  trip: ApiReservationTrip.nullable(),
  /** Where the business goes to the customer, for a visit at their place. */
  service_location: z
    .object({ area: z.string().nullable(), address: z.string().nullable() })
    .strict()
    .nullable(),
  notes: z.string().nullable(),
  currency: z.literal('KES'),
  /** The price agreed when it was booked. Null while a request has no price yet. */
  total_cents: Money.nullable(),
  /** What has been paid so far through NexG. */
  paid_cents: Money,
  /** When the customer's booking code was checked at the business. */
  checked_in_at: z.string().nullable(),
  /** `nexg`: the customer booked on NexG. `merchant`: the business entered it. */
  booked_on: z.enum(['nexg', 'merchant']),
  created_at: z.string().nullable(),
  /** Who is coming, once the business sets it. Null until then. */
  driver: ApiReservationDriver.nullable(),
  /** `review_required`: it was paid and then cancelled, and NexG refunds the customer. */
  refund_state: z.string().nullable(),
  /**
   * true: a quote or a trip priced per request, still waiting for the
   * business's price. Accept it with `final_price_cents`; the customer then
   * pays that price in full through NexG.
   */
  price_required: z.boolean(),
  /** The range the business gave as a guide for a quote. Null for anything else. */
  price_guide: z.object({ min_cents: Money, max_cents: Money }).strict().nullable(),
  /** A rental's deposit, paid with it and owed back once it is returned. */
  deposit: ApiReservationDeposit.nullable(),
  /**
   * A tour, laundry, made-to-order, membership, freight or service job runs
   * through its own steps. Null for every other kind of booking.
   */
  workflow: ApiReservationWorkflow.nullable(),
}).strict();

export type ApiReservation = z.infer<typeof ApiReservation>;

/** A dated departure or session of an offering: a tour's departure, a class. */
export const ApiDeparture = z
  .object({
    id: z.string(),
    starts_at: z.string(),
    ends_at: z.string(),
    /** Seats or places on it. */
    capacity: z.number().int(),
    /** false: closed, customers cannot book it. */
    published: z.boolean(),
    resource_ids: z.array(z.string()),
    version: z.number().int(),
  })
  .strict();

export type ApiDeparture = z.infer<typeof ApiDeparture>;

/**
 * Something the business sells as a booking: a transfer, a tour, a rental,
 * an appointment. Its price is fixed into each booking when it is made.
 */
export const ApiOffering = z
  .object({
    id: z.string(),
    name: z.string().nullable(),
    model: z.string().nullable(),
    /** false: switched off, not shown. */
    active: z.boolean(),
    /** false: shown, but not taking new bookings. */
    booking_enabled: z.boolean(),
    currency: z.literal('KES'),
    price_cents: Money.nullable(),
    /** per_booking, per_quantity, per_duration, per_night or indicative. */
    pricing_basis: z.string(),
    duration_minutes: z.number().int().nullable(),
    capacity: z.number().int().nullable(),
    capacity_unit: z.string().nullable(),
    resource_ids: z.array(z.string()),
    /** Send it back as expected_version when you change the offering. */
    version: z.number().int(),
    /** Departures that have not ended, for tours and classes. Empty otherwise. */
    departures: z.array(ApiDeparture),
  })
  .strict();

export type ApiOffering = z.infer<typeof ApiOffering>;

/** A time a resource is closed: busy elsewhere, maintenance, time off. */
export const ApiClosure = z
  .object({
    id: z.string(),
    starts_at: z.string(),
    ends_at: z.string(),
    reason: z.string().nullable(),
  })
  .strict();

export type ApiClosure = z.infer<typeof ApiClosure>;

/** A vehicle, room, guide or pool of places that bookings hold. */
export const ApiResource = z
  .object({
    id: z.string(),
    name: z.string().nullable(),
    /** staff, asset, vehicle, room, space, equipment or capacity_pool. */
    kind: z.string().nullable(),
    quantity: z.number().int().nullable(),
    active: z.boolean(),
    /** Weekdays (0 is Sunday) and the opening and closing time, in Nairobi time. */
    schedule: z
      .object({ days: z.array(z.number().int()), start: z.string(), end: z.string() })
      .strict()
      .nullable(),
    /** Closures that have not ended. */
    closures: z.array(ApiClosure),
    /** Send it back as expected_version when you change the resource. */
    version: z.number().int(),
  })
  .strict();

export type ApiResource = z.infer<typeof ApiResource>;

/** The version you read, sent back with a change, so a change made meanwhile is not lost. */
const ExpectedVersion = z.number().int().min(1);

/** PATCH /v1/offerings/{id}: a price, switching it off, or stopping new bookings. */
export const OfferingUpdate = z
  .object({
    expected_version: ExpectedVersion,
    price_cents: z.number().int().min(0).max(100_000_000_000).optional(),
    active: z.boolean().optional(),
    booking_enabled: z.boolean().optional(),
  })
  .strict()
  .refine(
    (body) =>
      body.price_cents !== undefined ||
      body.active !== undefined ||
      body.booking_enabled !== undefined,
    { message: 'Send price_cents, active or booking_enabled.' },
  );

export type OfferingUpdate = z.infer<typeof OfferingUpdate>;

/** POST /v1/offerings/{id}/departures: add a departure, or change or close one. */
export const DepartureRequest = z
  .object({
    /** The offering's version. */
    expected_version: ExpectedVersion,
    /** To change an existing departure. Leave it out to add one. */
    departure_id: z.string().min(1).max(128).optional(),
    /** The departure's version, when changing one. */
    expected_departure_version: ExpectedVersion.optional(),
    starts_at: z.string().datetime({ offset: true }),
    ends_at: z.string().datetime({ offset: true }),
    capacity: z.number().int().min(1).max(100_000),
    /** false closes it to new bookings. */
    published: z.boolean(),
    resource_ids: z.array(z.string().min(1).max(128)).max(50).optional(),
  })
  .strict();

export type DepartureRequest = z.infer<typeof DepartureRequest>;

/** POST /v1/resources/{id}/closures: the resource is busy or closed for a time. */
export const ClosureRequest = z
  .object({
    expected_version: ExpectedVersion,
    starts_at: z.string().datetime({ offset: true }),
    ends_at: z.string().datetime({ offset: true }),
    /** Seen by the business only, for example `Booked on our own website`. */
    reason: z.string().min(1).max(300),
  })
  .strict();

export type ClosureRequest = z.infer<typeof ClosureRequest>;

/**
 * POST /v1/reservations/{id}/accept. A reservation whose `price_required` is
 * true needs `final_price_cents`: the price the customer then pays in full.
 */
export const ReservationAccept = z
  .object({
    expected_version: ExpectedVersion,
    final_price_cents: z.number().int().min(0).max(100_000_000_000).optional(),
  })
  .strict();

export type ReservationAccept = z.infer<typeof ReservationAccept>;

const StepWindow = z
  .object({
    starts_at: z.string().datetime({ offset: true }),
    ends_at: z.string().datetime({ offset: true }),
  })
  .strict();

/**
 * POST /v1/reservations/{id}/steps: one step of a specialist booking's
 * workflow. `step` is one of its `workflow.next_steps`; the other fields are
 * what that step needs (see the guide), and anything else is refused.
 */
export const ReservationStep = z
  .object({
    expected_version: ExpectedVersion,
    step: z
      .string()
      .regex(/^[A-Z][A-Za-z]{2,60}$/, 'One of the reservation’s workflow.next_steps.'),
    /** What happened, kept with the booking. Needed by every step except a price, an acceptance or a commitment. */
    note: z.string().min(1).max(2000).optional(),
    /** IssueSpecialistQuote and IssueServiceQuote: the price for the agreed scope. */
    price_cents: z.number().int().min(0).max(1_000_000_000).optional(),
    /** IssueServiceQuote: what the diagnosis found and the work proposed. */
    findings: z.string().min(1).max(2000).optional(),
    /** IssueServiceQuote: whether parts are needed. */
    parts_required: z.boolean().optional(),
    /** StartRepair: your reference for the parts being available. */
    parts_reference: z.string().min(1).max(200).optional(),
    /** Commitments (ConfirmTour, ConfirmFreightBooking, ...): your reference for each supplier part. */
    supplier_references: z
      .array(
        z
          .object({
            component_id: z.string().min(1).max(128),
            reference: z.string().min(1).max(200),
          })
          .strict(),
      )
      .max(20)
      .optional(),
    /** Acceptance steps (AcceptTourScope, ApproveProcessingPrice, ...): the customer agreed the current price. */
    customer_agreed: z.literal(true).optional(),
    /** ApproveProcessingPrice after an assessment: when it will be processed. */
    processing: StepWindow.optional(),
    /** ApproveProcessingPrice after an assessment: when it goes back. */
    return_window: StepWindow.optional(),
    /** ApproveProcessingPrice after an assessment: the assessed amount, in the offering's unit (for example kg). */
    workload: z.number().positive().max(1_000_000).optional(),
    /** RestoreEntitlementCredit: the member's cancelled session. */
    cancelled_booking_id: z.string().min(1).max(128).optional(),
  })
  .strict();

export type ReservationStep = z.infer<typeof ReservationStep>;

/** POST /v1/reservations/{id}/decline. */
export const ReservationDecline = z
  .object({ expected_version: ExpectedVersion, reason: z.string().max(500).optional() })
  .strict();

export type ReservationDecline = z.infer<typeof ReservationDecline>;

/** PUT /v1/reservations/{id}/driver: who is coming, or null to clear it. */
export const ReservationDriverRequest = z
  .object({
    expected_version: ExpectedVersion,
    driver: z
      .object({
        first_name: z.string().min(1).max(60),
        vehicle: z.string().min(1).max(80),
        plate: z.string().min(2).max(20).nullable().optional(),
      })
      .strict()
      .nullable(),
  })
  .strict();

export type ReservationDriverRequest = z.infer<typeof ReservationDriverRequest>;

/**
 * PUT /v1/reservations/{id}/driver/location: where the driver is now, for the
 * customer to follow. `at` is when the driver was there (default now), at
 * most 30 minutes ago.
 */
export const DriverLocationRequest = z
  .object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    at: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

export type DriverLocationRequest = z.infer<typeof DriverLocationRequest>;

/** POST /v1/reservations/{id}/reschedule: another time, before it starts. */
export const ReservationReschedule = z
  .object({
    expected_version: ExpectedVersion,
    starts_at: z.string().datetime({ offset: true }),
    /** For a booking whose length you choose, such as a rental. */
    ends_at: z.string().datetime({ offset: true }).optional(),
    /** The price you expect, in cents: if the new time costs more, the answer is 409. */
    expected_total_cents: z.number().int().min(0).optional(),
  })
  .strict();

export type ReservationReschedule = z.infer<typeof ReservationReschedule>;

/** POST /v1/reservations/{id}/start: the trip or work begins; a rental is handed over. */
export const ReservationStart = z.object({ expected_version: ExpectedVersion }).strict();

export type ReservationStart = z.infer<typeof ReservationStart>;

/** POST /v1/reservations/{id}/complete: done; a rental is returned. */
export const ReservationComplete = z
  .object({
    expected_version: ExpectedVersion,
    /** How it went, kept with the booking: `Dropped at the hotel at 10:42`. */
    note: z.string().min(1).max(2000),
  })
  .strict();

export type ReservationComplete = z.infer<typeof ReservationComplete>;

/** POST /v1/reservations/{id}/cancel: before it starts, paid or not. */
export const ReservationCancel = z
  .object({
    expected_version: ExpectedVersion,
    /** Shown to the customer on their booking. */
    reason: z.string().min(1).max(500),
  })
  .strict();

export type ReservationCancel = z.infer<typeof ReservationCancel>;

/** POST /v1/reservations/check-in: the customer shows their booking code. */
export const ReservationCheckIn = z
  .object({
    /** The six-character code on the customer's booking. */
    code: z.string().min(6).max(20),
    /** The name the customer gives, checked against the booking. */
    name: z.string().min(1).max(120).optional(),
  })
  .strict();

export type ReservationCheckIn = z.infer<typeof ReservationCheckIn>;

/** POST /v1/reservations: a booking your team took elsewhere, so NexG's calendar holds the time. */
export const ReservationCreate = z
  .object({
    offering_id: z.string().min(1).max(128),
    starts_at: z.string().datetime({ offset: true }).optional(),
    ends_at: z.string().datetime({ offset: true }).optional(),
    quantity: z.number().int().min(1).max(1000).optional(),
    resource_ids: z.array(z.string().min(1).max(128)).max(50).optional(),
    occurrence_id: z.string().min(1).max(128).optional(),
    ticket_type_id: z.string().min(1).max(128).optional(),
    /** The guest. An email or a phone number is required, kept for your business only. */
    guest: z
      .object({
        name: z.string().min(1).max(120),
        email: z.string().email().max(200).optional(),
        phone: z.string().min(7).max(32).optional(),
      })
      .strict()
      .refine((guest) => guest.email !== undefined || guest.phone !== undefined, {
        message: 'Give the guest’s email or phone number.',
      }),
    notes: z.string().max(2000).optional(),
    trip: z
      .object({
        pickup_area: z.string().min(1).max(200),
        pickup_address: z.string().min(1).max(500),
        dropoff_area: z.string().min(1).max(200).optional(),
        dropoff_address: z.string().min(1).max(500).optional(),
        flight_number: z.string().min(3).max(10).optional(),
      })
      .strict()
      .optional(),
    service_location: z
      .object({ area: z.string().min(1).max(200), address: z.string().min(1).max(500) })
      .strict()
      .optional(),
    /** true: hold the time, waiting for you to accept it. */
    hold: z.boolean().optional(),
  })
  .strict();

export type ReservationCreate = z.input<typeof ReservationCreate>;

/** POST /v1/offerings: a new offering, with NexG's standard booking terms. */
export const OfferingCreate = z
  .object({
    name: z.string().min(1).max(200),
    description: z.string().max(2000).optional(),
    /** TRANSFER, SESSION_CAPACITY, APPOINTMENT, ASSET_INTERVAL and others. */
    model: z.string().regex(/^[A-Z_]{2,40}$/),
    duration_minutes: z.number().int().min(1).max(527_040).optional(),
    price_cents: z.number().int().min(0).max(100_000_000_000),
    pricing_basis: z.enum(['per_booking', 'per_quantity', 'per_duration', 'per_night']).optional(),
    resource_ids: z.array(z.string().min(1).max(128)).min(1).max(50),
    capacity: z.number().int().min(1).max(100_000).optional(),
    capacity_unit: z.string().min(1).max(40).optional(),
    /** For a transfer or a visit: the areas you serve, such as JKIA or Westlands. */
    service_areas: z.array(z.string().min(1).max(200)).max(100).optional(),
    transport_included: z.boolean().optional(),
    with_driver: z.boolean().optional(),
    /** For a transfer or a visit: minutes kept free after each one to travel back. Default 0. */
    travel_minutes: z.number().int().min(0).max(720).optional(),
    booking_enabled: z.boolean().optional(),
    active: z.boolean().optional(),
    /** How long before it starts a booking must be made. Default 60. */
    lead_time_minutes: z.number().int().min(0).max(525_600).optional(),
    /** How far ahead it can be booked. Default 365. */
    horizon_days: z.number().int().min(1).max(3650).optional(),
  })
  .strict();

export type OfferingCreate = z.infer<typeof OfferingCreate>;

/** POST /v1/resources: a new vehicle, room, guide or pool of places. */
export const ResourceCreate = z
  .object({
    name: z.string().min(1).max(200),
    kind: z.enum(['staff', 'asset', 'vehicle', 'room', 'space', 'equipment', 'capacity_pool']),
    quantity: z.number().int().min(1).max(100_000),
    /** Working days (0 is Sunday) and hours, in Nairobi time: { days: [1,2,3,4,5], start: '06:00', end: '22:00' }. */
    schedule: z
      .object({
        days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
        start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      })
      .strict(),
    capacity_mode: z.enum(['per-reservation', 'per-guest']).optional(),
    capacity_unit: z.string().min(1).max(40).optional(),
    party_capacity: z.number().int().min(1).max(1000).optional(),
    active: z.boolean().optional(),
  })
  .strict();

export type ResourceCreate = z.infer<typeof ResourceCreate>;

/** POST /v1/test/reservations: a sandbox reservation, made with a test key. */
export const TestReservationRequest = z
  .object({
    kind: z.enum(['reservation', 'request']).optional(),
    offering_name: z.string().min(1).max(200).optional(),
    /** For example TRANSFER (the default), TOUR or APPOINTMENT. */
    offering_model: z
      .string()
      .regex(/^[A-Z_]{2,40}$/)
      .optional(),
    starts_at: z.string().datetime({ offset: true }).optional(),
    ends_at: z.string().datetime({ offset: true }).optional(),
    quantity: z.number().int().min(1).max(1000).optional(),
    guest_name: z.string().min(1).max(120).optional(),
    trip: ApiReservationTrip.partial().optional(),
    notes: z.string().max(2000).optional(),
    /** Above 0, the test reservation waits for payment, as a customer booking does. */
    total_cents: z.number().int().min(0).max(100_000_000_000).optional(),
  })
  .strict();

export type TestReservationRequest = z.infer<typeof TestReservationRequest>;

/** POST /v1/test/reservations/{id}/status. */
export const TestReservationMove = z
  .object({ status: z.enum(['confirmed', 'in_progress', 'completed', 'cancelled']) })
  .strict();

export type TestReservationMove = z.infer<typeof TestReservationMove>;

/**
 * The query `GET /v1/reservations` accepts. Reservations come oldest change
 * first, so a system can keep the last `updated_at` it saw and ask for what
 * changed after it.
 */
export const ReservationListRequest = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(25),
    cursor: z.string().min(1).max(300).optional(),
    /** Only reservations changed after this time. */
    updated_after: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

export type ReservationListRequest = z.infer<typeof ReservationListRequest>;

/**
 * An event NexG posts to a merchant's webhook endpoint.
 *
 * The body is signed: `NexG-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256
 * of "<t>.<raw body>">`, keyed with the endpoint's signing secret. The same
 * event id is sent on every retry.
 */
export const WebhookEventType = z.enum([
  'booking.created',
  'booking.status_changed',
  'booking.stage_changed',
  'booking.rider_assigned',
  'reservation.created',
  'reservation.status_changed',
  'reservation.updated',
  'ping',
]);
export type WebhookEventType = z.infer<typeof WebhookEventType>;

export const WebhookEvent = z
  .object({
    id: Uuid,
    type: WebhookEventType,
    api_version: z.literal('v1'),
    environment: z.enum(['live', 'test']),
    created_at: z.string(),
    data: z
      .object({
        /** The booking as `GET /v1/orders/{id}` returns it, at this event. */
        booking: ApiOrder.optional(),
        /** reservation.* only: the reservation's summary at this event. */
        reservation: ApiReservationSummary.optional(),
        /** booking.status_changed and reservation.status_changed only. */
        previous_status: BookingStatus.optional(),
        /** booking.status_changed and booking.stage_changed. */
        previous_stage: z.string().optional(),
        /** booking.rider_assigned only: when the rider took the job. */
        assigned_at: z.string().optional(),
        /** ping only. */
        endpoint_id: Uuid.optional(),
        message: z.string().optional(),
      })
      .strict(),
  })
  .strict();

export type WebhookEvent = z.infer<typeof WebhookEvent>;
