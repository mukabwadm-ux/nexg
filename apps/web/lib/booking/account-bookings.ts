import type { SupabaseClient } from '@supabase/supabase-js';

import { recordAppBooking } from '@/lib/booking/app-session';
import { bookingEngineConfigured, forwardBookingRequest } from '@/lib/booking/bridge';

/**
 * The customer's booking engine bookings for Account > Bookings (gap 4, 3 Dec
 * 2026). The saved rows (customer_engine_booking, the customer's own under row
 * security) hold a summary; while the engine runs, the open ones are read
 * from it again first, so a quote the business has priced since, or a booking
 * it confirmed, shows as it is now. The private booking token never leaves
 * the server.
 */
export interface AccountEngineBooking {
  id: string;
  merchantId: string;
  merchantName: string | null;
  title: string | null;
  status: string | null;
  startsAt: string | null;
  endsAt: string | null;
  totalCents: number | null;
  paymentState: string | null;
  amountDueCents: number | null;
  holdExpiresAt: string | null;
  bookingCode: string | null;
  createdAt: string;
}

interface Row {
  id: string;
  merchant_id: string;
  engine_booking_id: string;
  customer_token: string;
  customer_ref: string | null;
  title: string | null;
  status: string | null;
  starts_at: string | null;
  ends_at: string | null;
  total_cents: number | null;
  payment_state: string | null;
  amount_due_cents: number | null;
  hold_expires_at: string | null;
  booking_code: string | null;
  created_at: string;
}

const COLUMNS =
  'id, merchant_id, engine_booking_id, customer_token, customer_ref, title, status, starts_at, ends_at, total_cents, payment_state, amount_due_cents, hold_expires_at, booking_code, created_at';
/** Finished states: nothing about them changes, so they are not read again. */
const SETTLED = new Set(['completed', 'cancelled', 'expired', 'declined', 'no_show', 'released']);
const REF = /^(account|app_guest)_[0-9a-f-]{36}$/;
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_REFRESH = 10;

async function readRows(supabase: SupabaseClient) {
  return supabase
    .from('customer_engine_booking')
    .select(COLUMNS)
    .is('forgotten_at', null)
    .order('created_at', { ascending: false })
    .limit(30);
}

/** Asks the engine for one booking with the customer's own token and saves the fresh summary. */
async function refresh(supabase: SupabaseClient, row: Row) {
  if (!row.customer_ref || !REF.test(row.customer_ref) || !ID.test(row.engine_booking_id)) return;
  try {
    const response = await forwardBookingRequest(
      new Request(
        `https://www.nexgapp.com/api/public/booking/${row.merchant_id}/bookings/${row.engine_booking_id}`,
        { method: 'GET' },
      ),
      ['bookings', row.engine_booking_id],
      { businessId: row.merchant_id, userId: row.customer_ref, role: 'customer' },
      'customer',
      { appSession: true, customerToken: row.customer_token },
    );
    if (!response.ok) return;
    const body = await response.json().catch(() => null);
    await recordAppBooking(
      supabase,
      row.merchant_id,
      ['bookings', row.engine_booking_id],
      'GET',
      body,
      null,
    );
  } catch {
    // The saved summary stands until the next read.
  }
}

export async function loadAccountEngineBookings(
  client: unknown,
): Promise<AccountEngineBooking[] | null> {
  const supabase = client as SupabaseClient;
  let read = await readRows(supabase);
  if (read.error) return null;
  let rows = (read.data ?? []) as Row[];

  if (bookingEngineConfigured(process.env)) {
    const open = rows.filter((r) => !SETTLED.has(r.status ?? '')).slice(0, MAX_REFRESH);
    if (open.length) {
      await Promise.all(open.map((row) => refresh(supabase, row)));
      read = await readRows(supabase);
      if (!read.error) rows = (read.data ?? []) as Row[];
    }
  }

  const ids = Array.from(new Set(rows.map((r) => r.merchant_id)));
  const names = new Map<string, string>();
  if (ids.length) {
    const { data } = await supabase
      .from('merchant_public')
      .select('id, trading_name')
      .in('id', ids);
    for (const m of (data ?? []) as { id: string | null; trading_name: string | null }[])
      if (m.id && m.trading_name) names.set(m.id, m.trading_name);
  }

  return rows.map((r) => ({
    id: r.id,
    merchantId: r.merchant_id,
    merchantName: names.get(r.merchant_id) ?? null,
    title: r.title,
    status: r.status,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    totalCents: r.total_cents,
    paymentState: r.payment_state,
    amountDueCents: r.amount_due_cents,
    holdExpiresAt: r.hold_expires_at,
    bookingCode: r.booking_code,
    createdAt: r.created_at,
  }));
}
