/**
 * POST /v1/orders/{id}/ready
 *
 * The order is packed: NexG starts looking for a rider, as the merchant
 * portal's Ready does. See lib/order-steps.ts.
 */
import { withErrorEnvelope } from '@/lib/http';
import { orderStep } from '@/lib/order-steps';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withErrorEnvelope(
  async (request: Request, { params }: { params: { id: string } }) =>
    orderStep(request, params.id, 'ready'),
);
