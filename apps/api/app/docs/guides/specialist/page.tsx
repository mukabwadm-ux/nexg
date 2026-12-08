import { CodeBlock } from '@/components/docs/code';
import { DocPage } from '@/components/docs/doc-page';
import { CallList, KindIntro } from '@/components/docs/guide-parts';
import { A, C, H2, H3, List, P, Strong, Table } from '@/components/docs/prose';
import { pageMetadata } from '@/lib/reference/navigation';

export const metadata = pageMetadata('/docs/guides/specialist');

const WORKFLOW = `{
  "reservation": {
    "id": "b7c1d2e3-f4a5-4b6c-8d7e-9f0a1b2c3d4e",
    "status": "confirmed",
    "version": 5,
    "workflow": {
      "state": "RECEIVED_FOR_PROCESSING",
      "summary": "Laundry collected from the customer and returned in a set window.",
      "next_steps": ["IssueSpecialistQuote"],
      "scope_version": 1
    }
  }
}`;

const STEP = `const { reservation } = await nexg.reservations.get(id);

if (reservation.workflow?.next_steps.includes('IssueSpecialistQuote')) {
  await nexg.reservations.step(id, reservation.version, 'IssueSpecialistQuote', {
    price_cents: 120000,
    note: 'Weighed 6 kg at KES 200 a kg.',
  });
}`;

const PRACTICE = `// With a test key (nexg_test_…).
const nexg = new NexgClient({ apiKey: process.env.NEXG_TEST_KEY });

// A sample laundry booking, with the same steps a real one has.
let { reservation } = await nexg.sandbox.createReservation({
  offering_model: 'LINKED_WINDOWS',
});
console.log(reservation.workflow?.next_steps);
// ['AcceptLinkedScope', 'ConfirmCollectionLeg', ...]

({ reservation } = await nexg.reservations.step(
  reservation.id,
  reservation.version,
  'ConfirmCollectionLeg',
));`;

const c = (names: string[]) => (
  <span className="flex flex-wrap gap-1">
    {names.map((name) => (
      <C key={name}>{name}</C>
    ))}
  </span>
);

export default function SpecialistGuidePage() {
  return (
    <DocPage
      href="/docs/guides/specialist"
      toc={[
        { id: 'how', label: 'How a workflow runs' },
        { id: 'steps', label: 'Taking a step' },
        { id: 'fields', label: 'What a step sends' },
        { id: 'by-kind', label: 'The steps of each kind' },
        { id: 'practise', label: 'Practising' },
        { id: 'calls', label: 'The calls you use' },
      ]}
    >
      <KindIntro id="specialist" />
      <P>
        Tours, laundry collected and returned, made-to-order work, memberships, freight and service
        jobs do not fit accept, start and complete. Each runs through its own steps, the same ones
        your team takes in the merchant portal, and the API takes them the same way.
      </P>

      <H2 id="how">How a workflow runs</H2>
      <P>
        A booking like this carries a <C>workflow</C>: where it is now (<C>state</C>), a line on how
        it runs, and the steps you can take now (<C>next_steps</C>). Your system never has to work
        out what comes next: read the booking, and take one of the listed steps.
      </P>
      <CodeBlock
        className="mt-6"
        code={WORKFLOW}
        language="json"
        title="A laundry booking, waiting for its price"
      />
      <P>
        Every step sends <C>reservation.updated</C> to your endpoint, and{' '}
        <C>reservation.status_changed</C> too when the status moves, so your system sees what your
        team and the customer did as well.
      </P>

      <H2 id="steps">Taking a step</H2>
      <CodeBlock
        className="mt-6"
        code={STEP}
        language="javascript"
        title="With the client library"
      />
      <List>
        <li>
          A step that is not in <C>next_steps</C> now is refused with <C>409</C>, and so is one the
          customer has not paid for yet. Read the booking again and pick from the list.
        </li>
        <li>
          Send the <C>version</C> you read and an <C>Idempotency-Key</C>, so a retry never takes a
          step twice.
        </li>
        <li>
          Steps need a live key with <Strong>Make changes</Strong>, after NexG confirms your
          connection (<A href="/docs/going-live">From your merchant portal to live</A>).
        </li>
      </List>

      <H2 id="fields">What a step sends</H2>
      <Table
        head={['Kind of step', 'Send', 'For example']}
        rows={[
          [
            'Most steps',
            <span key="s">
              <C>note</C>: what happened
            </span>,
            'Collected two bags.',
          ],
          [
            'A price',
            <span key="s">
              <C>price_cents</C>; the customer then pays it in full through NexG
            </span>,
            <C key="e">IssueSpecialistQuote</C>,
          ],
          [
            'A diagnosis',
            <span key="s">
              <C>price_cents</C>, <C>findings</C>, <C>parts_required</C>
            </span>,
            <C key="e">IssueServiceQuote</C>,
          ],
          [
            'An acceptance',
            <span key="s">
              <C>customer_agreed: true</C>, once the customer agreed the current price
            </span>,
            <C key="e">ApproveProcessingPrice</C>,
          ],
          [
            'A laundry load priced after weighing',
            <span key="s">
              <C>workload</C>, <C>processing</C> and <C>return_window</C> too
            </span>,
            <C key="e">ApproveProcessingPrice</C>,
          ],
          [
            'A commitment',
            <span key="s">
              No note; <C>supplier_references</C> when your setup names suppliers
            </span>,
            <C key="e">ConfirmFreightBooking</C>,
          ],
          ['Parts ready', <C key="s">parts_reference</C>, <C key="e">StartRepair</C>],
        ]}
      />
      <P>
        Every field is on <A href="/docs/reference/reservation-step">Take a workflow step</A>.
      </P>

      <H2 id="by-kind">The steps of each kind</H2>
      <P>
        Each kind’s steps, roughly in the order they run. Not every booking takes every step: a
        booking lists only the ones that fit it now.
      </P>
      <H3 id="tours">Tours</H3>
      {c(['AcceptTourScope', 'ConfirmTour', 'StartTour', 'SubmitTourCompletion', 'CompleteTour'])}
      <H3 id="laundry">Laundry and other collect-and-return work</H3>
      {c([
        'AcceptLinkedScope',
        'ConfirmCustomerDropoffPromise',
        'ConfirmCollectionLeg',
        'ConfirmGoodsCollected',
        'ReceiveForProcessing',
        'ReceiveCustomerDropoff',
        'IssueSpecialistQuote',
        'ApproveProcessingPrice',
        'StartProcessing',
        'FinishProcessing',
        'ConfirmReturnLeg',
        'CompleteReturn',
      ])}
      <H3 id="made-to-order">Made to order</H3>
      {c([
        'AcceptProductionScope',
        'CommitProduction',
        'StartProduction',
        'SubmitProductionResult',
        'ReturnProductionForCorrection',
        'ApproveProductionResult',
        'CompleteProductionHandover',
      ])}
      <H3 id="memberships">Memberships</H3>
      {c([
        'ActivateMembership',
        'PauseMembership',
        'ResumeMembership',
        'ExpireMembership',
        'RestoreEntitlementCredit',
      ])}
      <P>
        The customer uses their membership themselves (redeeming it, and booking what it includes),
        so those two steps are never in the API’s <C>next_steps</C>.
      </P>
      <H3 id="freight">Freight</H3>
      {c([
        'AcceptFreightQuote',
        'ConfirmFreightBooking',
        'ClearFreightDocuments',
        'ConfirmFreightCollection',
        'ConfirmFreightDeparture',
        'RecordFreightClearanceArrival',
        'ConfirmFreightClearance',
        'ConfirmFreightDestinationArrival',
        'ConfirmFreightDelivery',
        'ConfirmConsigneeCollection',
        'CloseFreight',
      ])}
      <H3 id="service-jobs">Service jobs</H3>
      {c([
        'ConfirmServiceIntakeSlot',
        'AcceptServiceIntake',
        'StartDiagnosis',
        'IssueServiceQuote',
        'ApproveServiceJob',
        'AcceptFixedScopeServiceJob',
        'RequestServiceParts',
        'ConfirmServiceWorkSlot',
        'StartRepair',
        'StartNoPartsService',
        'SubmitServiceResult',
        'ReturnServiceForCorrection',
        'ApproveServiceRelease',
        'ConfirmServiceHandover',
        'CompleteServiceJob',
      ])}

      <H2 id="practise">Practising</H2>
      <P>
        Make a test booking of your kind with a test key: <C>POST /v1/test/reservations</C> with{' '}
        <C>offering_model</C> set to <C>TOUR</C>, <C>LINKED_WINDOWS</C> (laundry),{' '}
        <C>PRODUCTION_DUE</C> (made to order), <C>ENTITLEMENT</C> (a membership), <C>FREIGHT</C>{' '}
        or <C>SERVICE_JOB</C>. It comes with its <C>workflow</C>, and its steps run under the same
        workflow rules as a real booking, through the same{' '}
        <C>POST /v1/reservations/{'{id}'}/steps</C>: a step your system gets wrong is refused with
        the same message it would get live.
      </P>
      <CodeBlock
        className="mt-6"
        code={PRACTICE}
        language="javascript"
        title="Practising a laundry booking"
      />
      <List>
        <li>
          Laundry, freight and service jobs start without a price: their quote step sets it. Tours,
          made to order and memberships take <C>total_cents</C>, or a sample price.
        </li>
        <li>
          When a step waits for the customer to pay, pay with{' '}
          <C>POST /v1/test/reservations/{'{id}'}/pay</C>, then take the step again.
        </li>
        <li>
          The sandbox does not hold your real staff, vehicles or times, so a step never fails for
          lack of them there. Read one real booking of your own with a live key that only reads
          before you go live.
        </li>
      </List>

      <H2 id="calls">The calls you use</H2>
      <CallList
        slugs={[
          'list-reservations',
          'get-reservation',
          'reservation-step',
          'create-test-reservation',
          'pay-test-reservation',
        ]}
      />
    </DocPage>
  );
}
