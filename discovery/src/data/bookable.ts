import { useEffect, useState } from 'react';
import type { OfferingAnswers } from './itemSheet';

/*
 * Booking and asking for real (owner, 2 Dec 2026). The owner's rule (11 Nov 2026) decides each item by what the
 * merchant listed: a priced product goes in the cart, a bookable resource is booked, and anything else is a request
 * for a price sent to the business itself.
 *
 * Both talk to the NexG website that serves Discovery: GET /api/public/booking-resources/{merchantId} lists what can
 * be booked, /book/{merchantId}?resource={id} books it, and POST /api/quote-requests sends a request to the
 * business's Requests inbox. Standalone Discovery has neither route, so nothing shows as bookable there and a request
 * says it could not be sent.
 */

export interface BookableResource { id: string; itemId: string | null; name: string }

const cache = new Map<string, Promise<BookableResource[]>>();

/** The merchant's bookable resources, read once per page load (an empty list when the website can't say). */
export function bookableResources(merchantId: string): Promise<BookableResource[]> {
  let read = cache.get(merchantId);
  if (!read) {
    read = fetch(`/api/public/booking-resources/${encodeURIComponent(merchantId)}`, { headers: { accept: 'application/json' } })
      .then((response) => (response.ok ? response.json() : { resources: [] }))
      .then((body: { resources?: unknown }) => (Array.isArray(body.resources) ? body.resources : [])
        .filter((r): r is BookableResource => typeof r === 'object' && r !== null && typeof (r as BookableResource).id === 'string'))
      .catch(() => {
        cache.delete(merchantId);
        return [];
      });
    cache.set(merchantId, read);
  }
  return read;
}

/** The resource that books this item, once the read answers. */
export function useBookableResource(merchantId: string, itemId: string): string | undefined {
  const [resource, setResource] = useState<string>();
  useEffect(() => {
    let live = true;
    setResource(undefined);
    void bookableResources(merchantId).then((list) => {
      if (live) setResource(list.find((r) => r.itemId === itemId)?.id);
    });
    return () => { live = false; };
  }, [merchantId, itemId]);
  return resource;
}

/** Whether the store has anything to book on NexG itself. */
export function useStoreBookable(merchantId: string): boolean {
  const [any, setAny] = useState(false);
  useEffect(() => {
    let live = true;
    setAny(false);
    void bookableResources(merchantId).then((list) => { if (live) setAny(list.length > 0); });
    return () => { live = false; };
  }, [merchantId]);
  return any;
}

/** The website's booking page for one resource (or the store's list). */
export const bookHref = (merchantId: string, resourceId?: string) =>
  `/book/${encodeURIComponent(merchantId)}${resourceId ? `?resource=${encodeURIComponent(resourceId)}` : ''}`;

export interface RequestOutcome { ok: boolean; message: string; signIn?: boolean }

/** Sends a request for a price to the business (its Requests inbox in the merchant portal). */
export async function sendQuoteRequest(merchant: { id: string; name: string }, item: { id: string; name: string }, answers: OfferingAnswers): Promise<RequestOutcome> {
  try {
    const response = await fetch('/api/quote-requests', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ merchantId: merchant.id, merchantName: merchant.name, itemId: item.id, itemName: item.name, answers }),
    });
    const result = (await response.json().catch(() => ({}))) as { ok?: boolean; message?: string; signIn?: boolean };
    if (result.ok) return { ok: true, message: result.message ?? `Sent to ${merchant.name}. They reply with a price.` };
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
