import type { CatalogItem } from '../providers/DiscoveryProvider';
import type { OfferingAnswers } from './itemSheet';

/*
 * Booking through the booking engine (owner, 2 Dec 2026: every booking and quote runs through the engine). The rule
 * per item (11 Nov 2026): a priced product goes in the cart, an item the business linked to an engine offering is
 * booked there (Book), and anything else asks the business for a price.
 *
 * Booking opens the NexG website's booking page for that offering: /book/{merchantId}?offering={id}&item={itemId}.
 * Standalone Discovery has no such page, but the link is still where the booking lives.
 */

/** The engine offering an item opens, when the business linked one. */
export const engineOffering = (item: Pick<CatalogItem, 'bookingOfferingId'>) => item.bookingOfferingId;

/** The website's booking page: the store's offerings, or one offering (and the catalogue item it came from). */
export function bookHref(merchantId: string, offeringId?: string, itemId?: string): string {
  const query = new URLSearchParams();
  if (offeringId) query.set('offering', offeringId);
  if (itemId) query.set('item', itemId);
  const tail = query.toString();
  return `/book/${encodeURIComponent(merchantId)}${tail ? `?${tail}` : ''}`;
}

export interface RequestOutcome { ok: boolean; message: string; signIn?: boolean }

/** Sends a request for a price for an item with no engine offering yet. */
export async function sendQuoteRequest(merchant: { id: string; name: string }, item: { id: string; name: string }, answers: OfferingAnswers): Promise<RequestOutcome> {
  try {
    const response = await fetch('/api/quote-requests', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ merchantId: merchant.id, merchantName: merchant.name, itemId: item.id, itemName: item.name, answers }),
    });
    const result = (await response.json().catch(() => ({}))) as { ok?: boolean; message?: string; signIn?: boolean };
    if (result.ok) return { ok: true, message: result.message ?? `Sent to ${merchant.name}.` };
    return {
      ok: false, signIn: result.signIn,
      message: result.signIn
        ? 'Sign in to send your request. It is saved on this device in the meantime.'
        : result.message ?? 'Your request could not be sent. It is saved on this device; try again.',
    };
  } catch {
    return { ok: false, message: 'Your request could not be sent. It is saved on this device; try again.' };
  }
}
