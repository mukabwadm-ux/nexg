import type { SupabaseClient } from '@supabase/supabase-js';

import { bookingEngineEnabledForMerchant } from '@/lib/booking/bridge';
import {
  EVERYTHING,
  merchantShape,
  type MerchantShape,
  type ShapeInput,
} from '@/lib/merchant-shape';

/** Reads what the business lists, through row security, and decides its menu. Never throws. */
export async function loadMerchantShape(
  client: unknown,
  merchantId: string,
  openOrders: number,
): Promise<MerchantShape> {
  const db = client as SupabaseClient;
  try {
    const [merchant, items, board] = await Promise.all([
      db.from('merchant').select('subcategory').eq('id', merchantId).maybeSingle(),
      db
        .from('catalogue_item')
        .select('kind, price_kes, booking_offering_id')
        .eq('merchant_id', merchantId)
        .limit(1000),
      /* Open work on the old board (as lib/booking/board-data legacyBookingState, without its server-only import). */
      Promise.all([
        db
          .from('bookable_resource')
          .select('id')
          .eq('merchant_id', merchantId)
          .eq('active', true)
          .limit(1),
        db
          .from('booking')
          .select('id')
          .eq('merchant_id', merchantId)
          .in('status', ['pending', 'confirmed', 'blocked'])
          .gt('ends_at', new Date().toISOString())
          .limit(1),
      ]).then(([resources, bookings]) =>
        resources.error || bookings.error
          ? 'unavailable'
          : (resources.data?.length ?? 0) + (bookings.data?.length ?? 0) > 0
            ? 'legacy'
            : 'clear',
      ),
    ]);
    if (merchant.error || items.error) return EVERYTHING;
    return merchantShape({
      subcategory: (merchant.data as { subcategory: string | null } | null)?.subcategory ?? null,
      items: (items.data ?? []) as ShapeInput['items'],
      engineOn: bookingEngineEnabledForMerchant(merchantId, process.env),
      openOrders,
      oldBoardOpen: board !== 'clear',
    });
  } catch {
    return EVERYTHING;
  }
}
