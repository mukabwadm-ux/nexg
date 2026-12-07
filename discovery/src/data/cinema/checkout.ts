import type { Showing } from './cinema';

/**
 * Booking cinema seats from Discovery on the NexG website (gap 14, 3 Dec 2026): NexG asks the cinema's system to
 * hold the seats, keeps them for the payment, then opens Paystack's checkout for the hold's total. The seats are
 * booked only once the cinema confirms after the payment; the customer's account shows the booking.
 *
 * Same-origin calls with the website's session cookie:
 *   POST /api/customer/cinema/holds                      {showingId, seats, expectedTotalMinor, requestId}
 *   POST /api/customer/cinema/holds/{holdId}/pay         keeps the seats for the payment
 *   POST /api/customer/checkout/cinema/{holdId}/payment  {method: 'card'}: Paystack's page, M-Pesa there too
 */
export type SeatCheckout =
  | { kind: 'paying'; url: string }
  | { kind: 'sign_in'; url: string }
  | { kind: 'failed'; message: string };

const FAILED = 'The seats couldn’t be booked. Try again shortly.';

async function post(fetchImpl: typeof fetch, path: string, body?: unknown) {
  const response = await fetchImpl(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { accept: 'application/json', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  return { status: response.status, ok: response.ok, data };
}

/** Where to sign in and come back to this page. */
export function signInHref(here: string): string {
  return `/sign-in?next=${encodeURIComponent(here)}`;
}

export async function bookSeats(
  showing: Pick<Showing, 'id'>,
  seats: string[],
  /** The total as Discovery shows it, in shillings. */
  total: number,
  here: string,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<SeatCheckout> {
  try {
    const held = await post(fetchImpl, '/api/customer/cinema/holds', {
      showingId: showing.id,
      seats,
      expectedTotalMinor: Math.round(total * 100),
      requestId: globalThis.crypto.randomUUID(),
    });
    if (held.status === 401) return { kind: 'sign_in', url: signInHref(here) };
    const message = (answer: typeof held) =>
      typeof answer.data?.title === 'string' ? answer.data.title : FAILED;
    const holdId = typeof held.data?.holdId === 'string' ? held.data.holdId : typeof held.data?.id === 'string' ? held.data.id : null;
    if (!held.ok || !holdId) return { kind: 'failed', message: message(held) };
    const kept = await post(fetchImpl, `/api/customer/cinema/holds/${encodeURIComponent(holdId)}/pay`);
    if (!kept.ok) return { kind: 'failed', message: message(kept) };
    const paying = await post(fetchImpl, `/api/customer/checkout/cinema/${encodeURIComponent(holdId)}/payment`, { method: 'card' });
    const url = typeof paying.data?.url === 'string' ? paying.data.url : null;
    if (!paying.ok || !url) return { kind: 'failed', message: message(paying) };
    return { kind: 'paying', url };
  } catch {
    return { kind: 'failed', message: FAILED };
  }
}
