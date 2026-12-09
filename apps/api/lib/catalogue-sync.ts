import { NextResponse } from 'next/server';
import type { z } from 'zod';

import { authenticate, enforceRateLimit, requireScope, API_SCOPES, ApiAuthError } from './auth';
import { privateHeaders } from './cache';
import { CATALOGUE_FUNCTIONS, catalogueClient, issueFields } from './catalogue';
import { jsonError } from './http';

/**
 * PUT /v1/catalog/items and PUT /v1/catalog/stock: a shop's own system
 * sends its products, or its branches' stock, by its own product codes.
 *
 * The database holds every rule (rpc_catalogue_items_sync_api and
 * rpc_catalogue_stock_set_api, 20270393000100): the key decides the merchant
 * and, for a branch key, the branch; all or nothing; a live key saves and
 * audits, a test key checks everything and saves nothing. This module checks
 * the body's shape first, so a malformed one costs no database round trip,
 * and turns the database's refusals into the API's errors.
 */
export async function catalogueSync<S extends z.ZodTypeAny>(
  request: Request,
  options: {
    fn: typeof CATALOGUE_FUNCTIONS.sync | typeof CATALOGUE_FUNCTIONS.stock;
    schema: S;
    /** The body's one field, which is also the database argument's content. */
    list: 'items' | 'stock';
    help: string;
    allowed: string;
  },
): Promise<Response> {
  let credential;
  let rate;
  try {
    credential = await authenticate(request);
    requireScope(credential, API_SCOPES.catalogue_write);
    rate = await enforceRateLimit(credential, request, 'catalogue_write');
  } catch (e) {
    if (e instanceof ApiAuthError) {
      return jsonError(e.code, e.message, { status: e.status, retryAfter: e.retryAfter });
    }
    return jsonError('internal_error', 'Something went wrong on our side.', { status: 500 });
  }

  if (credential.merchantId === null) {
    return jsonError(
      'not_found',
      'This key is not bound to a merchant, so it has no catalogue to change.',
      { status: 403 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError('invalid_request', 'The body must be a JSON object.', {
      fields: { body: options.help },
    });
  }

  const parsed = options.schema.safeParse(body);
  if (!parsed.success) {
    return jsonError('invalid_request', options.help, {
      fields: issueFields(parsed.error, options.allowed),
    });
  }
  const list = (parsed.data as Record<string, unknown>)[options.list];

  const { data, error } = await catalogueClient().rpc(options.fn, {
    p_api_key: credential.rawKey,
    [options.fn === CATALOGUE_FUNCTIONS.sync ? 'p_items' : 'p_lines']: list,
  });

  if (error) {
    // 22023: a value the database refused; the message says which item and rule.
    if (error.code === '22023') return jsonError('invalid_request', error.message);
    // 23505: a code another product already has.
    if (error.code === '23505') return jsonError('conflict', error.message, { status: 409 });
    // P0002: codes the business has no product for; nothing was saved.
    if (error.code === 'P0002') return jsonError('not_found', error.message, { status: 404 });
    // 42501: refused (the key, its scope, its branch, or NexG has not confirmed the connection).
    if (error.code === '42501') {
      const keyRefused = error.message.startsWith('That API key is not valid');
      return jsonError('not_found', error.message, { status: keyRefused ? 401 : 403 });
    }
    return jsonError('internal_error', 'The catalogue could not be updated.', { detail: error });
  }

  const result = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
  if (result?.ok !== true || typeof result.applied !== 'boolean') {
    return jsonError('internal_error', 'The catalogue could not be read back.', { detail: result });
  }
  const { ok: _ok, ...rest } = result;
  return NextResponse.json(
    { ok: true, data: rest, meta: { api_version: 'v1' as const } },
    { headers: privateHeaders(rate, credential) },
  );
}
