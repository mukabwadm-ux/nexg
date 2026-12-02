import 'server-only';

import { z } from 'zod';

import {
  problem,
  readPayment,
  refused,
  rpc,
  startPayment,
  stateFrom,
  type Client,
  type PaymentTarget,
  type Session,
} from '@/lib/order-payment';

/**
 * Paying for a built-in booking or a priced quote, in full, through Paystack
 * (owner, 2 Dec 2026: bookings are paid in full when booked; a quote is paid
 * once the business has priced it). The same start and read as orders:
 *
 *   GET  /api/customer/checkout/resource-bookings/{bookingId}/payment
 *   POST /api/customer/checkout/resource-bookings/{bookingId}/payment
 *   GET  /api/customer/checkout/quotes/{quoteId}/payment
 *   POST /api/customer/checkout/quotes/{quoteId}/payment
 *        {method:'mpesa_stk'|'airtel_money', phone} | {method:'card'} | {method:'saved_card', cardId}
 *
 * The database opens the payment for the amount it holds (the booking's total,
 * the quoted price), never one sent from here. Paystack's signed success marks
 * the payment paid, and a database trigger confirms the booking or marks the
 * quote paid (20270385000100).
 */

const id = z.string().uuid();
const headers = { 'Cache-Control': 'private, no-store' };

type Kind = 'booking' | 'quote';

const words: Record<Kind, { notFound: string; paid: string }> = {
  booking: { notFound: 'No such booking.', paid: 'This booking is already paid.' },
  quote: { notFound: 'No such request.', paid: 'This quote is already paid.' },
};

function answer(kind: Kind, error: { code?: string; message: string; hint?: string }) {
  if (error.code === 'P0002') return problem(404, 'NOT_FOUND', words[kind].notFound);
  return refused(error);
}

export function resourcePaymentTarget(
  supabase: Client,
  kind: Kind,
  targetId: string,
): PaymentTarget {
  const read =
    kind === 'booking' ? 'rpc_resource_booking_payment_state' : 'rpc_quote_payment_state';
  const begin =
    kind === 'booking' ? 'rpc_payment_begin_resource_booking' : 'rpc_payment_begin_quote';
  const arg = kind === 'booking' ? { p_booking_id: targetId } : { p_id: targetId };
  return {
    readState: async () => {
      const result = await rpc(supabase, read, arg);
      return result.error ? answer(kind, result.error) : stateFrom(result);
    },
    begin: async () => {
      const begun = await rpc(supabase, begin, arg);
      if (begun.error) return answer(kind, begun.error);
      return begun.data as { reference: string; amount_cents: number };
    },
    metadata: kind === 'booking' ? { booking_id: targetId } : { quote_request_id: targetId },
    callbackUrl: (site) =>
      kind === 'booking'
        ? `${site}/account?tab=bookings&paid=${encodeURIComponent(targetId)}`
        : `${site}/account?tab=requests&paid=${encodeURIComponent(targetId)}`,
  };
}

function notFound(kind: Kind) {
  return problem(404, 'NOT_FOUND', words[kind].notFound);
}

export function readResourcePayment(request: Request, kind: Kind, rawId: string) {
  const parsed = id.safeParse(rawId);
  if (!parsed.success) return Promise.resolve(notFound(kind));
  return readPayment(request, async ({ supabase }: Session) =>
    resourcePaymentTarget(supabase, kind, parsed.data),
  );
}

export function startResourcePayment(request: Request, kind: Kind, rawId: string) {
  const parsed = id.safeParse(rawId);
  if (!parsed.success) return Promise.resolve(notFound(kind));
  return startPayment(request, async ({ supabase }: Session) => {
    const target = resourcePaymentTarget(supabase, kind, parsed.data);
    /* Paid already: say so, rather than a refusal to pay twice. */
    const current = await target.readState();
    if (current instanceof Response) return current;
    if (current.status === 'paid')
      return Response.json(
        { status: 'paid', ...(current.reference ? { reference: current.reference } : {}) },
        { headers },
      );
    return target;
  });
}
