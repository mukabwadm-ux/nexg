'use client';

import type { SupabaseClient } from '@supabase/supabase-js';
import { useRouter } from 'next/navigation';
import * as React from 'react';

import {
  merchantQuoteLabel,
  quoteAnswerLines,
  type QuoteRequest,
  type QuoteStatus,
} from '@/lib/booking/quotes';
import { createClient } from '@/lib/supabase/client';

const card = 'border-border bg-surface rounded-xl border p-4';
const input =
  'border-border bg-bg focus:border-gold w-full rounded-lg border px-3 py-2 text-[0.875rem] font-semibold outline-none';
const label = 'text-muted mb-1 block text-[0.6875rem] font-extrabold uppercase tracking-[0.08em]';
const primary =
  'bg-gold text-ink rounded-lg px-3.5 py-2 text-[0.8125rem] font-extrabold disabled:opacity-50';
const quiet =
  'border-border rounded-lg border px-3 py-1.5 text-[0.75rem] font-extrabold disabled:opacity-50';

const TONE: Record<QuoteStatus, string> = {
  requested: 'bg-gold/20 text-ink',
  quoted: 'bg-bg text-ink',
  accepted: 'bg-bg text-ink',
  paid: 'bg-success-bg text-success',
  completed: 'bg-bg text-muted',
  declined: 'bg-bg text-muted',
  cancelled: 'bg-bg text-muted',
};

const kes = (cents: number | null) =>
  cents == null ? '—' : `KES ${Math.round(cents / 100).toLocaleString('en-KE')}`;
const when = (iso: string) =>
  new Date(iso).toLocaleString('en-KE', {
    timeZone: 'Africa/Nairobi',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

/**
 * The business's quote requests (20270385000100): reply with a price (or a
 * new one before it is accepted), decline, and mark a paid one done. Every
 * change goes through the database's own functions, which check the business
 * is the caller's.
 */
export function QuotesInbox({ requests }: { requests: QuoteRequest[] }) {
  const router = useRouter();
  const db = React.useMemo(() => createClient() as unknown as SupabaseClient, []);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState<string | null>(null);

  async function call(id: string, fn: string, args: Record<string, unknown>) {
    setBusy(id);
    setError(null);
    const { error: e } = await db.rpc(fn, args);
    setBusy(null);
    if (e) {
      setError(e.message);
      return false;
    }
    setOpen(null);
    router.refresh();
    return true;
  }

  const active = requests.filter((q) =>
    ['requested', 'quoted', 'accepted', 'paid'].includes(q.status),
  );
  const closed = requests.filter((q) => !active.includes(q));

  if (requests.length === 0) {
    return (
      <p className={`${card} text-muted text-sm font-semibold`}>
        No requests yet. Customers ask here for a price on anything you list without one, and for
        airport transfers.
      </p>
    );
  }

  const row = (q: QuoteRequest) => (
    <li key={q.id} className="py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[0.875rem] font-extrabold">
            {q.item_name}{' '}
            <span
              className={`ml-1 rounded-full px-2 py-0.5 text-[0.625rem] font-extrabold uppercase ${TONE[q.status]}`}
            >
              {merchantQuoteLabel(q.status)}
            </span>
          </p>
          <p className="text-muted text-[0.75rem] font-semibold">
            {quoteAnswerLines(q.answers).join(' · ') || 'No details given'}
          </p>
          <p className="text-muted text-[0.6875rem] font-bold">
            {q.reference} · asked {when(q.created_at)}
            {q.quoted_cents != null ? ` · quoted ${kes(q.quoted_cents)}` : ''}
            {q.quote_valid_until && q.status === 'quoted'
              ? ` until ${when(q.quote_valid_until)}`
              : ''}
            {q.paid_at ? ` · paid ${when(q.paid_at)}` : ''}
            {q.declined_reason ? ` · ${q.declined_reason}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(q.status === 'requested' || q.status === 'quoted') && (
            <button
              className={primary}
              disabled={busy === q.id}
              onClick={() => setOpen(open === q.id ? null : q.id)}
            >
              {q.status === 'requested' ? 'Reply with a price' : 'Change the price'}
            </button>
          )}
          {q.status === 'paid' && (
            <button
              className={primary}
              disabled={busy === q.id}
              onClick={() => void call(q.id, 'rpc_merchant_quote_complete', { p_id: q.id })}
            >
              Mark done
            </button>
          )}
          {['requested', 'quoted', 'accepted', 'paid'].includes(q.status) && (
            <button
              className={quiet}
              disabled={busy === q.id}
              onClick={() => {
                const reason = window.prompt(
                  q.status === 'paid'
                    ? 'Decline a paid request? NexG refunds the customer. Say why (optional):'
                    : 'Decline this request? Say why (optional):',
                );
                if (reason === null) return;
                void call(q.id, 'rpc_merchant_quote_decline', { p_id: q.id, p_reason: reason });
              }}
            >
              Decline
            </button>
          )}
        </div>
      </div>
      {open === q.id && <ReplyForm q={q} busy={busy === q.id} onSend={call} />}
    </li>
  );

  return (
    <div className="space-y-6">
      {error && (
        <p role="alert" className="bg-danger-bg text-danger rounded-lg px-3 py-2 text-sm font-bold">
          {error}
        </p>
      )}
      <section className={card}>
        <h2 className="text-base font-extrabold">Open</h2>
        {active.length ? (
          <ul className="divide-border divide-y">{active.map(row)}</ul>
        ) : (
          <p className="text-muted mt-2 text-sm font-semibold">Nothing waiting on you.</p>
        )}
      </section>
      {closed.length > 0 && (
        <section className={card}>
          <h2 className="text-base font-extrabold">Closed</h2>
          <ul className="divide-border divide-y">{closed.map(row)}</ul>
        </section>
      )}
    </div>
  );
}

function ReplyForm({
  q,
  busy,
  onSend,
}: {
  q: QuoteRequest;
  busy: boolean;
  onSend: (id: string, fn: string, args: Record<string, unknown>) => Promise<boolean>;
}) {
  const [price, setPrice] = React.useState(
    q.quoted_cents != null ? String(Math.round(q.quoted_cents / 100)) : '',
  );
  const [note, setNote] = React.useState(q.quote_note ?? '');
  const [days, setDays] = React.useState('7');

  return (
    <form
      className="bg-bg mt-3 grid gap-3 rounded-lg p-3 sm:grid-cols-[10rem_1fr_7rem_auto] sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        void onSend(q.id, 'rpc_merchant_quote_reply', {
          p_id: q.id,
          p_amount_kes: Number.parseInt(price.replace(/[^\d]/g, ''), 10) || 0,
          p_note: note,
          p_valid_days: Number.parseInt(days, 10) || 7,
        });
      }}
    >
      <label>
        <span className={label}>Price (KES)</span>
        <input
          className={input}
          inputMode="numeric"
          required
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          placeholder="e.g. 4,000"
        />
      </label>
      <label>
        <span className={label}>Note to the customer</span>
        <input
          className={input}
          maxLength={1000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="What the price includes"
        />
      </label>
      <label>
        <span className={label}>Open for</span>
        <select className={input} value={days} onChange={(e) => setDays(e.target.value)}>
          {['1', '3', '7', '14', '30'].map((d) => (
            <option key={d} value={d}>
              {d} {d === '1' ? 'day' : 'days'}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className={primary} disabled={busy}>
        {busy ? 'Sending…' : 'Send price'}
      </button>
      <p className="text-muted text-[0.75rem] font-semibold sm:col-span-4">
        The customer pays this in full through NexG to accept it. You are told when it is paid.
      </p>
    </form>
  );
}
