'use client';

import type { SupabaseClient } from '@supabase/supabase-js';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import * as React from 'react';

import { PayInFull } from '@/components/pay/pay-in-full';
import { kes } from '@/lib/booking/customer';
import { quoteAnswerLines, quoteStatusLabel, type QuoteRequest } from '@/lib/booking/quotes';
import { discoverMerchantHref } from '@/lib/discover-links';
import { createClient } from '@/lib/supabase/client';

/**
 * The customer's quote requests (20270385000100): what they asked, the
 * business's price when it replies, Pay to accept it in full, and Cancel
 * before it is paid.
 */
export function MyRequests({
  requests,
  merchantNames,
}: {
  requests: QuoteRequest[] | null;
  merchantNames: Record<string, string>;
}) {
  const router = useRouter();
  const db = React.useMemo(() => createClient() as unknown as SupabaseClient, []);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [paying, setPaying] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  if (requests == null) {
    return (
      <p role="alert" className="text-danger text-sm font-semibold">
        Your requests could not be loaded. Refresh the page to try again.
      </p>
    );
  }
  if (requests.length === 0) {
    return (
      <p className="text-muted text-sm font-semibold">
        No requests yet. Ask a business for a price from any item without one.{' '}
        <Link href="/discover" className="text-ink underline">
          Find a service
        </Link>
        .
      </p>
    );
  }

  async function cancel(q: QuoteRequest) {
    if (!window.confirm(`Cancel your request for ${q.item_name}?`)) return;
    setBusy(q.id);
    setError(null);
    const { error: e } = await db.rpc('rpc_quote_request_cancel', { p_id: q.id });
    setBusy(null);
    if (e) setError(e.message);
    else router.refresh();
  }

  const now = Date.now();
  return (
    <>
      {error && (
        <p
          role="alert"
          className="bg-danger-bg text-danger mb-3 rounded-lg px-3 py-2 text-sm font-bold"
        >
          {error}
        </p>
      )}
      <ul className="border-border divide-border bg-surface divide-y overflow-hidden rounded-xl border">
        {requests.map((q) => {
          const expired =
            q.status === 'quoted' &&
            q.quote_valid_until != null &&
            new Date(q.quote_valid_until).getTime() <= now;
          const payable = (q.status === 'quoted' || q.status === 'accepted') && !expired;
          return (
            <li key={q.id} className="px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <span className="min-w-0">
                  <span className="block text-[0.8125rem] font-extrabold">
                    {q.item_name}
                    {merchantNames[q.merchant_id] && (
                      <>
                        {' · '}
                        <Link
                          href={discoverMerchantHref(q.merchant_id)}
                          className="underline underline-offset-2"
                        >
                          {merchantNames[q.merchant_id]}
                        </Link>
                      </>
                    )}
                  </span>
                  <span className="text-muted block text-[0.75rem] font-semibold">
                    {[...quoteAnswerLines(q.answers), q.reference].join(' · ')}
                  </span>
                  <span className="text-muted block text-[0.75rem] font-bold">
                    {expired ? 'Quote ran out' : quoteStatusLabel(q.status)}
                    {q.quote_note ? ` · “${q.quote_note}”` : ''}
                    {q.declined_reason ? ` · ${q.declined_reason}` : ''}
                  </span>
                </span>
                <span className="flex items-center gap-3">
                  <span className="text-right text-[0.875rem] font-extrabold">
                    {q.quoted_cents == null ? 'Waiting for a price' : kes(q.quoted_cents)}
                  </span>
                  {payable && (
                    <button
                      type="button"
                      onClick={() => setPaying(paying === q.id ? null : q.id)}
                      className="bg-gold text-ink rounded-lg px-3 py-1.5 text-[0.75rem] font-extrabold"
                    >
                      Accept and pay
                    </button>
                  )}
                  {['requested', 'quoted', 'accepted'].includes(q.status) && (
                    <button
                      type="button"
                      disabled={busy === q.id}
                      onClick={() => void cancel(q)}
                      className="border-border rounded-lg border px-3 py-1.5 text-[0.75rem] font-extrabold disabled:opacity-50"
                    >
                      {busy === q.id ? 'Cancelling…' : 'Cancel'}
                    </button>
                  )}
                </span>
              </div>
              {paying === q.id && payable && q.quoted_cents != null && (
                <PayInFull
                  endpoint={`/api/customer/checkout/quotes/${encodeURIComponent(q.id)}/payment`}
                  amountCents={q.quoted_cents}
                  title="Accept the quote"
                  note="Paying accepts the price. The business then does the job."
                  onPaid={() => router.refresh()}
                />
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
