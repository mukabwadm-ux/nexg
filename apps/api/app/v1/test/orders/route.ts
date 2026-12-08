/**
 * POST /v1/test/orders
 *
 * Places a test customer order with a test key, as if a customer had ordered
 * from the shop on NexG, so a till or ERP can practise POST
 * /v1/orders/{id}/start, /ready and /decline before it goes live. With no
 * items it takes up to two from the merchant's own catalogue; it is paid by
 * M-Pesa unless the body says otherwise, and prepared at the main branch.
 *
 * The database holds every rule (rpc_order_customer_api_test,
 * 20270392000100): a test key with merchant_write, bound to a merchant, and
 * that merchant's own items, variants and branches only. It sends
 * booking.created to the merchant's test endpoints. No real order, customer,
 * stock or money is touched.
 */
import { NextResponse } from 'next/server';

import { privateHeaders } from '@/lib/cache';
import { jsonError, withErrorEnvelope } from '@/lib/http';
import { SANDBOX_CUSTOMER_ORDER_FUNCTION, sandboxMover } from '@/lib/orders';
import { authorize } from '@/lib/reservation-routes';
import { sandboxError } from '@/lib/sandbox-route';
import { ApiOrder, TestCustomerOrderRequest } from '@nexg/contracts/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withErrorEnvelope(async (request: Request) => {
  const auth = await authorize(request, 'merchant_write', 'merchant_write', 'place test orders');
  if (auth instanceof Response) return auth;
  const { credential, rate } = auth;
  if (credential.environment !== 'test') {
    return jsonError(
      'not_found',
      'Only a test key places test orders. Real orders come from customers on NexG.',
      { status: 403 },
    );
  }

  // Every field is optional, so an empty body is a whole order.
  const text = await request.text();
  let raw: unknown = {};
  if (text.trim() !== '') {
    try {
      raw = JSON.parse(text);
    } catch {
      return jsonError('invalid_request', 'The body must be a JSON object, or empty.', {
        fields: { body: 'Send JSON.' },
      });
    }
  }
  const body = TestCustomerOrderRequest.safeParse(raw);
  if (!body.success) {
    const fields: Record<string, string> = {};
    for (const issue of body.error.issues) {
      if (issue.code === 'unrecognized_keys') {
        for (const key of issue.keys) fields[key] = 'Not a field this endpoint takes.';
      } else {
        fields[issue.path.join('.') || 'body'] = issue.message;
      }
    }
    return jsonError(
      'invalid_request',
      'A test order takes items, fulfilment, payment_method, paid and branch_id, all optional.',
      { fields },
    );
  }
  if (body.data.payment_method === 'cash_on_delivery' && body.data.paid === true) {
    return jsonError('invalid_request', 'Cash on delivery is paid when it arrives, not up front.', {
      fields: { paid: 'Leave it out, or false, with cash_on_delivery.' },
    });
  }

  const { data, error } = await sandboxMover().rpc(SANDBOX_CUSTOMER_ORDER_FUNCTION, {
    p_api_key: credential.rawKey,
    p_order: body.data,
  });
  if (error) {
    // P0005: too many test orders kept at once.
    if (error.code === 'P0005') return jsonError('conflict', error.message);
    return sandboxError(error, 'The test order could not be placed.');
  }
  const result = (Array.isArray(data) ? data[0] : data) as { ok?: boolean; order?: unknown } | null;
  const order = ApiOrder.safeParse(result?.order);
  if (result?.ok !== true || !order.success) {
    return jsonError('internal_error', 'The test order could not be read back.', {
      detail: order.success ? result : order.error.issues,
    });
  }
  return NextResponse.json(
    { ok: true, data: { order: order.data }, meta: { api_version: 'v1' as const } },
    { status: 201, headers: privateHeaders(rate, credential) },
  );
});
