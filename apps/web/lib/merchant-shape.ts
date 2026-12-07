import { getBookingProfile } from '@nexg/booking-config/profiles';

/**
 * What a business does, so its portal menu shows only what it uses (gap 6, 3
 * Dec 2026; owner's rule, 11 Nov 2026: decide by what the merchant lists, not
 * only the category).
 *
 * - Orders: a business that sells through the cart (priced products).
 * - Calendar: a business booked through the booking engine, once the engine is
 *   on for it (bookings, requests and quotes all live there).
 * - Bookings: NexG's old booking board, only while the engine is off for a
 *   booking business, or while old bookings on it are still open.
 *
 * What is listed wins; while nothing is listed, the engine's own profile for
 * the business's subcategory decides (ORDER means a cart shop). A page that
 * has something open in it is never hidden, and a business whose shape cannot
 * be told sees everything.
 */

/** Catalogue kinds that are booked or quoted, not bought (catalogue_item_kind, 20270116000100). */
const BOOKED_KINDS = new Set([
  'ticket',
  'seats',
  'appointment',
  'table',
  'trip',
  'rental',
  'service',
  'transfer',
  'request',
  'pass',
]);

export interface ShapeInput {
  subcategory: string | null;
  /** The kind, price and engine link of each catalogue item (an empty list is "nothing listed"). */
  items: { kind: string | null; price_kes: number | null; booking_offering_id?: string | null }[];
  engineOn: boolean;
  openOrders: number;
  /** Bookings still open on the old board (pending, confirmed or blocked, not yet ended). */
  oldBoardOpen: boolean;
}

export interface MerchantShape {
  orders: boolean;
  calendar: boolean;
  bookings: boolean;
}

export const EVERYTHING: MerchantShape = { orders: true, calendar: true, bookings: true };

export function merchantShape(input: ShapeInput): MerchantShape {
  const profile = input.subcategory ? getBookingProfile(input.subcategory) : undefined;
  const listed = input.items.length > 0;
  const buys = input.items.some(
    (i) => (i.kind ?? 'buy') === 'buy' && !i.booking_offering_id && (i.price_kes ?? 0) > 0,
  );
  const booked = input.items.some((i) => BOOKED_KINDS.has(i.kind ?? '') || !!i.booking_offering_id);
  const profileBooks = profile ? profile.defaultModelId !== 'ORDER' : undefined;

  let orders = listed ? buys : profile ? !profileBooks : false;
  const bookingBusiness = listed ? booked || (!buys && !!profileBooks) : !!profileBooks;
  if (input.openOrders > 0) orders = true;
  if (!orders && !bookingBusiness && !input.oldBoardOpen) return EVERYTHING;
  return {
    orders,
    calendar: input.engineOn && bookingBusiness,
    bookings: input.oldBoardOpen || (!input.engineOn && bookingBusiness),
  };
}

/** Whether a menu link stays for this shape. */
export function navAllowed(href: string, shape: MerchantShape): boolean {
  if (href === '/merchant/orders') return shape.orders;
  if (href === '/merchant/calendar') return shape.calendar;
  if (href === '/merchant/bookings') return shape.bookings;
  return true;
}
