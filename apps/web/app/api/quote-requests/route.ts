import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { createClient } from '@/lib/supabase/server';

/**
 * A customer asks a business for a price: an unpriced item, an airport
 * transfer (a quote per trip, owner 2 Dec 2026), a service quoted after review,
 * or any request from Discovery's item sheet.
 *
 * The request goes to the business itself (rpc_quote_request_create,
 * 20270385000100): it lands in the merchant portal's Requests inbox, the
 * business's team is told, and the business replies with a price or declines.
 * The customer follows it under Account > Requests and pays the price there.
 * (Until 2 Dec 2026 a request became a NexG support ticket the business never
 * saw.)
 */
const body = z.object({
  merchantId: z.string().uuid(),
  merchantName: z.string().trim().max(200).optional(),
  itemId: z.string().trim().max(100).optional(),
  itemName: z.string().trim().min(1).max(200),
  answers: z.record(z.unknown()).default({}),
});

const uuid = z.string().uuid();

/** Only short plain answers are kept: text, numbers and yes/no, under known-sized keys. */
function cleanAnswers(answers: Record<string, unknown>) {
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(answers).slice(0, 30)) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(key)) continue;
    if (typeof value === 'string') {
      const text = value.trim().slice(0, 1000);
      if (text) out[key] = text;
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      out[key] = value;
    } else if (typeof value === 'boolean') {
      out[key] = value;
    }
  }
  return out;
}

export async function POST(request: NextRequest) {
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json(
      { ok: false, message: 'Check the request and try again.' },
      { status: 400 },
    );

  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user)
    return NextResponse.json(
      {
        ok: false,
        signIn: true,
        message: 'Sign in, or continue as a guest, to send your request.',
      },
      { status: 401 },
    );

  const { merchantId, itemId, itemName, answers } = parsed.data;
  const item = uuid.safeParse(itemId);
  const { data, error } = await (
    supabase.rpc as unknown as (
      fn: string,
      args: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: { message: string } | null }>
  )('rpc_quote_request_create', {
    p_merchant_id: merchantId,
    p_item_id: item.success ? item.data : null,
    p_item_name: itemName,
    p_answers: cleanAnswers(answers),
  });
  if (error) return NextResponse.json({ ok: false, message: error.message }, { status: 422 });

  const reference = (data as { reference?: string } | null)?.reference ?? null;
  return NextResponse.json({
    ok: true,
    reference,
    message: `Sent${reference ? ` (${reference})` : ''}. The business replies with a price; follow it under Account > Requests.`,
  });
}
