/**
 * Ticket types as a business types them (gap 10, 3 Dec 2026): one per line,
 * "Name | price in KES | most per booking (optional)", e.g.
 *
 *   Regular | 1500
 *   VIP | 4000 | 4
 *
 * The engine needs each type's own short id; it is made from the name, kept
 * for a name already listed so existing bookings keep their type.
 */
export interface TicketTypeInput {
  id: string;
  name: string;
  priceMinor: number;
  maxPerBooking?: number;
}

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'ticket';

export function formatTicketTypes(types: TicketTypeInput[] | undefined): string {
  return (types ?? [])
    .map((t) =>
      [
        t.name,
        String(Math.round(t.priceMinor / 100)),
        t.maxPerBooking ? String(t.maxPerBooking) : '',
      ]
        .filter(Boolean)
        .join(' | '),
    )
    .join('\n');
}

/** Parses the lines; throws a plain message for a line it cannot read. */
export function parseTicketTypes(
  text: string,
  existing: TicketTypeInput[] = [],
): TicketTypeInput[] {
  const ids = new Set<string>();
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length > 20) throw new Error('List up to 20 ticket types.');
  return lines.map((line, i) => {
    const [rawName, rawPrice, rawMax] = line.split('|').map((part) => part.trim());
    const name = (rawName ?? '').slice(0, 80);
    const price = Number((rawPrice ?? '').replace(/[^\d.]/g, ''));
    if (!name || !rawPrice || !Number.isFinite(price) || price < 0)
      throw new Error(`Line ${i + 1}: write "Name | price", for example "VIP | 4000".`);
    const max = rawMax ? Number(rawMax) : undefined;
    if (max !== undefined && (!Number.isInteger(max) || max < 1 || max > 100))
      throw new Error(`Line ${i + 1}: the most per booking is a whole number from 1 to 100.`);
    const kept = existing.find((t) => t.name.toLowerCase() === name.toLowerCase());
    let id = kept?.id ?? slug(name);
    for (let n = 2; ids.has(id); n++) id = `${slug(name)}-${n}`;
    ids.add(id);
    return {
      id,
      name,
      priceMinor: Math.round(price * 100),
      ...(max ? { maxPerBooking: max } : {}),
    };
  });
}
