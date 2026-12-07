import { describe, expect, it } from 'vitest';

import { BUSINESS_KINDS, kindCounts, listedCategories } from '../lib/reference/business-kinds';
import { DOCS_NAV } from '../lib/reference/navigation';

/*
 * Every subcategory a business can choose in the merchant portal has an API
 * guide. A new booking model with no guide fails here, so the docs are
 * written in the same change that lists it.
 */
describe('every kind of business has its guide', () => {
  const categories = listedCategories();
  const subcategories = categories.flatMap((category) => category.subcategories);

  it('lists every category and subcategory of the merchant portal', () => {
    expect(categories.length).toBeGreaterThanOrEqual(20);
    expect(subcategories.length).toBeGreaterThanOrEqual(200);
  });

  it('gives every subcategory a guide', () => {
    const orphans = subcategories
      .filter((sub) => !sub.kind)
      .map((sub) => `${sub.id} (${sub.model})`);
    expect(orphans).toEqual([]);
  });

  it('counts every subcategory once', () => {
    const counts = kindCounts();
    expect(Object.values(counts).reduce((sum, n) => sum + n, 0)).toBe(subcategories.length);
    for (const kind of BUSINESS_KINDS) expect(counts[kind.id], kind.id).toBeGreaterThan(0);
  });

  it('has a page in the navigation for every guide', () => {
    const hrefs = new Set(DOCS_NAV.flatMap((section) => section.links.map((link) => link.href)));
    for (const kind of BUSINESS_KINDS) expect(hrefs.has(kind.href), kind.href).toBe(true);
  });
});
