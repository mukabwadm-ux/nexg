import { SPECIALIST_MODELS, type SpecialistModel } from '@nexg/booking-config';
import { describe, expect, it } from 'vitest';

import {
  SandboxStepError,
  isWorkflowModel,
  planTestWorkflow,
  takeTestStep,
  workflowStatus,
  type StepBody,
  type TestWorkflowRow,
} from '@/lib/sandbox-workflow';

const NOW = Date.parse('2026-12-08T06:00:00Z');
const LATER = NOW + 2 * 86_400_000; // after every sample window has begun

/** What a developer sends for a step: the fields its kind needs. */
function bodyFor(row: TestWorkflowRow, step: string): StepBody {
  const body: StepBody = { expected_version: row.version, step, note: 'Done in the sandbox.' };
  if (/^(Accept|Approve|Activate)/.test(step) || step === 'StartDiagnosis')
    body.customer_agreed = true;
  if (step === 'ApproveProcessingPrice') {
    // A laundry load priced after weighing: when it is washed and brought back.
    body.workload = 6.5;
    body.processing = {
      starts_at: '2026-12-10T14:00:00+03:00',
      ends_at: '2026-12-10T16:00:00+03:00',
    };
    body.return_window = {
      starts_at: '2026-12-10T17:00:00+03:00',
      ends_at: '2026-12-10T19:00:00+03:00',
    };
  }
  if (step === 'IssueSpecialistQuote' || step === 'IssueServiceQuote') body.price_cents = 120_000;
  if (step === 'IssueServiceQuote') {
    body.findings = 'Charging port worn.';
    body.parts_required = false;
  }
  return body;
}

/** Walks a test booking from its first step to the end, paying when a price is set. */
function walk(
  model: SpecialistModel,
  prefer: (steps: string[], taken: string[]) => string = (s) => s[0]!,
) {
  const planned = planTestWorkflow(model, NOW);
  let row: TestWorkflowRow = {
    version: 1,
    total_cents: planned.total_cents,
    paid_cents: 0,
    payment_state: planned.total_cents > 0 ? 'awaiting_payment' : 'not_required',
    workflow_state: planned.state,
  };
  let view = planned.view;
  const taken: string[] = [];
  for (let i = 0; i < 40 && view.next_steps.length; i++) {
    const step = prefer(view.next_steps, taken);
    let result;
    try {
      result = takeTestStep(row, bodyFor(row, step), LATER);
    } catch (error) {
      // A step that waits for payment: the customer pays, then it goes through.
      if (row.payment_state !== 'awaiting_payment') throw error;
      row = { ...row, paid_cents: row.total_cents ?? 0, payment_state: 'paid' };
      result = takeTestStep(row, bodyFor(row, step), LATER);
    }
    taken.push(step);
    const total = result.total_cents;
    row = {
      version: row.version + 1,
      total_cents: total,
      paid_cents: row.paid_cents,
      payment_state: !total
        ? 'not_required'
        : row.paid_cents >= total
          ? 'paid'
          : 'awaiting_payment',
      workflow_state: result.state,
    };
    view = result.view;
  }
  return { taken, view, status: workflowStatus(row.workflow_state) };
}

describe('sandbox workflows', () => {
  it('knows the six workflow kinds', () => {
    for (const model of SPECIALIST_MODELS) expect(isWorkflowModel(model)).toBe(true);
    expect(isWorkflowModel('TRANSFER')).toBe(false);
  });

  it('plans a booking of every kind with steps to take', () => {
    for (const model of SPECIALIST_MODELS) {
      const planned = planTestWorkflow(model, NOW);
      expect(planned.view.next_steps.length, model).toBeGreaterThan(0);
      expect(workflowStatus(planned.state), model).toBe('requested');
    }
  });

  it.each(['TOUR', 'LINKED_WINDOWS', 'PRODUCTION_DUE', 'FREIGHT', 'SERVICE_JOB'] as const)(
    'walks a %s from its first step to the end',
    (model) => {
      // Forward along the happy path: no cancelling, no going back, no repeats.
      const result = walk(
        model,
        (steps, taken) =>
          steps.find((s) => !/Cancel|Correction/.test(s) && !taken.includes(s)) ?? steps[0]!,
      );
      expect(result.view.next_steps, result.taken.join(' > ')).toEqual([]);
      expect(result.status, result.taken.join(' > ')).toBe('completed');
    },
  );

  it('walks a laundry load through weighing and pricing', () => {
    let weighed = false;
    const { taken } = walk('LINKED_WINDOWS', (steps) => {
      // The load is priced once it has been received and weighed.
      if (weighed && steps.includes('IssueSpecialistQuote')) {
        weighed = false;
        return 'IssueSpecialistQuote';
      }
      const step = steps.find((s) => !/Cancel|IssueSpecialistQuote/.test(s)) ?? steps[0]!;
      if (step === 'ReceiveForProcessing') weighed = true;
      return step;
    });
    expect(taken).toEqual(
      expect.arrayContaining([
        'ConfirmGoodsCollected',
        'ReceiveForProcessing',
        'IssueSpecialistQuote',
      ]),
    );
  });

  it('activates a membership and leaves redeeming to the customer', () => {
    const planned = planTestWorkflow('ENTITLEMENT', NOW);
    expect(planned.view.next_steps).toContain('ActivateMembership');
    const row: TestWorkflowRow = {
      version: 1,
      total_cents: planned.total_cents,
      paid_cents: planned.total_cents,
      payment_state: 'paid',
      workflow_state: planned.state,
    };
    const active = takeTestStep(row, bodyFor(row, 'ActivateMembership'), LATER);
    expect(active.status).toBe('confirmed');
    expect(active.view.next_steps).not.toContain('RedeemEntitlement');
    expect(active.view.next_steps).not.toContain('BookEntitledOffering');
  });

  it('refuses a step that is not next, a stale version, and an acceptance without agreement', () => {
    const planned = planTestWorkflow('TOUR', NOW);
    const row: TestWorkflowRow = {
      version: 3,
      total_cents: planned.total_cents,
      paid_cents: 0,
      payment_state: 'awaiting_payment',
      workflow_state: planned.state,
    };
    expect(() => takeTestStep(row, { expected_version: 3, step: 'CompleteTour' }, LATER)).toThrow(
      /not possible now\. Next: /,
    );
    expect(() =>
      takeTestStep(row, { expected_version: 2, step: planned.view.next_steps[0]! }, LATER),
    ).toThrow(SandboxStepError);
    expect(() =>
      takeTestStep(row, { expected_version: 3, step: 'AcceptTourScope' }, LATER),
    ).toThrow(/customer_agreed/);
  });

  it('sets the total when a step prices the work, and refuses repricing once paid', () => {
    const planned = planTestWorkflow('FREIGHT', NOW);
    const quoteStep = planned.view.next_steps.find((s) => s === 'IssueSpecialistQuote');
    expect(quoteStep).toBeDefined();
    const row: TestWorkflowRow = {
      version: 1,
      total_cents: 0,
      paid_cents: 0,
      payment_state: 'not_required',
      workflow_state: planned.state,
    };
    const quoted = takeTestStep(
      row,
      {
        expected_version: 1,
        step: 'IssueSpecialistQuote',
        price_cents: 8_500_000,
        note: 'Quoted.',
      },
      LATER,
    );
    expect(quoted.total_cents).toBe(8_500_000);
    expect(() =>
      takeTestStep(
        { ...row, paid_cents: 8_500_000, payment_state: 'paid' },
        { expected_version: 1, step: 'IssueSpecialistQuote', price_cents: 1, note: 'Again.' },
        LATER,
      ),
    ).toThrow(/prevents repricing/);
  });
});
