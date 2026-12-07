import 'server-only';

import { randomUUID } from 'node:crypto';

import type { Offering } from '@/components/merchant/offerings/model';
import { isBookedSchema } from '@/components/merchant/offerings/model';
import { schemas } from '@/components/merchant/offerings/schemas';
import {
  bookingEngineEnabledForMerchant,
  bootstrapMerchantBooking,
  forwardBookingRequest,
} from '@/lib/booking/bridge';
import {
  engineOfferingInput,
  engineResourceInput,
  resourceKindsFor,
  sessionOccurrenceInput,
  specialistPlan,
  tableReservationSetup,
  type EngineConfiguration,
} from '@/lib/booking/engine-offering';
import { getBookingProfile } from '@nexg/booking-config/profiles';

import { merchantBookingIdentity } from '@/lib/booking/identity';
import { merchantBookingBootstrapIdentity } from '@/lib/booking/onboarding-bootstrap';

/**
 * Publishing a booked offering in the offerings editor creates its booking
 * engine offering (gap 7, 3 Dec 2026): the business no longer links it by
 * hand. Only for a booked type (isBookedSchema), only where the engine is on
 * for the business, and only once (an item already linked keeps its link).
 *
 * It reuses the business's first active engine resource of the right kind, or
 * adds one, creates the offering and, for a dated session, publishes it. It
 * never throws: the answer says what happened, so publishing the item itself
 * is never undone by the engine.
 */
export type EngineLink =
  | { linked: true; offeringId: string }
  | {
      linked: false;
      reason: 'not_booked' | 'engine_off' | 'not_allowed' | 'failed';
      message?: string;
    };

const ORIGIN = 'https://www.nexgapp.com';

interface Problem {
  title?: string;
  type?: string;
}

export async function linkOfferingToEngine(item: Offering): Promise<EngineLink> {
  if (!isBookedSchema(item.schemaId)) return { linked: false, reason: 'not_booked' };
  if (item.bookingOfferingId) return { linked: true, offeringId: item.bookingOfferingId };
  const schema = schemas[item.schemaId];
  if (!schema) return { linked: false, reason: 'not_booked' };
  try {
    const identity = await merchantBookingIdentity();
    if (!identity) return { linked: false, reason: 'not_allowed' };
    if (!bookingEngineEnabledForMerchant(identity.businessId, process.env))
      return { linked: false, reason: 'engine_off' };

    const call = async <T>(method: string, parts: string[], body?: unknown) => {
      const response = await forwardBookingRequest(
        new Request(`${ORIGIN}/api/merchant/booking/${parts.join('/')}`, {
          method,
          headers: {
            origin: ORIGIN,
            accept: 'application/json',
            ...(body === undefined
              ? {}
              : { 'content-type': 'application/json', 'idempotency-key': randomUUID() }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
        parts,
        identity,
        'merchant',
      );
      const data = (await response.json().catch(() => null)) as T & Problem;
      return { ok: response.ok, data };
    };

    // A workspace not started yet is started from the business's approved application.
    let workspace = await call<{
      resources?: { id: string; kind: string; active?: boolean }[];
      configuration?: EngineConfiguration;
    }>('GET', ['workspace']);
    if (!workspace.ok && workspace.data?.type?.endsWith('initialization_required')) {
      const owner = await merchantBookingBootstrapIdentity(identity);
      if (!owner) return { linked: false, reason: 'not_allowed' };
      await bootstrapMerchantBooking(owner);
      workspace = await call('GET', ['workspace']);
    }
    if (!workspace.ok) return { linked: false, reason: 'failed', message: workspace.data?.title };

    const resourceIds: string[] = [];
    for (const kind of resourceKindsFor(schema.model)) {
      const existing = (workspace.data.resources ?? []).find(
        (r) => r.kind === kind && r.active !== false && kind !== 'capacity_pool',
      );
      if (existing) resourceIds.push(existing.id);
      else {
        const made = await call<{ id?: string }>(
          'POST',
          ['resources'],
          engineResourceInput(item, kind),
        );
        if (!made.ok || !made.data?.id)
          return { linked: false, reason: 'failed', message: made.data?.title };
        resourceIds.push(made.data.id);
      }
    }

    /* Gap 13: a restaurant (food on the cart) that lists a table opens table bookings too. */
    const configuration = workspace.data.configuration;
    if (
      schema.model === 'SPACE_RESERVATION' &&
      configuration?.subcategoryId &&
      getBookingProfile(configuration.subcategoryId)?.defaultModelId !== 'SPACE_RESERVATION'
    ) {
      const setup = tableReservationSetup(configuration, identity.businessId, item, resourceIds);
      if (setup) {
        const saved = await call('PUT', ['configuration'], setup);
        if (!saved.ok) return { linked: false, reason: 'failed', message: saved.data?.title };
      }
    }

    /* Gap 8: a specialist workflow (tour, laundry, made-to-order, membership, freight, service
       job) gets its typed setup and the resources it names, so the business can accept and run it. */
    let specialistSetup: Record<string, unknown> | undefined;
    const plan = specialistPlan(item, schema.model);
    if (plan) {
      const ids: Record<string, string> = {};
      for (const need of plan.needs) {
        const reusable = need.role === 'staff' || need.role === 'vehicle' || need.role === 'guide';
        const existing = reusable
          ? (workspace.data.resources ?? []).find(
              (r) => r.kind === need.input.kind && r.active !== false,
            )
          : undefined;
        if (existing) ids[need.role] = existing.id;
        else {
          const made = await call<{ id?: string }>('POST', ['resources'], need.input);
          if (!made.ok || !made.data?.id)
            return { linked: false, reason: 'failed', message: made.data?.title };
          ids[need.role] = made.data.id;
        }
      }
      let companionId: string | undefined;
      if (plan.companion) {
        const companion = await call<{ id?: string }>('POST', ['offerings'], plan.companion(ids));
        if (!companion.ok || !companion.data?.id)
          return { linked: false, reason: 'failed', message: companion.data?.title };
        companionId = companion.data.id;
      }
      specialistSetup = plan.setup(ids, companionId);
    }

    const offering = await call<{ id?: string; version?: number }>(
      'POST',
      ['offerings'],
      engineOfferingInput(item, schema.model, resourceIds, specialistSetup),
    );
    if (!offering.ok || !offering.data?.id)
      return { linked: false, reason: 'failed', message: offering.data?.title };

    // A dated session, or a shared tour's departure, opens to book.
    if (schema.model === 'SESSION_CAPACITY' || schema.model === 'TOUR') {
      const occurrence = sessionOccurrenceInput(item, offering.data.version ?? 1);
      if (occurrence)
        await call('POST', ['offerings', offering.data.id, 'occurrences'], occurrence);
    }
    return { linked: true, offeringId: offering.data.id };
  } catch {
    return { linked: false, reason: 'failed' };
  }
}
