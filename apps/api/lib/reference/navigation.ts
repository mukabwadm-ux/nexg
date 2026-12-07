import type { Metadata } from 'next';

import { ENDPOINT_GROUPS, endpointsInGroup } from './endpoints';
import type { EndpointStatus, HttpMethod } from './types';

/**
 * The documentation's table of contents.
 *
 * One list drives the sidebar, the mobile menu, each page's title and
 * description, and the previous/next links at the foot of every page, so
 * a page's name is written once. The reference entries are derived from
 * the endpoint registry, so a new endpoint appears in the navigation the
 * moment it is added there.
 */

export interface NavLink {
  href: string;
  /** The label in the sidebar. */
  label: string;
  /** The page's heading, when it differs from the label. */
  title?: string;
  /** One sentence: the page's lead paragraph and meta description. */
  description: string;
  method?: HttpMethod;
  status?: EndpointStatus;
  /** A live endpoint that is failing right now (its registry `warning`). */
  issue?: boolean;
}

export interface NavSection {
  label: string;
  links: NavLink[];
  /** A resource group inside the API reference, set smaller in the sidebar. */
  nested?: boolean;
}

export const GUIDE_SECTIONS: NavSection[] = [
  {
    label: 'Get started',
    links: [
      {
        href: '/docs',
        label: 'Introduction',
        title: 'The NexG API',
        description:
          'Connect your till, ERP or booking system to NexG: what it can do for every kind of business, and the path from your merchant portal to live.',
      },
      {
        href: '/docs/going-live',
        label: 'From portal to live',
        title: 'From your merchant portal to live',
        description:
          'Every connection starts from a business’s NexG merchant portal: add your developer, build with test keys, ask NexG to go live, and NexG confirms.',
      },
      {
        href: '/docs/quickstart',
        label: 'Quickstart',
        description:
          'Make your first request in a minute, then get a key and read your own merchant’s orders.',
      },
      {
        href: '/docs/client-library',
        label: 'Client library',
        title: 'TypeScript client library',
        description:
          '@nexg-org/api-client on npm: a typed method for every endpoint, safe retries and idempotency keys, and the order-event signature check.',
      },
    ],
  },
  {
    label: 'Your business',
    links: [
      {
        href: '/docs/merchants',
        label: 'Find your guide',
        title: 'Find the guide for your business',
        description:
          'Every category and subcategory on NexG, and the guide that shows how your kind of business connects.',
      },
      {
        href: '/docs/guides/shops',
        label: 'Shops and restaurants',
        description:
          'Customer orders into your till or ERP with their lines, product codes and branch; start, ready and decline them; keep prices and stock in step.',
      },
      {
        href: '/docs/guides/appointments',
        label: 'Appointments and classes',
        title: 'Appointments, classes and visits',
        description:
          'Bookings for a time: see them as they are made, accept, add, move, start, finish, cancel and check customers in.',
      },
      {
        href: '/docs/guides/quotes',
        label: 'Quotes and transfers',
        description:
          'Requests priced by the business: accept with the final price, then the customer pays in full; drivers for transfers.',
      },
      {
        href: '/docs/guides/rentals',
        label: 'Rentals and storage',
        description: 'From request to return, with the deposit and when it is owed back.',
      },
      {
        href: '/docs/guides/specialist',
        label: 'Specialist workflows',
        title: 'Tours, laundry, made to order, memberships, freight and service jobs',
        description:
          'Work that runs through its own steps: read the next steps on each booking and take them from your system.',
      },
      {
        href: '/docs/guides/book-services',
        label: 'Book NexG riders and rides',
        title: 'Book NexG riders, couriers and transfers',
        description:
          'Any business, hotels included: check a delivery, book a courier or an airport transfer on your account, and follow the rider.',
      },
    ],
  },
  {
    label: 'How it works',
    links: [
      {
        href: '/docs/auth',
        label: 'Authentication',
        description: 'API keys, the scopes they carry, how to send them and how to keep them safe.',
      },
      {
        href: '/docs/environments',
        label: 'Environments',
        title: 'Environments and base URLs',
        description:
          'Where the API lives, what sandbox means at NexG today, and how a connection moves from sandbox to live.',
      },
      {
        href: '/docs/requests',
        label: 'Requests and responses',
        description:
          'The JSON envelope every response shares, pagination, money, times, caching and versions.',
      },
      {
        href: '/docs/errors',
        label: 'Errors',
        description: 'How errors are shaped, every code the API sends, and what to do about each.',
      },
      {
        href: '/docs/rate-limits',
        label: 'Rate limits',
        description:
          'How the token bucket works, what each request costs, and how to handle a 429.',
      },
      {
        href: '/docs/idempotency',
        label: 'Retries and idempotency',
        description:
          'Which requests are safe to retry, and how idempotency keys stop a retry from doing something twice.',
      },
    ],
  },
  {
    label: 'Integrate',
    links: [
      {
        href: '/docs/events',
        label: 'Events',
        title: 'Events: NexG calls you',
        description:
          'Signed events NexG posts to your server as orders and bookings are created and change: adding an endpoint, verifying, answering and retries.',
      },
      {
        href: '/docs/webhooks',
        label: 'Webhooks',
        title: 'Webhooks: calling back to NexG',
        description:
          'How a partner sends signed events to NexG, how signatures are checked, and how retries and duplicates are handled.',
      },
      {
        href: '/docs/connecting-systems',
        label: 'Connecting your systems',
        description:
          'How a POS, ERP, booking or inventory system connects to NexG, how data moves each way, and how NexG shows your data on nexgapp.com.',
      },
      {
        href: '/docs/bank-transfers',
        label: 'For banks',
        title: 'Bank collections',
        description:
          'The API a bank provides, the signed events NexG receives, and the NexG Sandbox Bank for testing.',
      },
    ],
  },
];

const REFERENCE_OVERVIEW: NavLink = {
  href: '/docs/reference',
  label: 'Overview',
  title: 'API reference',
  description:
    'Every endpoint NexG serves or has designed, with parameters, request samples, responses and errors.',
};

export const REFERENCE_SECTIONS: NavSection[] = ENDPOINT_GROUPS.map((group) => ({
  label: group,
  nested: true,
  links: endpointsInGroup(group).map((endpoint) => ({
    href: `/docs/reference/${endpoint.slug}`,
    label: endpoint.title,
    description: endpoint.summary,
    method: endpoint.method,
    status: endpoint.status,
    ...(endpoint.warning ? { issue: true } : {}),
  })),
}));

const CHANGELOG_LINK: NavLink = {
  href: '/docs/changelog',
  label: 'Changelog',
  title: 'Changelog and versioning',
  description: 'What changed in the API and when, and the rules NexG follows when the API changes.',
};

/** Everything, in reading order. */
export const DOCS_NAV: NavSection[] = [
  ...GUIDE_SECTIONS,
  { label: 'API reference', links: [REFERENCE_OVERVIEW] },
  ...REFERENCE_SECTIONS,
  { label: 'Updates', links: [CHANGELOG_LINK] },
];

const ORDERED_LINKS: NavLink[] = DOCS_NAV.flatMap((section) => section.links);

export function navLink(href: string): NavLink {
  const link = ORDERED_LINKS.find((candidate) => candidate.href === href);
  if (!link)
    throw new Error(`No navigation entry for ${href}. Add it to lib/reference/navigation.ts.`);
  return link;
}

export function neighbours(href: string): { previous?: NavLink; next?: NavLink } {
  const index = ORDERED_LINKS.findIndex((link) => link.href === href);
  if (index === -1) return {};
  return { previous: ORDERED_LINKS[index - 1], next: ORDERED_LINKS[index + 1] };
}

export function pageMetadata(href: string): Metadata {
  const link = navLink(href);
  return { title: link.title ?? link.label, description: link.description };
}

/**
 * The navigation as plain data, for the client components that render it.
 * Passing this (rather than importing the registry in a client component)
 * keeps endpoint examples out of the browser bundle.
 */
export function navForClient(): NavSection[] {
  return DOCS_NAV.map((section) => ({
    label: section.label,
    ...(section.nested ? { nested: true } : {}),
    links: section.links.map(({ href, label, method, status, issue }) => ({
      href,
      label,
      description: '',
      ...(method ? { method } : {}),
      ...(status ? { status } : {}),
      ...(issue ? { issue } : {}),
    })),
  }));
}
