import { redirect } from 'next/navigation';

import { MerchantBookingWorkspace } from '@/components/merchant/booking/workspace';
import { bookingEngineEnabledForMerchant } from '@/lib/booking/bridge';
import { requireMerchant } from '@/lib/partner';

export const metadata = { title: 'Calendar' };
export const dynamic = 'force-dynamic';

export default async function MerchantCalendarPage() {
  const merchant = await requireMerchant();
  if (!bookingEngineEnabledForMerchant(merchant.id, process.env)) redirect('/merchant/bookings');
  // The booking engine runs every booking once it is on for a business (owner, 2 Dec 2026). Bookings
  // already on NexG's old board stay there (/merchant/bookings) until they are done.
  return <MerchantBookingWorkspace />;
}
