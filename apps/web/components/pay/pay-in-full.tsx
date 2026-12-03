'use client';

import { Check, CreditCard, Loader2, Smartphone } from 'lucide-react';
import * as React from 'react';

/**
 * Pay a booking engine booking in full (lib/booking-payment.ts): an M-Pesa
 * prompt to a number, or Paystack's card page. While a prompt is out,
 * the panel asks the server every few seconds; only the server's answer
 * (Paystack's signed callback, or Paystack asked directly) says it is paid.
 */
type Status = 'unpaid' | 'pending' | 'failed' | 'paid';

interface Answer {
  status?: Status;
  url?: string;
  title?: string;
  retryAfterSeconds?: number;
}

const kes = (cents: number) => `KES ${Math.round(cents / 100).toLocaleString('en-KE')}`;

export function PayInFull({
  endpoint,
  amountCents,
  onPaid,
  title = 'Pay to confirm',
  note,
  extra,
}: {
  /** The payment route, e.g. /api/customer/checkout/resource-bookings/{id}/payment. */
  endpoint: string;
  amountCents: number;
  onPaid?: () => void;
  title?: string;
  note?: string;
  /** Extra fields sent with every start, e.g. {payInFull: true} for a booking. */
  extra?: Record<string, unknown>;
}) {
  const [phone, setPhone] = React.useState('');
  const [busy, setBusy] = React.useState<'mpesa' | 'card' | null>(null);
  const [status, setStatus] = React.useState<Status>('unpaid');
  const [message, setMessage] = React.useState<string | null>(null);
  const paidOnce = React.useRef(false);

  const read = React.useCallback(async () => {
    const res = await fetch(endpoint, { cache: 'no-store' });
    const body = (await res.json().catch(() => ({}))) as Answer;
    if (res.ok && body.status) setStatus(body.status);
    return body;
  }, [endpoint]);

  /* What is already true: a payment started earlier, or paid in another tab. */
  React.useEffect(() => {
    void read().catch(() => undefined);
  }, [read]);

  /* While a prompt is out, ask again every 4 seconds. */
  React.useEffect(() => {
    if (status !== 'pending') return;
    const timer = window.setInterval(() => void read().catch(() => undefined), 4000);
    return () => window.clearInterval(timer);
  }, [status, read]);

  React.useEffect(() => {
    if (status === 'paid' && !paidOnce.current) {
      paidOnce.current = true;
      onPaid?.();
    }
    if (status === 'failed')
      setMessage('The payment did not go through. Nothing was charged. Try again.');
  }, [status, onPaid]);

  async function start(choice: Record<string, unknown>, which: 'mpesa' | 'card') {
    setMessage(null);
    setBusy(which);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...choice, ...extra }),
      });
      const body = (await res.json().catch(() => ({}))) as Answer;
      if (!res.ok) {
        setMessage(body.title ?? 'The payment could not start. Try again in a moment.');
        return;
      }
      if (body.url && which === 'card') {
        window.location.href = body.url;
        return;
      }
      setStatus(body.status ?? 'pending');
    } catch {
      setMessage('No connection. Check your internet and try again; nothing was charged.');
    } finally {
      setBusy(null);
    }
  }

  function mpesa(event: React.FormEvent) {
    event.preventDefault();
    if (phone.replace(/\D/g, '').length < 9) {
      setMessage('Enter your M-Pesa number, like 0712 345 678.');
      return;
    }
    void start({ method: 'mpesa_stk', phone }, 'mpesa');
  }

  if (status === 'paid') {
    return (
      <p className="bg-success/10 text-success mt-4 flex items-center gap-2 rounded-2xl px-4 py-3 text-sm font-extrabold">
        <Check aria-hidden="true" className="h-4 w-4" />
        Paid {kes(amountCents)}. You are booked in.
      </p>
    );
  }

  const outline =
    'border-border text-ink enabled:hover:border-ink focus-visible:ring-gold inline-flex items-center justify-center gap-2 rounded-full border px-4 py-2.5 text-sm font-extrabold transition-colors focus-visible:outline-none focus-visible:ring-2 disabled:opacity-50';

  return (
    <section aria-label={title} className="border-border mt-4 rounded-2xl border p-4">
      <h3 className="text-base font-extrabold">
        {title}: {kes(amountCents)}
      </h3>
      {note && <p className="text-muted mt-1 text-[0.8125rem] font-semibold">{note}</p>}
      {status === 'pending' ? (
        <p
          role="status"
          className="text-ink mt-3 flex items-center gap-2 text-[0.8125rem] font-bold"
        >
          <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
          Check your phone and enter your M-Pesa PIN. This updates on its own.
        </p>
      ) : null}
      <form onSubmit={mpesa} className="mt-3 flex flex-wrap gap-2">
        <label className="sr-only" htmlFor={`pay-phone-${endpoint}`}>
          M-Pesa number
        </label>
        <input
          id={`pay-phone-${endpoint}`}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="0712 345 678"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          className="border-border bg-surface focus:border-gold min-w-0 flex-1 basis-40 rounded-full border px-4 py-2.5 text-sm font-semibold outline-none"
        />
        <button
          type="submit"
          disabled={busy !== null}
          className="bg-gold text-ink hover:bg-gold/90 focus-visible:ring-gold inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-extrabold transition-colors focus-visible:outline-none focus-visible:ring-2 disabled:opacity-50"
        >
          {busy === 'mpesa' ? (
            <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
          ) : (
            <Smartphone aria-hidden="true" className="h-4 w-4" />
          )}
          {status === 'pending' ? 'Send again' : 'Pay with M-Pesa'}
        </button>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void start({ method: 'card' }, 'card')}
          className={outline}
        >
          {busy === 'card' ? (
            <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
          ) : (
            <CreditCard aria-hidden="true" className="h-4 w-4" />
          )}
          Pay by card
        </button>
      </form>
      {message && (
        <p role="alert" className="text-danger mt-3 text-[0.8125rem] font-bold">
          {message}
        </p>
      )}
    </section>
  );
}
