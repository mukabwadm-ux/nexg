import { DocPage } from '@/components/docs/doc-page';
import { CallList, KindIntro } from '@/components/docs/guide-parts';
import { A, C, Callout, H2, List, P, Strong, Table } from '@/components/docs/prose';
import { pageMetadata } from '@/lib/reference/navigation';

export const metadata = pageMetadata('/docs/guides/rentals');

export default function RentalsGuidePage() {
  return (
    <DocPage
      href="/docs/guides/rentals"
      toc={[
        { id: 'flow', label: 'From booking to return' },
        { id: 'deposit', label: 'Deposits' },
        { id: 'fleet', label: 'Your fleet and spaces' },
        { id: 'practise', label: 'Practising' },
        { id: 'not-yet', label: 'Not through the API yet' },
        { id: 'calls', label: 'The calls you use' },
      ]}
    >
      <KindIntro id="rentals" />
      <P>
        A rental holds something of yours for a stretch of time: a car, equipment, a space, a
        storage unit. It is a reservation like any other, with a resource it holds and, often, a
        deposit.
      </P>

      <H2 id="flow">From booking to return</H2>
      <Table
        head={['What happens', 'Your system calls', 'The customer sees']}
        rows={[
          [
            'The customer books and pays',
            <span key="c">
              Nothing: <C>reservation.created</C> reaches you
            </span>,
            'Confirmed, once paid',
          ],
          [
            'A request waits for you',
            <C key="c">POST …/accept or …/decline</C>,
            'Accepted, or declined with your reason',
          ],
          ['You hand it over', <C key="c">POST …/start</C>, 'In progress'],
          [
            'It comes back',
            <span key="c">
              <C>POST …/complete</C> with a note on its condition
            </span>,
            'Completed',
          ],
          [
            'Plans change',
            <span key="c">
              <C>…/reschedule</C> or <C>…/cancel</C> before it starts
            </span>,
            'The new time, or a full refund if they paid',
          ],
        ]}
      />
      <P>
        Every change sends <C>expected_version</C> and an <C>Idempotency-Key</C>, and follows the
        merchant portal’s rules. Changes need a live key with <Strong>Make changes</Strong>, after
        NexG confirms your connection (
        <A href="/docs/going-live">From your merchant portal to live</A>).
      </P>

      <H2 id="deposit">Deposits</H2>
      <P>
        A rental with a deposit carries <C>deposit</C>: <C>{'{ amount_cents, return_due }'}</C>. The
        customer pays it with the rental, through NexG. Once the rental is returned,{' '}
        <C>return_due</C> turns true: NexG Finance owes the deposit back to the customer and pays
        it. Your system does not refund it.
      </P>

      <H2 id="fleet">Your fleet and spaces</H2>
      <P>
        Each car, machine or unit is a <Strong>resource</Strong> with its hours; what customers book
        is an <Strong>offering</Strong> that holds it. When something is booked elsewhere, or off
        the road for service, close it for that time and NexG takes no booking then; reopen it when
        it is back. A key with <Strong>Update your catalogue</Strong> does this, no confirmation
        needed.
      </P>

      <H2 id="practise">Practising</H2>
      <P>
        A test key makes test reservations (<C>POST /v1/test/reservations</C>); send{' '}
        <C>offering_model: ASSET_INTERVAL</C> and your own times. Accept, start, complete, move and
        cancel them under the same rules as a real rental. Closing and reopening resources with a
        test key answers with the result and saves nothing.
      </P>

      <H2 id="not-yet">Not through the API yet</H2>
      <Callout tone="soon" title="Coming for rentals">
        <p>
          Setting rental terms (the conditions a customer agrees to) through the API. Set them in
          the merchant portal meanwhile. A question about a deposit goes to NexG support from the
          portal.
        </p>
      </Callout>
      <List>
        <li>
          A test rental never carries a deposit, so test your deposit handling against a real rental
          read with a live key that only reads.
        </li>
      </List>

      <H2 id="calls">The calls you use</H2>
      <CallList
        slugs={[
          'list-reservations',
          'get-reservation',
          'accept-reservation',
          'decline-reservation',
          'start-reservation',
          'complete-reservation',
          'reschedule-reservation',
          'cancel-reservation',
          'create-reservation',
          'list-offerings',
          'update-offering',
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
