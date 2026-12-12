import * as React from 'react';

import { stamp } from '@/components/finance/shared';
import type { BooksFeed } from '@/lib/books-feed';

/** Aureus collects every minute; ten minutes waiting means the feed has stopped. */
const STOPPED_AFTER_MS = 10 * 60 * 1000;

/** Whether Finance's ledger entries have reached the books in Accounting. */
export function BooksFeedBadge({
  status,
  now = Date.now(),
}: {
  status: BooksFeed | null;
  now?: number;
}) {
  const stopped =
    status !== null &&
    status.waiting > 0 &&
    status.oldest_waiting_at !== null &&
    now - Date.parse(status.oldest_waiting_at) > STOPPED_AFTER_MS;
  const entries = (n: number) => `${n.toLocaleString()} Finance ${n === 1 ? 'entry' : 'entries'}`;

  let text: React.ReactNode;
  if (status === null) text = 'Books status unavailable';
  else if (stopped)
    text = (
      <span className="font-extrabold">
        {entries(status.waiting)} waiting for the books since {stamp(status.oldest_waiting_at)}
      </span>
    );
  else if (status.waiting > 0) text = `${entries(status.waiting)} on their way to the books`;
  else if (status.delivered === 0) text = 'No Finance entries for the books yet';
  else
    text = (
      <span>
        All {entries(status.delivered)} in the books · last{' '}
        <span className="font-extrabold">{stamp(status.last_delivered_at)}</span>
      </span>
    );

  return (
    <div
      role="status"
      className={`flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border px-3 py-1.5 text-[0.6875rem] font-semibold ${
        stopped ? 'border-danger/40 bg-danger/5 text-danger' : 'border-border bg-bg text-muted'
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          stopped ? 'bg-danger' : status && status.waiting === 0 ? 'bg-success' : 'bg-muted'
        }`}
      />
      {text}
    </div>
  );
}
