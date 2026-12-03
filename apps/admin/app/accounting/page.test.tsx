import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';

import AccountingPage from './page';

vi.mock('@/components/console-shell', () => ({
  ConsoleShell: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
const grant = vi.hoisted(() => ({ level: 'full' }));
vi.mock('@/lib/staff', () => ({ requireStaff: async () => ({ accountingAccess: grant.level }) }));
const books = vi.hoisted(() => ({
  status: { waiting: 0, oldest_waiting_at: null, delivered: 54, last_delivered_at: null } as {
    waiting: number;
    oldest_waiting_at: string | null;
    delivered: number;
    last_delivered_at: string | null;
  } | null,
}));
vi.mock('@/lib/books-feed', () => ({ booksFeedStatus: async () => books.status }));

it('says whether Finance has reached the books', async () => {
  const html = renderToStaticMarkup(await AccountingPage({}));
  expect(html).toContain('All 54 Finance entries in the books');
});

it('says when Finance entries have stopped reaching the books', async () => {
  books.status = {
    waiting: 3,
    oldest_waiting_at: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
    delivered: 54,
    last_delivered_at: null,
  };
  try {
    const html = renderToStaticMarkup(await AccountingPage({}));
    expect(html).toContain('3 Finance entries waiting for the books since');
  } finally {
    books.status = { waiting: 0, oldest_waiting_at: null, delivered: 54, last_delivered_at: null };
  }
});

it('opens the company books without an example link', async () => {
  const html = renderToStaticMarkup(await AccountingPage({}));
  expect(html).toContain('src="/accounting/workspace/admin/accounting/overview"');
  expect(html).not.toContain('example');
});

it('refuses a direct Settings link when the user only has company-wide view access', async () => {
  grant.level = 'view';
  try {
    await expect(AccountingPage({ searchParams: { tab: 'settings' } })).rejects.toThrow(
      'NEXT_REDIRECT',
    );
  } finally {
    grant.level = 'full';
  }
});

it('opens the separate example by explicit URL with a link back to company books', async () => {
  const html = renderToStaticMarkup(await AccountingPage({ searchParams: { example: 'orders' } }));
  expect(html).toContain('src="/accounting/example-workspace/admin/accounting/order-settlements"');
  expect(html).toContain('href="/accounting"');
  expect(html).toContain('Back to company books');
});

it.each([
  ['customers', 'customers'],
  ['vendors', 'vendors'],
  ['general-ledger', 'accounting'],
  ['reporting', 'reporting'],
  ['configurations', 'configurations'],
  ['settings', 'settings'],
  ['order-settlements', 'order-settlements'],
  ['unknown', 'overview'],
])('opens the authorized native company book for %s', async (tab, slug) => {
  const html = renderToStaticMarkup(await AccountingPage({ searchParams: { tab } }));
  expect(html).toContain('src="/accounting/workspace/admin/accounting/' + slug + '"');
  expect(html).not.toContain('/accounting/example-workspace');
});
