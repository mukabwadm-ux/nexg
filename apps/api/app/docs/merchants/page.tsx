import Link from 'next/link';

import { DocPage } from '@/components/docs/doc-page';
import { A, Callout, H2, P, Strong } from '@/components/docs/prose';
import { BUSINESS_KINDS, kindCounts, listedCategories } from '@/lib/reference/business-kinds';
import { pageMetadata } from '@/lib/reference/navigation';

export const metadata = pageMetadata('/docs/merchants');

export default function FindYourGuidePage() {
  const counts = kindCounts();
  const categories = listedCategories();
  const total = categories.reduce((sum, category) => sum + category.subcategories.length, 0);

  return (
    <DocPage
      href="/docs/merchants"
      toc={[
        { id: 'guides', label: 'The guides' },
        { id: 'every-business', label: 'For every business' },
        { id: 'by-category', label: 'Your category' },
      ]}
    >
      <P>
        Every business on NexG has a category and a subcategory, chosen when it joined. The
        subcategory decides how customers buy from you (from a cart, by booking a time, by asking
        for a price, by renting, or through steps of its own) and so which guide is yours. The{' '}
        {total} subcategories on NexG today fit five guides.
      </P>
      <P>
        Not sure of your subcategory? It is on your business profile in the merchant portal. Not on
        NexG yet? <A href="/docs/going-live">Start with your merchant portal</A>.
      </P>

      <H2 id="guides">The guides</H2>
      <ul className="mt-6 grid gap-3 sm:grid-cols-2">
        {BUSINESS_KINDS.map((kind) => (
          <li key={kind.id}>
            <Link
              href={kind.href}
              className="border-border bg-surface hover:border-ink/30 flex h-full flex-col gap-2 rounded-lg border p-4 transition-colors duration-150"
            >
              <span className="text-ink text-[0.9375rem] font-semibold">{kind.name}</span>
              <span className="text-muted text-sm leading-6">{kind.summary}</span>
              <span className="text-muted-light mt-auto text-xs">
                {kind.short} · {counts[kind.id]} subcategories
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <H2 id="every-business">For every business</H2>
      <P>
        Whatever your guide, any business can also{' '}
        <A href="/docs/guides/book-services">book NexG riders, couriers and transfers</A> for its
        customers from its own system, and every business gets <A href="/docs/events">events</A> at
        its own webhook endpoint as orders and bookings change.
      </P>

      <H2 id="by-category">Your category</H2>
      <P>
        Every category and subcategory on NexG, with its guide. This list comes from the same
        registry as the merchant portal, so it is always current.
      </P>
      <div className="mt-6 space-y-6">
        {categories.map((category) => (
          <section key={category.id} aria-labelledby={`category-${category.id}`}>
            <h3
              id={`category-${category.id}`}
              className="text-ink scroll-mt-24 text-[0.9375rem] font-semibold"
            >
              {category.name}
            </h3>
            <ul className="border-border bg-surface divide-border mt-2 divide-y rounded-lg border">
              {category.subcategories.map((sub) => (
                <li
                  key={sub.id}
                  className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-2 text-sm"
                >
                  <span className="text-ink">{sub.name}</span>
                  {sub.kind ? (
                    <Link
                      href={sub.kind.href}
                      className="text-muted hover:text-ink underline-offset-4 hover:underline"
                    >
                      {sub.kind.name}
                    </Link>
                  ) : (
                    <span className="text-muted-light">Ask NexG support</span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <Callout tone="note" title="Orders and bookings in one business?">
        <p>
          If your business has both a catalogue that customers order from and offerings they book,
          read both guides. One key serves both: orders under <Strong>Orders</Strong>, bookings
          under <Strong>Reservations</Strong>.
        </p>
      </Callout>
    </DocPage>
  );
}
