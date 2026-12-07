import Link from 'next/link';

import { endpointBySlug } from '@/lib/reference/endpoints';
import { businessKind, kindCounts, type BusinessKindId } from '@/lib/reference/business-kinds';

import { EndpointPath } from './badges';
import { MethodBadge } from './method-badge';
import { A, P } from './prose';

/**
 * The calls a guide uses, straight from the endpoint registry: method, path
 * and what it does, each linking to its reference page. A guide names the
 * slugs; the words come from the reference, so the two never disagree.
 */
export function CallList({
  slugs,
  testOnly = [],
}: {
  slugs: string[];
  /** Slugs that only work with a test key, marked as such. */
  testOnly?: string[];
}) {
  const calls = slugs.map((slug) => {
    const endpoint = endpointBySlug(slug);
    if (!endpoint) throw new Error(`No endpoint ${slug} for a guide.`);
    return endpoint;
  });
  return (
    <ul className="border-border bg-surface divide-border mt-6 divide-y rounded-lg border">
      {calls.map((call) => (
        <li key={call.slug}>
          <Link
            href={`/docs/reference/${call.slug}`}
            className="hover:bg-bg flex flex-col gap-1.5 px-4 py-3 transition-colors duration-150 sm:flex-row sm:items-baseline sm:gap-4"
          >
            <span className="flex min-w-0 items-center gap-2 sm:w-[19rem] sm:shrink-0">
              <MethodBadge method={call.method} size="sm" />
              <EndpointPath path={call.path} className="text-[0.8125rem]" />
            </span>
            <span className="text-muted min-w-0 text-sm leading-6">
              <span className="text-ink font-semibold">{call.title}.</span> {call.summary}
              {testOnly.includes(call.slug) ? (
                <span className="text-muted-light"> Test keys only.</span>
              ) : null}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** The opening line of a guide: who it is for and how many subcategories it serves. */
export function KindIntro({ id }: { id: BusinessKindId }) {
  const kind = businessKind(id);
  const count = kindCounts()[id];
  return (
    <P>
      For {kind.short.toLowerCase()}: {count} subcategories on NexG work this way.{' '}
      <A href="/docs/merchants">Find your subcategory</A> if you are not sure which guide is yours.
    </P>
  );
}
