'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import * as React from 'react';

import { humanize, STATUS_LABELS } from '@/components/merchant/booking/format';
import { PayInFull } from '@/components/pay/pay-in-full';
import type { AccountEngineBooking } from '@/lib/booking/account-bookings';
import { discoverMerchantHref } from '@/lib/discover-links';

const kes = (cents: number) => `KES ${Math.round(cents / 100).toLocaleString('en-KE')}`;
const when = (iso: string) =>
  new Date(iso).toLocaleString('en-KE', {
    timeZone: 'Africa/Nairobi',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

/** States in which something can still be paid (a held booking, or a priced quote and its work). */
const PAYABLE = new Set(['held', 'pending', 'accepted', 'in_progress', 'completed']);

/**
 * The customer's booking engine bookings (gap 4, 3 Dec 2026): what, where and
 * when, its state, the booking code once confirmed, and Pay while something is
 * due, such as a held booking or a quote the business has priced.
 */
export function MyEngineBookings({ bookings }: { bookings: AccountEngineBooking[] | null }) {
  const router = useRouter();
  const [paying, setPaying] = React.useState<string | null>(null);

  if (bookings == null) {
    return (
      <p role="alert" className="text-danger text-sm font-semibold">
        Your bookings could not be loaded. Refresh the page to try again.
      </p>
    );
  }
  if (bookings.length === 0) return null;

  return (
    <ul className="border-border divide-border bg-surface divide-y overflow-hidden rounded-xl border">
      {bookings.map((b) => {
        const due =
          b.paymentState === 'awaiting_payment' &&
          PAYABLE.has(b.status ?? '') &&
          (b.amountDueCents ?? 0) > 0;
        const quotePending = b.status === 'pending' && !due;
        return (
          <li key={b.id} className="px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <span className="min-w-0">
                <span className="block text-[0.8125rem] font-extrabold">
                  {b.title ?? 'Booking'}
                  {b.merchantName ? (
                    <>
                      {' · '}
                      <Link
                        href={discoverMerchantHref(b.merchantId)}
                        className="underline underline-offset-2"
                      >
                        {b.merchantName}
                      </Link>
                    </>
                  ) : null}
                </span>
                <span className="text-muted block text-[0.75rem] font-semibold">
                  {b.startsAt ? when(b.startsAt) : `Asked ${when(b.createdAt)}`}
                  {b.bookingCode ? ` · Code ${b.bookingCode}` : ''}
                </span>
                <span className="text-muted block text-[0.75rem] font-bold">
                  {due
                    ? b.status === 'held'
                      ? `Waiting for payment${b.holdExpiresAt ? ` until ${when(b.holdExpiresAt)}` : ''}`
                      : 'Priced: pay to confirm'
                    : quotePending
                      ? 'Waiting for the business'
                      : (STATUS_LABELS[b.status ?? ''] ?? humanize(b.status ?? 'unknown'))}
                </span>
              </span>
              <span className="flex items-center gap-3">
                <span className="text-right text-[0.875rem] font-extrabold">
                  {due
                    ? kes(b.amountDueCents!)
                    : b.totalCents != null && b.totalCents > 0
                      ? kes(b.totalCents)
                      : b.totalCents === 0
                        ? 'Free'
                        : 'Price to come'}
                </span>
                {due ? (
                  <button
                    type="button"
                    onClick={() => setPaying(paying === b.id ? null : b.id)}
                    className="bg-gold text-ink rounded-lg px-3 py-1.5 text-[0.75rem] font-extrabold"
                  >
                    Pay
                  </button>
                ) : null}
              </span>
            </div>
            {paying === b.id && due ? (
              <PayInFull
                endpoint={`/api/customer/checkout/bookings/${encodeURIComponent(b.id)}/payment`}
                amountCents={b.amountDueCents!}
                extra={{ payInFull: true }}
                onPaid={() => router.refresh()}
              />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
