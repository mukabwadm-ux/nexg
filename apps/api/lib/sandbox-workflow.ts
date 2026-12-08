/**
 * Workflows in the sandbox (20270392000100).
 *
 * A test reservation can be a tour, laundry, made to order, a membership,
 * freight or a service job. Its steps run on the same workflow rules the
 * booking engine runs (@nexg/booking-config's planSpecialistCommitment and
 * transitionSpecialist), so `workflow.next_steps` and every refusal match a
 * live booking of that kind. Around them the sandbox keeps only what the
 * engine adds that a developer needs to see:
 *
 * - the step body is read exactly as the engine reads it (api-platform.ts
 *   platformStep): customer_agreed for an acceptance, price_cents for a
 *   price, findings and parts_required for a diagnosis, and so on;
 * - a price step sets the booking's total, and the steps that wait for
 *   payment wait until POST /v1/test/reservations/{id}/pay.
 *
 * What it leaves out, because it needs a real calendar: holding staff,
 * vehicles and rooms, and the check that a step happens inside its booked
 * time. A sample setup stands in for the business's own.
 */
import {
  SPECIALIST_MODELS,
  planSpecialistCommitment,
  specialistPublicSummary,
  transitionSpecialist,
  type SpecialistModel,
  type SpecialistSetup,
  type SpecialistState,
  type SpecialistTransitionInput,
} from '@nexg/booking-config';

/** Steps only the customer takes; the engine leaves them out of the API too. */
const CUSTOMER_ONLY_STEPS = new Set(['RedeemEntitlement', 'BookEntitledOffering']);
/** Steps that record the customer's agreement to the current price. */
const ACCEPTANCE_STEPS = new Set([
  'AcceptTourScope',
  'AcceptLinkedScope',
  'AcceptProductionScope',
  'AcceptFreightQuote',
  'ActivateMembership',
  'ApproveProcessingPrice',
  'AcceptFixedScopeServiceJob',
  'ApproveServiceJob',
  // The customer agrees the diagnostic scope before the work is opened up.
  'StartDiagnosis',
]);
/** Steps that commit the business's resources and suppliers. */
const COMMITMENT_STEPS = new Set([
  'ConfirmTour',
  'ConfirmCollectionLeg',
  'CommitProduction',
  'ConfirmFreightBooking',
  'ConfirmServiceWorkSlot',
  'ConfirmServiceIntakeSlot',
  'ConfirmCustomerDropoffPromise',
]);
const QUOTE_STEPS = new Set(['IssueSpecialistQuote', 'IssueServiceQuote']);
/** Steps that need no note of what happened, as in the merchant portal. */
// A diagnosis starts on the customer's agreement and still records what was found.
const NO_NOTE_STEPS = new Set(
  [...ACCEPTANCE_STEPS, ...COMMITMENT_STEPS, 'ExpireMembership'].filter(
    (step) => step !== 'StartDiagnosis',
  ),
);
/** Where a workflow is under way without anything in the business's custody. */
const UNDER_WAY = new Set([
  'ON_TOUR',
  'IN_PRODUCTION',
  'PROCESSING',
  'IN_SERVICE',
  'DIAGNOSIS',
  'IN_TRANSIT',
]);

export function isWorkflowModel(model: string): model is SpecialistModel {
  return (SPECIALIST_MODELS as readonly string[]).includes(model);
}

/** A refusal, with the status the API answers. */
export class SandboxStepError extends Error {
  constructor(
    public status: 400 | 409,
    message: string,
  ) {
    super(message);
    this.name = 'SandboxStepError';
  }
}

/** What the API shows of a workflow (ApiReservationWorkflow). */
export interface WorkflowView {
  state: string;
  summary: string | null;
  next_steps: string[];
  scope_version: number | null;
}

function scopeVersion(state: SpecialistState): number | null {
  if (state.input.model === 'PRODUCTION_DUE') return state.input.specificationVersion;
  if (state.setup.model === 'TOUR') return state.setup.itineraryVersion;
  if (state.setup.model === 'ENTITLEMENT') return state.setup.planVersion;
  return state.setup.version;
}

export function workflowView(state: SpecialistState): WorkflowView {
  const summary = specialistPublicSummary(state);
  return {
    state: summary.state,
    summary: summary.summary || null,
    next_steps: [
      ...new Set(
        summary.availableCommands.filter(
          (step) => /^[A-Z][A-Za-z]{2,60}$/.test(step) && !CUSTOMER_ONLY_STEPS.has(step),
        ),
      ),
    ],
    scope_version: scopeVersion(state),
  };
}

/** The shared status a workflow's state means. */
export function workflowStatus(
  state: SpecialistState,
): 'requested' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled' {
  if (state.state === 'CANCELLED') return 'cancelled';
  if (['COMPLETED', 'CLOSED', 'EXPIRED'].includes(state.state)) return 'completed';
  if (state.custody === 'held' || UNDER_WAY.has(state.state)) return 'in_progress';
  if (state.approval || ['ACTIVE', 'PAUSED'].includes(state.state)) return 'confirmed';
  return 'requested';
}

/* ════════════════════════════════════════════════════════════ sample setups */

const SAMPLE_PRICE_CENTS: Record<SpecialistModel, number> = {
  TOUR: 1_500_000,
  LINKED_WINDOWS: 0, // priced after weighing
  PRODUCTION_DUE: 450_000,
  ENTITLEMENT: 600_000,
  FREIGHT: 0, // quoted after the cargo is reviewed
  SERVICE_JOB: 0, // priced by the quote after diagnosis
};

/** HH:MM tomorrow in Nairobi, with its offset, from a clock. */
function tomorrowAt(now: number, time: string): string {
  const nairobi = new Date(now + 3 * 3_600_000);
  nairobi.setUTCDate(nairobi.getUTCDate() + 1);
  return `${nairobi.toISOString().slice(0, 10)}T${time}:00+03:00`;
}

function sampleSetup(model: SpecialistModel): SpecialistSetup {
  const base = { version: 1, supplierComponents: [] };
  switch (model) {
    case 'TOUR':
      return {
        ...base,
        model,
        mode: 'private',
        itinerary: 'Nairobi National Park morning game drive',
        itineraryVersion: 1,
        resourceIds: ['test-guide', 'test-vehicle'],
        minimumParticipants: 1,
        maximumParticipants: 6,
      };
    case 'LINKED_WINDOWS':
      return {
        ...base,
        model,
        promiseMode: 'ASSESSMENT_REQUIRED',
        incomingMethod: 'MERCHANT_COLLECTION',
        outgoingMethod: 'MERCHANT_RETURN',
        incomingResourceIds: ['test-rider'],
        outgoingResourceIds: ['test-rider'],
        processingResourceId: 'test-laundry-kg',
        processingUnit: 'kg',
        quantityScale: 1,
        minimumProcessingMinutes: 60,
        maximumProcessingMinutes: 1440,
        calendarBasis: 'elapsed',
        workingDays: [0, 1, 2, 3, 4, 5, 6],
        opens: '00:00',
        closes: '23:59',
      };
    case 'PRODUCTION_DUE':
      return {
        ...base,
        model,
        capacityPoolId: 'test-bakery-jobs',
        capacityUnit: 'job',
        quantityScale: 0,
        preparationLeadMinutes: 60,
        cutoffLocalTime: '23:59',
        workingDays: [0, 1, 2, 3, 4, 5, 6],
        approvalMode: 'required',
        handoffResourceIds: [],
      };
    case 'ENTITLEMENT':
      return {
        ...base,
        model,
        planId: 'test-monthly-pass',
        planVersion: 1,
        scopeOfferingIds: ['test-class'],
        validity: { mode: 'relative_to_activation', duration: { value: 1, unit: 'month' } },
        credits: [],
        renewal: 'manual',
        creditCancellation: 'nonrefundable',
      };
    case 'FREIGHT':
      return {
        ...base,
        model,
        legs: [
          {
            id: 'nairobi-mombasa',
            origin: 'Nairobi',
            destination: 'Mombasa',
            resourceIds: ['test-truck', 'test-driver'],
            dimensions: [{ resourceId: 'test-truck-mass', unit: 'kg', scale: 0 }],
          },
        ],
        requiresDocuments: true,
        requiresClearance: false,
        finalMode: 'delivery',
      };
    case 'SERVICE_JOB':
      return {
        ...base,
        model,
        jobSchedulingMode: 'queue',
        assessmentMode: 'diagnosis_required',
        resourceIds: ['test-workshop'],
        durationMinutes: 60,
        partsRequired: false,
        partsEvidenceKind: 'authorized_manual_reference',
        custodyMode: 'customer_retains',
        custodyResourceIds: [],
        custodyDurationMinutes: 1440,
      };
  }
}

function sampleInput(model: SpecialistModel, now: number): Record<string, unknown> {
  switch (model) {
    case 'TOUR':
      return {
        model,
        itineraryVersion: 1,
        startTime: tomorrowAt(now, '06:00'),
        endTime: tomorrowAt(now, '12:00'),
      };
    case 'LINKED_WINDOWS':
      return {
        model,
        incoming: { startTime: tomorrowAt(now, '08:00'), endTime: tomorrowAt(now, '09:00') },
      };
    case 'PRODUCTION_DUE':
      return {
        model,
        specification: 'Two-tier birthday cake, blue icing, no nuts',
        specificationVersion: 1,
        productionStartTime: tomorrowAt(now, '08:00'),
        dueTime: tomorrowAt(now, '15:00'),
        workload: { quantityMinor: 1, unit: 'job', scale: 0 },
      };
    case 'ENTITLEMENT':
      return { model };
    case 'FREIGHT':
      return {
        model,
        cargoDescription: 'Twelve cartons of household goods',
        pieces: 12,
        cargo: [{ quantityMinor: 480, unit: 'kg', scale: 0 }],
        legs: [
          {
            id: 'nairobi-mombasa',
            startTime: tomorrowAt(now, '06:00'),
            endTime: tomorrowAt(now, '20:00'),
          },
        ],
      };
    case 'SERVICE_JOB':
      return { model, jobDescription: 'Laptop does not charge: check and repair' };
  }
}

/** A new test workflow booking of this kind, planned with the shared rules. */
export function planTestWorkflow(
  model: SpecialistModel,
  now = Date.now(),
): { state: SpecialistState; view: WorkflowView; total_cents: number } {
  const plan = planSpecialistCommitment({
    model,
    setup: sampleSetup(model),
    input: sampleInput(model, now),
    now,
  });
  return {
    state: plan.acceptedTerms,
    view: workflowView(plan.acceptedTerms),
    total_cents: SAMPLE_PRICE_CENTS[model],
  };
}

/* ════════════════════════════════════════════════════════════ taking a step */

export interface TestWorkflowRow {
  version: number;
  total_cents: number | null;
  paid_cents: number;
  payment_state: string;
  workflow_state: SpecialistState;
}

export interface StepBody {
  expected_version: number;
  step: string;
  note?: string;
  price_cents?: number;
  findings?: string;
  parts_required?: boolean;
  parts_reference?: string;
  supplier_references?: Array<{ component_id: string; reference: string }>;
  customer_agreed?: boolean;
  processing?: { starts_at: string; ends_at: string };
  return_window?: { starts_at: string; ends_at: string };
  workload?: number;
  cancelled_booking_id?: string;
}

function noteOf(value: unknown, name: string, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max)
    throw new SandboxStepError(400, `${name} is required: at most ${max} characters.`);
  return value.trim();
}

function windowOf(value: { starts_at: string; ends_at: string } | undefined, name: string) {
  if (!value || typeof value.starts_at !== 'string' || typeof value.ends_at !== 'string')
    throw new SandboxStepError(400, `${name} needs starts_at and ends_at.`);
  return { startTime: value.starts_at, endTime: value.ends_at };
}

/**
 * One step on a test workflow booking, as POST /v1/reservations/{id}/steps
 * takes it live: the new state, what the API shows of it, the status it means
 * and, when the step set a price, the new total.
 */
export function takeTestStep(
  row: TestWorkflowRow,
  body: StepBody,
  now = Date.now(),
): {
  state: SpecialistState;
  view: WorkflowView;
  status: ReturnType<typeof workflowStatus>;
  total_cents: number | null;
} {
  const current = row.workflow_state;
  const view = workflowView(current);
  const step = body.step;
  if (body.expected_version !== row.version)
    throw new SandboxStepError(
      409,
      'The reservation changed. Read it again and send its version as expected_version.',
    );
  if (!view.next_steps.includes(step))
    throw new SandboxStepError(
      409,
      view.next_steps.length
        ? `${step || 'That step'} is not possible now. Next: ${view.next_steps.join(', ')}.`
        : 'This workflow is finished: no step is possible.',
    );

  const input: SpecialistTransitionInput & Record<string, unknown> = {};
  let total = row.total_cents;
  if (ACCEPTANCE_STEPS.has(step)) {
    if (body.customer_agreed !== true)
      throw new SandboxStepError(
        400,
        'Send customer_agreed: true once the customer has agreed the current price.',
      );
    input.approval = {
      version: view.scope_version ?? 1,
      priceMinor: row.total_cents ?? 0,
      acceptedBy: 'test-customer',
      acceptedAt: new Date(now).toISOString(),
    };
  }
  if (QUOTE_STEPS.has(step)) {
    if (
      !Number.isSafeInteger(body.price_cents) ||
      (body.price_cents as number) < 0 ||
      (body.price_cents as number) > 1e9
    )
      throw new SandboxStepError(400, 'Send price_cents: the price for the agreed scope.');
    // As the engine: once anything is paid, the price is settled.
    if (row.paid_cents > 0)
      throw new SandboxStepError(
        409,
        'An accepted collection or live capacity commitment prevents repricing.',
      );
    input.scopeVersion = view.scope_version ?? 1;
    input.serviceSubtotalMinor = body.price_cents;
    total = body.price_cents as number;
  }
  if (step === 'IssueServiceQuote') {
    input.findings = noteOf(body.findings, 'findings', 2000);
    input.partsRequired = body.parts_required === true;
  }
  if (step === 'StartRepair' && body.parts_reference !== undefined)
    input.partsConfirmation = {
      reference: noteOf(body.parts_reference, 'parts_reference', 200),
      verification: 'merchant_asserted',
    };
  if (COMMITMENT_STEPS.has(step) && body.supplier_references !== undefined) {
    input.supplierConfirmations = body.supplier_references.map((entry) => ({
      componentId: noteOf(entry?.component_id, 'component_id', 128),
      reference: noteOf(entry?.reference, 'reference', 200),
      verification: 'merchant_asserted' as const,
    }));
  }
  if (step === 'ApproveProcessingPrice' && body.workload !== undefined) {
    if (current.setup.model !== 'LINKED_WINDOWS')
      throw new SandboxStepError(400, 'workload is for a laundry load priced after weighing.');
    if (typeof body.workload !== 'number' || !(body.workload > 0))
      throw new SandboxStepError(400, 'workload is the assessed amount, above 0.');
    const scale = current.setup.quantityScale;
    input.processing = windowOf(body.processing, 'processing');
    input.outgoing = windowOf(body.return_window, 'return_window');
    input.workload = {
      quantityMinor: Math.round(body.workload * 10 ** scale),
      unit: current.setup.processingUnit,
      scale,
    };
  }
  if (step === 'RestoreEntitlementCredit')
    throw new SandboxStepError(
      409,
      'A test membership has no booked sessions to restore a credit for.',
    );
  if (!NO_NOTE_STEPS.has(step)) input.evidence = noteOf(body.note, 'A note on what happened', 2000);

  const paid = row.payment_state === 'paid' || (row.total_cents ?? 0) === 0;
  let next: SpecialistState;
  try {
    next = transitionSpecialist({
      current,
      command: step,
      input,
      now,
      actor: 'merchant',
      paymentSatisfied: paid,
    }).next;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The workflow refused this step.';
    throw new SandboxStepError(409, message);
  }
  return {
    state: next,
    view: workflowView(next),
    status: workflowStatus(next),
    total_cents: total,
  };
}
