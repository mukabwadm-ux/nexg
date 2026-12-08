/**
 * POST /v1/test/reservations/[id]/pay
 *
 * The customer pays a test reservation's total, as they would through NexG:
 * an accepted quote, or a workflow once a step has set its price, so the
 * steps that wait for payment can go on. A booking with no workflow that is
 * still waiting is confirmed, as a paid customer booking is. Paying again
 * changes nothing (changed false). No money moves; reservation.updated or
 * reservation.status_changed goes to the merchant's test endpoints.
 */
import { jsonError, withErrorEnvelope } from '@/lib/http';
import {
  SANDBOX,
  answer,
  authorize,
  sandbox,
  sandboxRefusal,
  sandboxReservation,
} from '@/lib/reservation-routes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const POST = withErrorEnvelope(
  async (request: Request, { params }: { params: { id: string } }) => {
    const auth = await authorize(
      request,
      'merchant_write',
      'merchant_write',
      'pay test reservations',
    );
    if (auth instanceof Response) return auth;
    const { credential, rate } = auth;
    if (credential.environment !== 'test') {
      return jsonError(
        'not_found',
        'Only a test key pays test reservations. Customers pay real ones through NexG.',
        { status: 403 },
      );
    }
    if (!UUID.test(params.id)) return jsonError('not_found', 'Reservation not found');
    const text = await request.text();
    if (text.trim() !== '' && text.trim() !== '{}') {
      return jsonError('invalid_request', 'pay takes no body: send nothing, or {}.');
    }

    const { data, error } = await sandbox().rpc(SANDBOX.pay, {
      p_api_key: credential.rawKey,
      p_id: params.id,
    });
    if (error) return sandboxRefusal(error);
    const paid = sandboxReservation(data);
    const result = (Array.isArray(data) ? data[0] : data) as { changed?: unknown } | null;
    if (!paid.success || typeof result?.changed !== 'boolean') {
      return jsonError('internal_error', 'The test reservation could not be read back.', {
        detail: paid.success ? result : paid.error.issues,
      });
    }
    return answer({ reservation: paid.data, changed: result.changed }, rate, credential);
  },
);
