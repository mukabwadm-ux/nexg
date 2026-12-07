/**
 * POST /v1/orders/{id}/start
 *
 * The shop starts preparing a customer's paid order, as the merchant portal's
 * Start does. See lib/order-steps.ts.
 */
import { withErrorEnvelope } from '@/lib/http';
import { orderStep } from '@/lib/order-steps';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withErrorEnvelope(
  async (request: Request, { params }: { params: { id: string } }) =>
    orderStep(request, params.id, 'start'),
);
