/**
 * POST /v1/reservations/[id]/steps
 *
 * One step of a specialist booking's own workflow: a tour, laundry pickup and
 * return, made to order, a membership, freight or a service job. The step is
 * one of the reservation's workflow.next_steps; the engine turns it into the
 * merchant console's command and its workflow rules decide
 * (apps/booking-engine/src/api-platform.ts, platformStep). Needs
 * expected_version and an Idempotency-Key. A test key steps a test workflow
 * booking (POST /v1/test/reservations with a workflow offering_model) under
 * the same shared rules (lib/sandbox-workflow.ts).
 */
import { withErrorEnvelope } from '@/lib/http';
import { reservationAction } from '@/lib/reservation-routes';
import { ReservationStep } from '@nexg/contracts/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withErrorEnvelope(
  async (request: Request, { params }: { params: { id: string } }) =>
    reservationAction(request, params.id, 'steps', ReservationStep),
);
