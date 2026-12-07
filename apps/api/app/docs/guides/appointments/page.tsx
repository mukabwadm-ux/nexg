import { CodeBlock } from '@/components/docs/code';
import { DocPage } from '@/components/docs/doc-page';
import { CallList, KindIntro } from '@/components/docs/guide-parts';
import { A, C, Callout, H2, List, P, Step, Steps, Strong, Table } from '@/components/docs/prose';
import { pageMetadata } from '@/lib/reference/navigation';

export const metadata = pageMetadata('/docs/guides/appointments');

const SYNC = `// Keep your calendar in step: NexG's events first, the list as a backstop.
const after = await store.get('nexg_updated_after'); // undefined the first time
let last = after;
for await (const r of nexg.reservations.listAll({ updated_after: after })) {
  await calendar.upsert(r.id, r); // keep the highest version you have seen
  last = r.updated_at;
}
await store.set('nexg_updated_after', last);`;

const CHANGE = `// Every change sends the version you read; the client adds an Idempotency-Key.
const { reservation } = await nexg.reservations.get(id);
await nexg.reservations.accept(id, reservation.version);

// The customer arrives and shows their code.
await nexg.reservations.checkIn('K7Q2MX', { name: 'Wanjiru' });`;

export default function AppointmentsGuidePage() {
  return (
    <DocPage
      href="/docs/guides/appointments"
      toc={[
        { id: 'flow', label: 'How a booking flows' },
        { id: 'calendar', label: 'Keep your calendar in step' },
        { id: 'changes', label: 'Changing a booking' },
        { id: 'walk-ins', label: 'Walk-ins and phone bookings' },
        { id: 'setup', label: 'Services, staff and times' },
        { id: 'practise', label: 'Practising' },
        { id: 'calls', label: 'The calls you use' },
      ]}
    >
      <KindIntro id="appointments" />
      <P>
        One appointment with one person (a haircut, a consultation), a class or session with a
        number of places, a table, or a visit at the customer’s place: all are{' '}
        <Strong>reservations</Strong>, and all run the same way.
      </P>

      <H2 id="flow">How a booking flows</H2>
      <Steps>
        <Step title="A customer books on NexG">
          <P>
            NexG holds the time and the customer pays. <C>reservation.created</C> goes to your
            webhook endpoint at once. A paid booking confirms itself; a request that waits for you
            has <C>kind: request</C>.
          </P>
        </Step>
        <Step title="You accept or decline what waits for you">
          <P>
            <C>POST /v1/reservations/{'{id}'}/accept</C>, or <C>decline</C> with a reason while it
            is still unpaid.
          </P>
        </Step>
        <Step title="The customer arrives">
          <P>
            They show a six-character booking code. Check it with their name, and NexG marks them
            arrived.
          </P>
        </Step>
        <Step title="Start and complete">
          <P>
            <C>start</C> when it begins, <C>complete</C> with a short note when it is done. Every
            change sends <C>reservation.status_changed</C> or <C>reservation.updated</C>.
          </P>
        </Step>
      </Steps>

      <H2 id="calendar">Keep your calendar in step</H2>
      <P>
        Events tell you as each booking changes. The list is the backstop: it comes oldest change
        first, and <C>updated_after</C> returns only what changed since you last looked.
      </P>
      <CodeBlock className="mt-6" code={SYNC} language="javascript" title="A nightly backstop" />
      <Table
        head={['Field', 'Use it to']}
        rows={[
          [
            <C key="f">offering</C>,
            'Know which service, class or table was booked (its id in your setup).',
          ],
          [
            <C key="f">starts_at, ends_at</C>,
            'Place it in your calendar. Null for a request with no time yet.',
          ],
          [<C key="f">resource_ids</C>, 'See which staff member, room or place it holds.'],
          [<C key="f">occurrence_id</C>, 'Find the class or session it is on.'],
          [
            <C key="f">service_location</C>,
            'Know where to go, for a visit at the customer’s place.',
          ],
          [
            <C key="f">version</C>,
            'Keep the highest you have seen, and send it with your next change.',
          ],
        ]}
      />
      <P>
        A reservation never carries a phone number or email address. Every field is in the{' '}
        <A href="/docs/reference/get-reservation">reference</A>.
      </P>

      <H2 id="changes">Changing a booking</H2>
      <CodeBlock
        className="mt-6"
        code={CHANGE}
        language="javascript"
        title="With the client library"
      />
      <List>
        <li>
          Send <C>expected_version</C> with every change. If someone changed the booking since you
          read it (your team in the portal, say), the answer is <C>409</C>: read it again and
          decide.
        </li>
        <li>
          Send an <C>Idempotency-Key</C>, so a retry after a timeout never changes it twice. See{' '}
          <A href="/docs/idempotency">Retries</A>.
        </li>
        <li>
          <Strong>Move</Strong> a booking to a free time before it starts. A time that would cost
          more than was paid is refused, and nothing changes.
        </li>
        <li>
          <Strong>Cancel</Strong> before it starts, with a reason the customer sees. If they paid,
          NexG refunds them in full.
        </li>
      </List>
      <P>
        These are the merchant portal’s own rules, so your system and your team in the portal never
        disagree. Changes need a live key with <Strong>Make changes</Strong>, after NexG confirms
        your connection (<A href="/docs/going-live">From your merchant portal to live</A>).
      </P>

      <H2 id="walk-ins">Walk-ins and phone bookings</H2>
      <P>
        A booking your team takes at the desk or by phone goes into NexG’s calendar with{' '}
        <C>POST /v1/reservations</C>, so nobody books the same time twice online. It is checked like
        any booking and comes back with <C>booked_on: merchant</C>. The customer pays you directly
        for these; NexG collects nothing.
      </P>

      <H2 id="setup">Services, staff and times</H2>
      <P>
        What you sell as bookings are <Strong>offerings</Strong>; what they hold (staff, rooms,
        chairs, a pool of places) are <Strong>resources</Strong>. Your system can read both, add new
        ones, change a price or switch one off, add class times, and close a staff member or room
        for time off so NexG takes no booking then. A key with{' '}
        <Strong>Update your catalogue</Strong> does this, with no confirmation needed.
      </P>
      <Callout tone="soon" title="Not through the API yet">
        <p>
          Adding ticket types (adult, child, member) to an offering. A booking already shows the
          ticket type the customer chose in <C>ticket_type</C>; set the types up in the merchant
          portal.
        </p>
      </Callout>

      <H2 id="practise">Practising</H2>
      <P>
        With a test key, make a test reservation (<C>POST /v1/test/reservations</C>), then accept,
        decline, move, start, complete or cancel it under the same rules as a real one, and watch
        the events arrive at your test endpoint. <C>POST /v1/test/reservations/{'{id}'}/status</C>{' '}
        moves it on as if the customer had paid. Changes to your offerings and resources with a test
        key answer with the result and save nothing.
      </P>
      <Callout tone="note" title="Make it look like yours">
        <p>
          A test reservation is a transfer for tomorrow unless you say otherwise: send{' '}
          <C>offering_model: APPOINTMENT</C>, your own <C>offering_name</C> and a time, or{' '}
          <C>kind: request</C> for one that waits for you to accept it. Before you go live, read one
          real booking of your own with a live key that only reads.
        </p>
      </Callout>

      <H2 id="calls">The calls you use</H2>
      <CallList
        slugs={[
          'list-reservations',
          'get-reservation',
          'accept-reservation',
          'decline-reservation',
          'check-in-reservation',
          'reschedule-reservation',
          'start-reservation',
          'complete-reservation',
          'cancel-reservation',
          'create-reservation',
          'list-offerings',
          'create-offering',
          'update-offering',
          'add-departure',
          'list-resources',
          'create-resource',
          'close-resource',
          'reopen-resource',
          'create-test-reservation',
          'move-test-reservation',
        ]}
        testOnly={['create-test-reservation', 'move-test-reservation']}
      />
    </DocPage>
  );
}
