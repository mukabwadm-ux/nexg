/**
 * POST /v1/orders/{id}/start, /ready and /decline: a shop's own till or ERP
 * takes the steps the merchant portal takes on a customer's NexG order.
 *
 * The database holds every rule (rpc_order_step_api, 20270390000100): a live
 * key with merchant_write, its own merchant's customer orders only, paid
 * before it starts, started before it is ready, declined only before it
 * starts and with a reason, a paid order refunded in full at once. The same
 * step twice answers 200 with changed false, so a retry is safe and no
 * Idempotency-Key is needed. order events (booking.status_changed and
 * booking.stage_changed) go to the merchant's endpoints as for any change.
 *
 * A test key takes the same steps on its test customer orders
 * (rpc_order_step_api_test, 20270392000100), with the same rules and answers;
 * its events go to the test endpoints.
 */
import { NextResponse } from 'next/server';

import { authenticate, enforceRateLimit, requireScope, API_SCOPES, ApiAuthError } from './auth';
import { privateHeaders } from './cache';
import { jsonError } from './http';
import { ORDER_STEP_FUNCTION, TEST_ORDER_STEP_FUNCTION, orderStepper } from './orders';
import { OrderDecline, Uuid } from '@nexg/contracts/api';

/** The database's refusal hints that mean "not now": the order is somewhere else. */
const NOT_NOW = new Set(['wrong_stage', 'awaiting_payment', 'prompt_open']);

export async function orderStep(
  request: Request,
  id: string,
  step: 'start' | 'ready' | 'decline',
): Promise<Response> {
  let credential;
  let rate;
  try {
    credential = await authenticate(request);
    requireScope(credential, API_SCOPES.merchant_write);
    rate = await enforceRateLimit(credential, request, 'merchant_write');
  } catch (e) {
    if (e instanceof ApiAuthError) {
      return jsonError(e.code, e.message, { status: e.status, retryAfter: e.retryAfter });
    }
    return jsonError('internal_error', 'Something went wrong on our side.', { status: 500 });
  }
  if (credential.merchantId === null) {
    return jsonError('not_found', 'This key is not bound to a merchant, so it has no orders.', {
      status: 403,
    });
  }
  if (!Uuid.safeParse(id).success) {
    return jsonError('invalid_request', 'Invalid order ID', {
      fields: { id: 'An order id is a UUID: the order_id from GET /v1/orders.' },
    });
  }

  // start and ready take no body; decline takes its reason.
  const text = await request.text();
  let body: unknown = {};
  if (text.trim() !== '') {
    try {
      body = JSON.parse(text);
    } catch {
      return jsonError('invalid_request', 'The body must be a JSON object, or empty.', {
        fields: { body: 'Send JSON.' },
      });
    }
  }
  let reason: string | null = null;
  let note: string | null = null;
  if (step === 'decline') {
    const parsed = OrderDecline.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        'invalid_request',
        'Send a reason: out_of_stock, closing, too_busy, cannot_deliver or other (with a note of up to 300 characters).',
        {
          fields: Object.fromEntries(
            parsed.error.issues.map((issue) => [issue.path.join('.') || 'body', issue.message]),
          ),
        },
      );
    }
    if (parsed.data.reason === 'other' && !parsed.data.note?.trim()) {
      return jsonError('invalid_request', 'Say why in note, so the customer knows.', {
        fields: { note: 'Required when the reason is other.' },
      });
    }
    reason = parsed.data.reason;
    note = parsed.data.note ?? null;
  } else if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body as object).length > 0
  ) {
    return jsonError('invalid_request', `${step} takes no body: send nothing, or {}.`);
  }

  // A test key steps its test customer orders (POST /v1/test/orders), under the same rules.
  const fn = credential.environment === 'test' ? TEST_ORDER_STEP_FUNCTION : ORDER_STEP_FUNCTION;
  const { data, error } = await orderStepper().rpc(fn, {
    p_api_key: credential.rawKey,
    p_order_id: id,
    p_step: step,
    p_reason: reason,
    p_note: note,
  });

  if (error) {
    const hint = (error as { hint?: string }).hint ?? '';
    if (error.code === 'P0002') return jsonError('not_found', 'Order not found');
    if (error.code === '22023') {
      return NOT_NOW.has(hint)
        ? jsonError('conflict', error.message)
        : jsonError('invalid_request', error.message);
    }
    if (error.code === '42501') {
      const keyRefused = error.message.startsWith('That API key is not valid');
      return jsonError('not_found', error.message, { status: keyRefused ? 401 : 403 });
    }
    return jsonError('internal_error', 'The order could not be changed.', { detail: error });
  }

  const result = (Array.isArray(data) ? data[0] : data) as {
    ok?: boolean;
    changed?: unknown;
    order?: unknown;
    previous_status?: unknown;
    refund_cents?: unknown;
    rider_search?: unknown;
  } | null;
  if (
    result?.ok !== true ||
    typeof result.changed !== 'boolean' ||
    !result.order ||
    typeof result.previous_status !== 'string'
  ) {
    return jsonError('internal_error', 'The order could not be read back.', { detail: result });
  }

  return NextResponse.json(
    {
      ok: true,
      data: {
        order: result.order,
        changed: result.changed,
        previous_status: result.previous_status,
        ...(step === 'decline' ? { refund_cents: Number(result.refund_cents ?? 0) } : {}),
        ...(step === 'ready' ? { rider_search: result.rider_search === true } : {}),
      },
      meta: { api_version: 'v1' as const },
    },
    { headers: privateHeaders(rate, credential) },
  );
}
