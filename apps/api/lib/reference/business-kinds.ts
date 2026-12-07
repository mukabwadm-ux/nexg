import { getBookingProfile } from '@nexg/booking-config/profiles';
import { LISTED_CATEGORIES } from '@nexg/booking-config/variants';

/**
 * Every kind of business on NexG, and the guide that serves it.
 *
 * A business's subcategory decides how its customers buy: from a cart, by
 * booking a time, by asking for a price, by renting, or through a specialist
 * workflow (a tour, laundry, made to order, a membership, freight, a service
 * job). Each of those runs through the API the same way for every
 * subcategory that uses it, so the docs have one guide per kind rather than
 * one per subcategory.
 *
 * The list of categories and subcategories comes from the booking registry
 * the merchant portal uses (@nexg/booking-config), so a new subcategory
 * appears under the right guide the moment it is listed. A subcategory whose
 * booking model has no guide fails the tests (tests/business-kinds.test.ts).
 */

export type BusinessKindId = 'shops' | 'appointments' | 'quotes' | 'rentals' | 'specialist';

export interface BusinessKind {
  id: BusinessKindId;
  href: string;
  /** The guide's name. */
  name: string;
  /** Who it is for, in a few words. */
  short: string;
  /** One sentence: what the API does for this kind of business. */
  summary: string;
  /** The booking models (the registry's defaultModelId) this guide serves. */
  models: readonly string[];
}

export const BUSINESS_KINDS: readonly BusinessKind[] = [
  {
    id: 'shops',
    href: '/docs/guides/shops',
    name: 'Shops and restaurants',
    short: 'Food, groceries, pharmacy, drinks, fashion, electronics',
    summary:
      'Receive every customer order in your till or ERP with its lines, product codes and branch; start, mark ready or decline it; keep prices and stock in step.',
    models: ['ORDER'],
  },
  {
    id: 'appointments',
    href: '/docs/guides/appointments',
    name: 'Appointments, classes and visits',
    short: 'Salons, clinics, fitness, classes, tables, home visits',
    summary:
      'See every booking as it is made, accept or decline requests, add walk-ins and phone bookings, move, start, finish and cancel them, and check customers in by code.',
    models: ['APPOINTMENT', 'SESSION_CAPACITY', 'FIELD_VISIT', 'SPACE_RESERVATION'],
  },
  {
    id: 'quotes',
    href: '/docs/guides/quotes',
    name: 'Quotes and transfers',
    short: 'Priced on request: events, repairs, airport and city transfers',
    summary:
      'Price each request when you accept it, so the customer pays in full; give the driver and share where they are during a transfer.',
    models: ['REQUEST_QUOTE', 'TRANSFER'],
  },
  {
    id: 'rentals',
    href: '/docs/guides/rentals',
    name: 'Rentals and storage',
    short: 'Cars, equipment, venues, storage',
    summary:
      'Run each rental from request to return, with the deposit the customer paid and when it is owed back.',
    models: ['ASSET_INTERVAL', 'STORAGE'],
  },
  {
    id: 'specialist',
    href: '/docs/guides/specialist',
    name: 'Tours, laundry, made to order, memberships, freight and service jobs',
    short: 'Work that runs through its own steps',
    summary:
      'Each booking lists the steps it can take next; your system takes them one at a time, under the same rules as the merchant portal.',
    models: ['TOUR', 'LINKED_WINDOWS', 'PRODUCTION_DUE', 'ENTITLEMENT', 'FREIGHT', 'SERVICE_JOB'],
  },
];

const KIND_BY_MODEL = new Map<string, BusinessKind>(
  BUSINESS_KINDS.flatMap((kind) => kind.models.map((model) => [model, kind] as const)),
);

export function businessKind(id: BusinessKindId): BusinessKind {
  const kind = BUSINESS_KINDS.find((candidate) => candidate.id === id);
  if (!kind) throw new Error(`No business kind ${id}.`);
  return kind;
}

/** The guide for a booking model, or undefined when no guide serves it yet. */
export function kindForModel(model: string): BusinessKind | undefined {
  return KIND_BY_MODEL.get(model);
}

export interface ListedSubcategory {
  id: string;
  name: string;
  model: string;
  kind: BusinessKind | undefined;
}

export interface ListedCategory {
  id: string;
  name: string;
  subcategories: ListedSubcategory[];
}

/** Every listed category, in the merchant portal's order, each subcategory with its guide. */
export function listedCategories(): ListedCategory[] {
  return LISTED_CATEGORIES.map((category) => ({
    id: category.id,
    name: category.name,
    subcategories: category.subcategoryIds.map((id) => {
      const profile = getBookingProfile(id);
      const model = profile?.defaultModelId ?? 'UNKNOWN';
      return { id, name: profile?.name ?? id, model, kind: kindForModel(model) };
    }),
  }));
}

/** How many subcategories each guide serves. */
export function kindCounts(): Record<BusinessKindId, number> {
  const counts: Record<BusinessKindId, number> = {
    shops: 0,
    appointments: 0,
    quotes: 0,
    rentals: 0,
    specialist: 0,
  };
  for (const category of listedCategories()) {
    for (const sub of category.subcategories) if (sub.kind) counts[sub.kind.id] += 1;
  }
  return counts;
}
