import { ChevronRight } from 'lucide-react';
import Link from 'next/link';

import {
  type LiveAccessRow,
  liveAccessWhen,
  practiceSummary,
  waitingForNexg,
} from '@/lib/api-live-access';

const card = 'border-border bg-surface rounded-2xl border p-4 sm:p-5';

/**
 * Businesses that asked NexG to go live with the API and are waiting for a
 * decision (rpc_api_live_access_staff), longest wait first. Each opens the
 * merchant's page, where the Live API connection card confirms or refuses.
 */
export function ApiLiveAccessWaiting({
  rows,
}: {
  /** Every request this person may decide; null when they could not be read. */
  rows: LiveAccessRow[] | null;
}) {
  const waiting = rows ? waitingForNexg(rows) : [];
  const confirmed = rows?.filter((r) => r.state === 'confirmed').length ?? 0;

  return (
    <section className={card} aria-labelledby="api-live-waiting">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="api-live-waiting" className="text-lg font-extrabold tracking-tight">
          Waiting for NexG to confirm
          {waiting.length > 0 && (
            <span className="bg-warning-bg text-warning ml-2 rounded-full px-2 py-0.5 align-middle text-[0.6875rem] font-extrabold">
              {waiting.length}
            </span>
          )}
        </h3>
        {rows && rows.length > 0 && (
          <p className="text-muted-light text-[0.75rem] font-semibold">
            {confirmed} {confirmed === 1 ? 'business' : 'businesses'} confirmed so far
          </p>
        )}
      </div>
      <p className="text-muted text-[0.75rem] font-semibold">
        Businesses that asked to go live with the API. Until NexG confirms, their live keys cannot
        make changes. Open one to confirm or refuse.
      </p>

      {rows === null ? (
        <p className="text-muted-light mt-3 text-sm font-semibold">
          The requests could not be read right now.
        </p>
      ) : waiting.length === 0 ? (
        <p className="text-muted-light mt-3 text-sm font-semibold">
          Nobody is waiting. New requests show here.
        </p>
      ) : (
        <ul className="divide-border border-border mt-3 divide-y rounded-xl border">
          {waiting.map((r) => (
            <li key={r.merchant_id}>
              <Link
                href={`/merchants/${encodeURIComponent(r.merchant_id)}#api-live`}
                className="hover:bg-bg focus-visible:ring-gold group flex items-start gap-3 p-3 transition-colors focus-visible:outline-none focus-visible:ring-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-extrabold">
                    {r.trading_name ?? 'Unnamed business'}
                    {r.city && <span className="text-muted-light font-semibold"> · {r.city}</span>}
                  </p>
                  <p className="text-muted mt-0.5 text-[0.75rem] font-semibold">
                    Asked {liveAccessWhen(r.requested_at)} · {practiceSummary(r)}
                  </p>
                  {r.request_note && (
                    <p className="text-muted mt-1 line-clamp-2 text-[0.75rem] italic">
                      &ldquo;{r.request_note}&rdquo;
                    </p>
                  )}
                </div>
                <ChevronRight
                  className="text-muted-light group-hover:text-ink mt-0.5 h-4 w-4 shrink-0 transition-colors"
                  aria-hidden="true"
                />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
