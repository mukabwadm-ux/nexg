import { describe, expect, it } from 'vitest';

import { formatTicketTypes, parseTicketTypes } from './ticket-types';

describe('ticket types as a business types them (gap 10)', () => {
  it('reads name, price and most per booking, one per line', () => {
    expect(parseTicketTypes('Regular | 1,500\nVIP | 4000 | 4\n\n')).toEqual([
      { id: 'regular', name: 'Regular', priceMinor: 150000 },
      { id: 'vip', name: 'VIP', priceMinor: 400000, maxPerBooking: 4 },
    ]);
  });

  it('keeps the id of a type already listed, and makes repeated names unique', () => {
    const existing = [{ id: 'early-bird-2030', name: 'Early bird', priceMinor: 100000 }];
    expect(parseTicketTypes('Early bird | 900\nKids | 500\nKids | 600', existing)).toEqual([
      { id: 'early-bird-2030', name: 'Early bird', priceMinor: 90000 },
      { id: 'kids', name: 'Kids', priceMinor: 50000 },
      { id: 'kids-2', name: 'Kids', priceMinor: 60000 },
    ]);
  });

  it('says which line it cannot read', () => {
    expect(() => parseTicketTypes('Regular | 1500\nVIP')).toThrow('Line 2');
    expect(() => parseTicketTypes('VIP | 4000 | 0')).toThrow('Line 1');
  });

  it('writes them back the way they are typed', () => {
    const types = parseTicketTypes('Regular | 1500\nVIP | 4000 | 4');
    expect(formatTicketTypes(types)).toBe('Regular | 1500\nVIP | 4000 | 4');
  });
});
