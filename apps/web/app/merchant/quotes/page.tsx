import { PageHead } from '@/components/merchant/frame';
import { QuotesInbox } from '@/components/merchant/quotes-inbox';
import { QUOTE_COLUMNS, type QuoteRequest } from '@/lib/booking/quotes';
import { requireMerchant } from '@/lib/partner';
import { createClient } from '@/lib/supabase/server';

export const metadata = { title: 'Requests' };
export const dynamic = 'force-dynamic';

/**
 * Quote requests from customers (20270385000100): anything listed without a
 * price, airport transfers (a quote per trip), and requests from Discovery.
 * Row security returns only this business's requests.
 */
export default async function MerchantQuotes() {
  const me = await requireMerchant();
  const { data, error } = await createClient()
    .from('quote_request' as never)
    .select(QUOTE_COLUMNS)
    .eq('merchant_id', me.id)
    .order('created_at', { ascending: false })
    .limit(200);

  return (
    <div className="space-y-6 px-4 py-7 sm:px-6 lg:px-8">
      <PageHead
        title="Requests"
        lead="Customers asking for a price. Reply with one; the customer pays it in full through NexG to accept, and you are told when it is paid."
      />
      {error ? (
        <p role="alert" className="text-danger text-sm font-semibold">
          Requests could not be loaded. Refresh the page to try again.
        </p>
      ) : (
        <QuotesInbox requests={(data ?? []) as unknown as QuoteRequest[]} />
      )}
    </div>
  );
}
