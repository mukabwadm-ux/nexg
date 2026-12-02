/**
 * What a business sells, so its portal menu shows only what it uses (owner's
 * rule, 11 Nov 2026: decide by what the merchant lists, not only the
 * category). A cart shop gets Orders, a business people book gets Bookings and
 * Calendar, and either gets Requests (quotes) when it has some or prices
 * things on request.
 *
 * What is listed wins. The category only decides while nothing is listed yet.
 * Anything already in a list (an open order, a booking, a request) keeps its
 * page, and a business whose shape cannot be told sees everything.
 */

/** Categories sold through the cart (checkout model, 11 Nov 2026). */
const CART_CATEGORIES = new Set([
  'restaurants_food',
  'restaurant',
  'groceries_essentials',
  'supermarket',
  'pharmacy',
  'alcohol_beverages',
  'bar_liquor',
  'fashion_apparel',
  'beauty_fashion',
  'marketplace',
  'tech_electronics',
  'flowers_gifts',
  'florist',
  'gift_shop',
  'pets',
  'laundry_cleaning',
  'laundry',
  'adults_only',
  'games_sports',
  'beauty',
]);

/** Categories that are booked or quoted, not bought. */
const BOOKING_CATEGORIES = new Set([
  'airport_transfers',
  'experiences',
  'travel_tours',
  'vehicle_rentals',
  'vehicle_services',
  'wellness',
  'health',
  'flights',
  'premium_services',
  'concierge_services',
  'financial_services',
  'movers_relocation',
  'logistics_shipping',
  'beauty',
  'games_sports',
  'pets',
  'adults_only',
]);

/** Catalogue kinds that are booked (catalogue_item_kind, 20270116000100). */
const BOOKED_KINDS = new Set([
  'ticket',
  'seats',
  'appointment',
  'table',
  'trip',
  'rental',
  'service',
]);
const QUOTED_KINDS = new Set(['transfer', 'request', 'pass']);

export interface ShapeInput {
  category: string | null;
  /** The kind and price of each catalogue item (any number; an empty list is "nothing listed"). */
  items: { kind: string | null; price_kes: number | null }[];
  activeResources: number;
  openOrders: number;
  upcomingBookings: number;
  openRequests: number;
}

export interface MerchantShape {
  orders: boolean;
  bookings: boolean;
  requests: boolean;
}

export const EVERYTHING: MerchantShape = { orders: true, bookings: true, requests: true };

export function merchantShape(input: ShapeInput): MerchantShape {
  const category = (input.category ?? '').split('/')[0] ?? '';
  const listed = input.items.length > 0;
  const buys = input.items.some(
    (i) => (i.kind ?? 'buy') === 'buy' && i.price_kes != null && i.price_kes > 0,
  );
  const booked = input.items.some((i) => BOOKED_KINDS.has(i.kind ?? ''));
  const quoted = input.items.some(
    (i) => QUOTED_KINDS.has(i.kind ?? '') || i.price_kes == null || i.price_kes <= 0,
  );

  let orders = listed ? buys : CART_CATEGORIES.has(category);
  let bookings = listed ? booked || input.activeResources > 0 : BOOKING_CATEGORIES.has(category);
  if (input.activeResources > 0) bookings = true;
  if (input.openOrders > 0) orders = true;
  if (input.upcomingBookings > 0) bookings = true;
  /* Nothing tells: show everything rather than hide a page they need. */
  if (!orders && !bookings) return EVERYTHING;
  const requests = bookings || quoted || input.openRequests > 0;
  return { orders, bookings, requests };
}

/** Whether a menu link stays for this shape. */
export function navAllowed(href: string, shape: MerchantShape): boolean {
  if (href === '/merchant/orders') return shape.orders;
  if (href === '/merchant/bookings' || href === '/merchant/calendar') return shape.bookings;
  if (href === '/merchant/quotes') return shape.requests;
  return true;
}

type Db = {
  from: (table: string) => {
    select: (
      columns: string,
      options?: { count?: 'exact'; head?: boolean },
    ) => {
      eq: (column: string, value: unknown) => QueryLike;
    };
  };
};
interface QueryLike extends PromiseLike<{ data: unknown; count?: number | null; error: unknown }> {
  eq: (column: string, value: unknown) => QueryLike;
  in: (column: string, values: unknown[]) => QueryLike;
  gt: (column: string, value: unknown) => QueryLike;
  limit: (n: number) => QueryLike;
}

/** Reads what the business lists, through row security, and decides its shape. Never throws. */
export async function loadMerchantShape(
  client: unknown,
  merchantId: string,
  openOrders: number,
): Promise<MerchantShape & { openRequests: number }> {
  const db = client as Db;
  try {
    const [merchant, items, resources, bookings, requests] = await Promise.all([
      db.from('merchant').select('category, category_key').eq('id', merchantId).limit(1),
      db.from('catalogue_item').select('kind, price_kes').eq('merchant_id', merchantId).limit(1000),
      db
        .from('bookable_resource')
        .select('id', { count: 'exact', head: true })
        .eq('merchant_id', merchantId)
        .eq('active', true),
      db
        .from('booking')
        .select('id', { count: 'exact', head: true })
        .eq('merchant_id', merchantId)
        .in('status', ['pending', 'confirmed'])
        .gt('ends_at', new Date().toISOString()),
      db
        .from('quote_request')
        .select('id', { count: 'exact', head: true })
        .eq('merchant_id', merchantId)
        .in('status', ['requested', 'quoted', 'accepted', 'paid']),
    ]);
    if (merchant.error || items.error) return { ...EVERYTHING, openRequests: 0 };
    const row = ((merchant.data as { category: string | null; category_key: string | null }[]) ??
      [])[0];
    const openRequests = requests.error ? 0 : (requests.count ?? 0);
    const shape = merchantShape({
      category: row?.category_key ?? row?.category ?? null,
      items: (items.data as ShapeInput['items']) ?? [],
      activeResources: resources.count ?? 0,
      openOrders,
      upcomingBookings: bookings.count ?? 0,
      /* A request table not there yet (before 20270385000100) counts as none. */
      openRequests,
    });
    return { ...shape, openRequests };
  } catch {
    return { ...EVERYTHING, openRequests: 0 };
  }
}
