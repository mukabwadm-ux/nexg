import { describe, expect, it } from 'vitest';

import { EVERYTHING, merchantShape, navAllowed, type ShapeInput } from './merchant-shape';

const base: ShapeInput = {
  category: null,
  items: [],
  activeResources: 0,
  openOrders: 0,
  upcomingBookings: 0,
  openRequests: 0,
};

describe('merchantShape', () => {
  it('a cart shop gets Orders, not Bookings or Calendar', () => {
    const shape = merchantShape({
      ...base,
      category: 'restaurants_food',
      items: [{ kind: 'buy', price_kes: 500 }],
    });
    expect(shape).toEqual({ orders: true, bookings: false, requests: false });
    expect(navAllowed('/merchant/bookings', shape)).toBe(false);
    expect(navAllowed('/merchant/calendar', shape)).toBe(false);
    expect(navAllowed('/merchant/orders', shape)).toBe(true);
  });

  it('a business people book gets Bookings and Requests, not Orders', () => {
    const shape = merchantShape({
      ...base,
      category: 'wellness',
      items: [{ kind: 'appointment', price_kes: 3000 }],
      activeResources: 1,
    });
    expect(shape).toEqual({ orders: false, bookings: true, requests: true });
    expect(navAllowed('/merchant/orders', shape)).toBe(false);
  });

  it('what is listed wins over the category', () => {
    const shape = merchantShape({
      ...base,
      category: 'wellness',
      items: [{ kind: 'buy', price_kes: 800 }],
    });
    expect(shape.orders).toBe(true);
    expect(shape.bookings).toBe(false);
  });

  it('with nothing listed, the category decides', () => {
    expect(merchantShape({ ...base, category: 'airport_transfers' })).toEqual({
      orders: false,
      bookings: true,
      requests: true,
    });
    expect(merchantShape({ ...base, category: 'pharmacy' }).bookings).toBe(false);
  });

  it('an unpriced item or a transfer brings Requests to a cart shop', () => {
    expect(
      merchantShape({
        ...base,
        items: [
          { kind: 'buy', price_kes: 500 },
          { kind: 'buy', price_kes: null },
        ],
      }).requests,
    ).toBe(true);
    expect(
      merchantShape({
        ...base,
        items: [
          { kind: 'buy', price_kes: 500 },
          { kind: 'transfer', price_kes: 2000 },
        ],
      }).requests,
    ).toBe(true);
  });

  it('never hides a page that has something in it', () => {
    const shape = merchantShape({
      ...base,
      category: 'wellness',
      items: [{ kind: 'appointment', price_kes: 3000 }],
      openOrders: 2,
    });
    expect(shape.orders).toBe(true);
    expect(
      merchantShape({
        ...base,
        category: 'pharmacy',
        items: [{ kind: 'buy', price_kes: 100 }],
        upcomingBookings: 1,
      }).bookings,
    ).toBe(true);
  });

  it('shows everything when nothing tells', () => {
    expect(merchantShape({ ...base, category: 'other' })).toEqual(EVERYTHING);
  });
});
