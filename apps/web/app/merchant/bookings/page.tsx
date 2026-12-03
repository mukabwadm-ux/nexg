import Link from 'next/link';
import { redirect } from 'next/navigation';

import { BookingsBoard } from '@/components/merchant/bookings-board';
import { PageHead } from '@/components/merchant/frame';
import { legacyBookingState, loadBookingBoard } from '@/lib/booking/board-data';
import { bookingEngineEnabledForMerchant } from '@/lib/booking/bridge';
import { requireMerchant } from '@/lib/partner';
import { createClient } from '@/lib/supabase/server';

export const metadata = { title: 'Bookings' };
export const dynamic = 'force-dynamic';

/**
 * NexG's old booking board. Once the booking engine is on for a business, the
 * engine runs every booking (owner, 2 Dec 2026): this page then sends the
 * business to Calendar, or, while old bookings are still open here, shows them
 * under a note that new bookings are in Calendar.
 */
export default async function MerchantBookings() {
  const me = await requireMerchant();
  const client = createClient();
  const engine = bookingEngineEnabledForMerchant(me.id, process.env);
  if (engine && (await legacyBookingState(client, me.id)) === 'clear')
    redirect('/merchant/calendar');
  const board = await loadBookingBoard(client, me.id);

  return (
    <div className="space-y-6 px-4 py-7 sm:px-6 lg:px-8">
      <PageHead
        title="Bookings"
        lead={
          engine
            ? 'Earlier bookings, to finish here. New bookings, requests and quotes are in Calendar.'
            : 'Set up what people can book, then confirm requests, add walk-ins and block time. A time that is taken can never be booked twice.'
        }
      />
      {engine ? (
        <p className="border-gold/40 bg-gold-soft text-ink rounded-xl border px-4 py-3 text-sm font-semibold">
          Bookings now run in your Calendar.{' '}
          <Link href="/merchant/calendar" className="font-extrabold underline">
            Open Calendar
          </Link>
        </p>
      ) : null}
      <BookingsBoard {...board} />
    </div>
  );
}
