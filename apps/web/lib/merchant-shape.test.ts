import { describe, expect, it } from 'vitest';

import { EVERYTHING, merchantShape, navAllowed, type ShapeInput } from './merchant-shape';

const base: ShapeInput = {
  subcategory: null,
  items: [],
  engineOn: true,
  openOrders: 0,
  oldBoardOpen: false,
};

describe('the merchant menu follows what the business does', () => {
  it('a cart shop gets Orders, not Calendar or the old board', () => {
    const shape = merchantShape({
      ...base,
      subcategory: 'fresh_produce',
      items: [{ kind: 'buy', price_kes: 120 }],
    });
    expect(shape).toEqual({ orders: true, calendar: false, bookings: false });
    expect(navAllowed('/merchant/calendar', shape)).toBe(false);
    expect(navAllowed('/merchant/bookings', shape)).toBe(false);
  });

  it('a business booked through the engine gets Calendar, not Orders', () => {
    const shape = merchantShape({
      ...base,
      subcategory: 'swedish_massage',
      items: [{ kind: 'appointment', price_kes: 3000, booking_offering_id: 'off-1' }],
    });
    expect(shape).toEqual({ orders: false, calendar: true, bookings: false });
  });

  it('a restaurant with tables to book gets both Orders and Calendar', () => {
    const shape = merchantShape({
      ...base,
      subcategory: 'fine_dining',
      items: [
        { kind: 'buy', price_kes: 1500 },
        { kind: 'table', price_kes: null, booking_offering_id: 'off-table' },
      ],
    });
    expect(shape).toEqual({ orders: true, calendar: true, bookings: false });
  });

  it('with nothing listed, the engine profile for the subcategory decides', () => {
    expect(merchantShape({ ...base, subcategory: 'airport_pickup' })).toEqual({
      orders: false,
      calendar: true,
      bookings: false,
    });
    expect(merchantShape({ ...base, subcategory: 'prescription_otc_medication' }).orders).toBe(
      true,
    );
  });

  it('keeps the old board while the engine is off, or while old bookings are open', () => {
    const off = merchantShape({ ...base, engineOn: false, subcategory: 'swedish_massage' });
    expect(off).toEqual({ orders: false, calendar: false, bookings: true });
    const open = merchantShape({
      ...base,
      subcategory: 'swedish_massage',
      oldBoardOpen: true,
    });
    expect(open.bookings).toBe(true);
    expect(open.calendar).toBe(true);
  });

  it('never hides open orders, and shows everything when nothing tells', () => {
    expect(merchantShape({ ...base, subcategory: 'swedish_massage', openOrders: 2 }).orders).toBe(
      true,
    );
    expect(merchantShape({ ...base })).toEqual(EVERYTHING);
  });
});
