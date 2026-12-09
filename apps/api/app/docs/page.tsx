import { ArrowDown, ArrowRight } from 'lucide-react';

import { DocPage } from '@/components/docs/doc-page';
import { A, C, Callout, H2, List, P, Strong } from '@/components/docs/prose';
import { pageMetadata } from '@/lib/reference/navigation';

export const metadata = pageMetadata('/docs');

const AUDIENCES = [
  {
    name: 'Businesses on NexG',
    today:
      'Run your NexG orders and bookings from your own till, POS, ERP or booking system: hear about each one as it happens, take the same steps your team takes in the merchant portal, and keep prices, stock and availability in step. One guide for each kind of business.',
    href: '/docs/merchants',
    link: 'Find the guide for your business',
  },
  {
    name: 'Partners and developers',
    today:
      'Build on NexG’s public data: live merchants and catalogues, delivery zones, delivery checks with an ETA and a fee, upcoming experiences and bookable services. Public reads work without a key. A developer building for a business works with the key its owner issues.',
    href: '/docs/quickstart',
    link: 'Quickstart',
  },
  {
    name: 'Hotels, tours and stays',
    today:
      'Book NexG airport transfers, couriers and venues for your guests from your own system, priced by NexG and charged to your account, and follow each one as it goes.',
    href: '/docs/guides/book-services',
    link: 'Book NexG riders and rides',
  },
  {
    name: 'Banks and payment providers',
    today:
      'Collect payments at checkout through the bank collection contract, with signed webhooks, tested end to end against the NexG Sandbox Bank. The first live bank connection follows once NexG Finance has approved limits and reconciliation.',
    href: '/docs/bank-transfers',
    link: 'Bank collections',
  },
];

function FlowNode({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="border-border bg-surface shadow-card rounded-lg border px-4 py-3">
      <p className="text-ink text-sm font-bold">{title}</p>
      <p className="text-muted mt-0.5 text-xs leading-5">{detail}</p>
    </div>
  );
}

/** An arrow between two nodes. Monospace only when the label is a request. */
function FlowArrow({ label, code = false }: { label: string; code?: boolean }) {
  return (
    <div className="text-muted flex items-center justify-center gap-1.5 py-1 md:flex-col md:px-1 md:py-0">
      <ArrowDown className="h-4 w-4 md:hidden" aria-hidden="true" />
      <ArrowRight className="hidden h-4 w-4 md:block" aria-hidden="true" />
      <span
        className={
          code
            ? 'text-center font-mono text-xs font-semibold leading-4'
            : 'text-center text-xs font-semibold leading-4'
        }
      >
        {label}
      </span>
    </div>
  );
}

export default function IntroductionPage() {
  return (
    <DocPage
      href="/docs"
      toc={[
        { id: 'what-it-does', label: 'What the API does' },
        { id: 'path', label: 'From your merchant portal to live' },
        { id: 'how-it-fits', label: 'How it fits together' },
        { id: 'who-its-for', label: 'Who it is for' },
        { id: 'getting-started', label: 'Getting started' },
        { id: 'not-yet', label: 'Not available yet' },
      ]}
    >
      <H2 id="what-it-does">What the API does</H2>
      <P>
        NexG is a concierge delivery and booking platform for Kenya. The API connects a business on
        NexG to its own systems, so it can run its NexG orders and bookings from the tools it
        already uses. It is JSON over HTTPS, from <C>https://api.nexgapp.com/v1</C>, and it serves
        every category and subcategory on NexG.
      </P>
      <List>
        <li>
          <Strong>Hear about every order and booking</Strong> as it happens, through signed events
          at your own webhook endpoint, with what was bought, line by line, and the branch.
        </li>
        <li>
          <Strong>Run them</Strong> with the merchant portal’s own steps and rules: start, mark
          ready or decline an order; accept, price, move, start, complete or cancel a booking; check
          a customer in; take the next step of a tour, laundry, freight or service job.
        </li>
        <li>
          <Strong>Keep your catalogue in step</Strong>: prices and what is sold out from your own
          till or ERP, up to 100 items a call, and your booking offerings, staff, rooms, vehicles
          and times.
        </li>
        <li>
          <Strong>Book NexG services</Strong> for your customers: couriers, airport and city
          transfers, venues.
        </li>
        <li>
          <Strong>Read</Strong> NexG’s public data, and <Strong>check a delivery</Strong> before you
          offer it, with no key needed to start.
        </li>
        <li>
          <Strong>Practise</Strong> in the sandbox with a test key, without touching real orders,
          bookings or money.
        </li>
      </List>

      <H2 id="path">From your merchant portal to live</H2>
      <P>
        The API always acts for one business that is already on NexG, with its own merchant portal.
        There is no separate sign-up for the API: the business joins NexG first, then connects its
        systems.
      </P>
      <List ordered>
        <li>Your business is on NexG, with its merchant portal set up.</li>
        <li>The owner issues a test key in the developer console.</li>
        <li>
          Your developer builds with the guide for your business and practises in the sandbox.
        </li>
        <li>The owner asks NexG to go live from the merchant portal.</li>
        <li>NexG confirms, and the owner issues a live key that can make changes.</li>
      </List>
      <P>
        Reading your orders and updating your catalogue need no confirmation. See{' '}
        <A href="/docs/going-live">From your merchant portal to live</A>.
      </P>

      <H2 id="how-it-fits">How it fits together</H2>
      <P>
        NexG keeps one record of every merchant, item, order and booking. The website, the merchant
        portal and this API all read and change that same record, under the same rules, so your
        system, your team in the portal and your customers never see different things.
      </P>
      <figure className="mt-6">
        <div className="grid items-center gap-1 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1fr)]">
          <FlowNode title="Your system" detail="Till, POS, ERP, booking system, website" />
          <FlowArrow label="/v1/…" code />
          <FlowNode title="NexG API" detail="api.nexgapp.com · keys, scopes, limits" />
          <FlowArrow label="one record" />
          <FlowNode title="NexG" detail="nexgapp.com and your merchant portal" />
        </div>
        <div className="mt-1 grid items-center gap-1 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1fr)]">
          <FlowNode title="A customer" detail="Orders or books on NexG" />
          <FlowArrow label="at once" />
          <FlowNode title="NexG" detail="Signs every event it sends" />
          <FlowArrow label="signed POST" />
          <FlowNode title="Your endpoint" detail="Checks the signature, answers 2xx" />
        </div>
        <figcaption className="text-muted-light mt-3 text-xs">
          Your system calls the API. NexG calls your webhook endpoint as things change. Both meet in
          the same record.
        </figcaption>
      </figure>

      <H2 id="who-its-for">Who it is for</H2>
      <div className="divide-border border-border mt-6 divide-y border-y">
        {AUDIENCES.map((audience) => (
          <div
            key={audience.name}
            className="grid gap-x-8 gap-y-2 py-5 md:grid-cols-[11rem_minmax(0,1fr)]"
          >
            <h3 className="text-ink text-base font-extrabold">{audience.name}</h3>
            <div className="min-w-0">
              <p className="text-muted text-sm leading-6">{audience.today}</p>
              <p className="mt-2 text-sm">
                <A href={audience.href}>{audience.link}</A>
              </p>
            </div>
          </div>
        ))}
      </div>

      <H2 id="getting-started">Getting started</H2>
      <List ordered>
        <li>
          <A href="/docs/merchants">Find the guide for your business</A>: shops and restaurants,
          appointments and classes, quotes and transfers, rentals, or specialist workflows.
        </li>
        <li>
          Make a request without a key: <C>curl https://api.nexgapp.com/v1/zones</C>. The{' '}
          <A href="/docs/quickstart">quickstart</A> walks through it.
        </li>
        <li>
          The business owner signs in to the <A href="/developers">developer console</A> with their
          NexG account and issues a test key. It is shown once.
        </li>
        <li>
          Read <A href="/docs/auth">Authentication</A>, <A href="/docs/events">Events</A>,{' '}
          <A href="/docs/errors">Errors</A> and <A href="/docs/idempotency">Retries</A>, then build
          against the <A href="/docs/reference">API reference</A>.
        </li>
        <li>
          Writing TypeScript? Install the <A href="/docs/client-library">client library</A>. Prefer
          other tools? Download the <A href="/openapi.json">OpenAPI spec</A> for code generators and
          API clients, or the <A href="/postman.json">Postman collection</A> and set its{' '}
          <C>apiKey</C> variable to a test key.
        </li>
      </List>

      <H2 id="not-yet">Not available yet</H2>
      <P>
        Each is marked wherever it matters in these docs. Do not build against them until the{' '}
        <A href="/docs/changelog">changelog</A> says they are live.
      </P>
      <List>
        <li>
          Practising order steps, priced acceptance and workflow steps in the sandbox. Test keys
          practise reservations, catalogue changes and booking NexG services today.
        </li>
        <li>
          For chains: orders sent to the nearest branch (other branches’ stock is kept until then),
          branch prices, and webhooks for one branch.
        </li>
        <li>Sending product photos and versions (sizes, colours) through the API.</li>
        <li>Adding ticket types and setting rental terms through the API.</li>
        <li>Paying for a NexG service booked through the API by M-Pesa or card.</li>
        <li>OAuth sign-in for third-party apps. Use API keys.</li>
      </List>
      <Callout tone="note" title="Exploring safely">
        <p>
          Reading is always safe. Everything that changes an order or booking needs a key with{' '}
          <Strong>Make changes</Strong>; with a test key it happens in the sandbox, and a live one
          is issued only after NexG confirms your connection. Orders, bookings and their steps are
          safe to retry: see <A href="/docs/idempotency">Retries</A>.
        </p>
      </Callout>
    </DocPage>
  );
}
