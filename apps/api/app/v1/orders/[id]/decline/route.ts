/**
 * POST /v1/orders/{id}/decline
 *
 * The shop cannot take an order it has not started: the customer is told why,
 * and a paid order is refunded in full at once, as the merchant portal's
 * Decline does. See lib/order-steps.ts.
 */
import { withErrorEnvelope } from '@/lib/http';
import { orderStep } from '@/lib/order-steps';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withErrorEnvelope(
  async (request: Request, { params }: { params: { id: string } }) =>
    orderStep(request, params.id, 'decline'),
);
