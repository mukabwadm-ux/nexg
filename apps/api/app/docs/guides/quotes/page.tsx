import { CodeBlock } from '@/components/docs/code';
import { DocPage } from '@/components/docs/doc-page';
import { CallList, KindIntro } from '@/components/docs/guide-parts';
import { A, C, H2, List, P, Step, Steps, Strong } from '@/components/docs/prose';
import { pageMetadata } from '@/lib/reference/navigation';

export const metadata = pageMetadata('/docs/guides/quotes');

const PRICE = `const { reservation } = await nexg.reservations.get(id);

if (reservation.price_required) {
  // The customer saw your guide range: reservation.price_guide (min_cents, max_cents).
  await nexg.reservations.accept(id, reservation.version, { finalPriceCents: 850000 });
  // The customer now pays KES 8,500 in full through NexG; reservation.status_changed
  // tells you when it is confirmed.
}`;

const DRIVER = `// Tell the customer who is coming. Never a phone number or a surname.
await nexg.reservations.setDriver(id, version, {
  first_name: 'Otieno',
  vehicle: 'White Toyota Noah',
  plate: 'KDA 123X',
});

// Then, every 10 to 30 seconds while they drive:
await nexg.reservations.shareDriverLocation(id, { latitude: -1.3192, longitude: 36.9275 });`;

export default function QuotesGuidePage() {
  return (
    <DocPage
      href="/docs/guides/quotes"
      toc={[
        { id: 'flow', label: 'How a request flows' },
        { id: 'price', label: 'Pricing a request' },
        { id: 'transfers', label: 'Transfers and drivers' },
        { id: 'practise', label: 'Practising' },
        { id: 'calls', label: 'The calls you use' },
      ]}
    >
      <KindIntro id="quotes" />
      <P>
        Some work cannot be priced until you know the details: an event, a repair, a move, a
        transfer priced per trip. The customer sends a request with a guide price, you set the price
        when you accept it, and the customer pays it in full through NexG before the work.
      </P>

      <H2 id="flow">How a request flows</H2>
      <Steps>
        <Step title="A customer sends a request">
          <P>
            <C>reservation.created</C> reaches your endpoint with <C>kind: request</C> and{' '}
            <C>price_required: true</C>. It holds nothing in your calendar until you accept it.
          </P>
        </Step>
        <Step title="You price it, or decline it">
          <P>
            Accept with <C>final_price_cents</C>, or decline with a reason while it is unpaid.
          </P>
        </Step>
        <Step title="The customer pays">
          <P>
            NexG collects the full price. The booking is confirmed once paid, and{' '}
            <C>reservation.status_changed</C> tells you.
          </P>
        </Step>
        <Step title="You do the work">
          <P>
            Start it, then complete it with a short note. For a transfer, give the driver and share
            where they are on the way.
          </P>
        </Step>
      </Steps>

      <H2 id="price">Pricing a request</H2>
      <CodeBlock
        className="mt-6"
        code={PRICE}
        language="javascript"
        title="Accept with your price"
      />
      <List>
        <li>
          <C>price_guide</C> is the range you showed customers. Your price is yours to set; the
          customer sees it before they pay.
        </li>
        <li>
          Send the <C>version</C> you read. If the request changed since you read it, the answer is{' '}
          <C>409</C>: read it again before you price it.
        </li>
        <li>
          A request your system cannot price yet can wait: it holds nothing until you accept it.
        </li>
      </List>
      <P>
        Accepting needs a live key with <Strong>Make changes</Strong>, after NexG confirms your
        connection (<A href="/docs/going-live">From your merchant portal to live</A>).
      </P>

      <H2 id="transfers">Transfers and drivers</H2>
      <P>
        An airport or city transfer carries a <C>trip</C> with its pickup and drop-off. Once it is
        confirmed, tell the customer who is coming, and let them follow the car on their booking,
        the way NexG riders show theirs.
      </P>
      <CodeBlock
        className="mt-6"
        code={DRIVER}
        language="javascript"
        title="The driver and their position"
      />
      <P>
        A position older than 30 minutes is not shown, and NexG deletes positions once a day old.
        Start the reservation when the driver has the guest, and complete it at the drop-off.
      </P>

      <H2 id="practise">Practising</H2>
      <P>
        A test key makes test reservations (<C>POST /v1/test/reservations</C>): a transfer for
        tomorrow unless you say otherwise, or a request with <C>kind: request</C>. Accept, decline,
        set the driver, share where they are, start, complete and cancel it under the same rules as
        a real one, and watch the events reach your test endpoint.
      </P>
      <P>
        To practise pricing, make a test quote with <C>price_required: true</C> (and a{' '}
        <C>price_guide</C> if you show one). Accept it with <C>final_price_cents</C>, as you will
        a real one: it is then confirmed and waits for payment.{' '}
        <C>POST /v1/test/reservations/{'{id}'}/pay</C> pays it as the customer would, so you can
        follow it through to the trip.
      </P>

      <H2 id="calls">The calls you use</H2>
      <CallList
        slugs={[
          'list-reservations',
          'get-reservation',
          'accept-reservation',
          'decline-reservation',
          'set-reservation-driver',
          'share-driver-location',
          'start-reservation',
          'complete-reservation',
          'cancel-reservation',
          'create-test-reservation',
          'move-test-reservation',
          'pay-test-reservation',
        ]}
        testOnly={['create-test-reservation', 'move-test-reservation']}
      />
    </DocPage>
  );
}
