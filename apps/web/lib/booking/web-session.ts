import type { SupabaseClient } from '@supabase/supabase-js';

import type { AppBookingSession } from '@/lib/booking/app-session';
import { createClient } from '@/lib/supabase/server';

/**
 * The website's own Supabase sign-in (its cookie), in the shape the app's
 * bearer session has, so a booking made on the website is saved to the
 * customer's account exactly like one made in the app: the engine identity is
 * `account_<user id>` (or `app_guest_<id>` for a guest session), the booking
 * and its private token go to customer_engine_booking under row security, and
 * the customer can then pay it online and see it in their account.
 *
 * No sign-in answers `none`: the page keeps its anonymous booking cookie for
 * free and request-only bookings, and asks the customer to sign in to pay.
 */
export async function webBookingSession(): Promise<AppBookingSession> {
  try {
    const client = createClient() as unknown as SupabaseClient;
    const { data, error } = await client.auth.getUser();
    if (error || !data.user) return { kind: 'none' };
    return {
      kind: 'signed_in',
      userId: data.user.id,
      anonymous: data.user.is_anonymous === true,
      client,
    };
  } catch {
    return { kind: 'none' };
  }
}
