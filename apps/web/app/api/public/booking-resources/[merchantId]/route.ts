import { z } from 'zod';

import { createPublicClient } from '@/lib/supabase/public';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
/* Next 14 would otherwise keep supabase-js's fetch in its Data Cache for good. */
export const fetchCache = 'force-no-store';

/**
 * What a store's customers can book on NexG itself (bookable_resource,
 * 20270385000100): each active resource and the catalogue item it books.
 * Discovery's item sheet reads it to show Book instead of a request (owner's
 * rule: a bookable resource shows Book). Public rows only, through the anon
 * key and the resource's own public-read policy (live businesses only).
 *
 *   GET /api/public/booking-resources/{merchantId}
 *   → {resources: [{id, itemId, name, model, priceCents, priceUnit}]}
 */
const id = z.string().uuid();

export async function GET(_request: Request, { params }: { params: { merchantId: string } }) {
  const merchant = id.safeParse(params.merchantId);
  if (!merchant.success) return Response.json({ resources: [] }, { status: 404 });
  const { data, error } = await (
    createPublicClient() as unknown as {
      from: (t: string) => {
        select: (c: string) => {
          eq: (
            c: string,
            v: unknown,
          ) => {
            eq: (
              c: string,
              v: unknown,
            ) => {
              limit: (n: number) => PromiseLike<{ data: unknown; error: unknown }>;
            };
          };
        };
      };
    }
  )
    .from('bookable_resource')
    .select('id, catalogue_item_id, name, model, price_cents, price_unit')
    .eq('merchant_id', merchant.data)
    .eq('active', true)
    .limit(500);
  if (error) {
    return Response.json(
      { resources: [] },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  const rows = (data ?? []) as {
    id: string;
    catalogue_item_id: string | null;
    name: string;
    model: string;
    price_cents: number | null;
    price_unit: string;
  }[];
  return Response.json(
    {
      resources: rows.map((r) => ({
        id: r.id,
        itemId: r.catalogue_item_id,
        name: r.name,
        model: r.model,
        priceCents: r.price_cents,
        priceUnit: r.price_unit,
      })),
    },
    { headers: { 'Cache-Control': 'public, max-age=30, s-maxage=60, stale-while-revalidate=300' } },
  );
}
