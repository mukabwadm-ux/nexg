import { CodeBlock } from '@/components/docs/code';
import { DocPage } from '@/components/docs/doc-page';
import { CallList } from '@/components/docs/guide-parts';
import { A, C, Callout, H2, List, P, Step, Steps, Strong } from '@/components/docs/prose';
import { pageMetadata } from '@/lib/reference/navigation';

export const metadata = pageMetadata('/docs/guides/book-services');

const BOOK = `const trip = { pickup_lat: -1.2648, pickup_lng: 36.8027, dropoff_lat: -1.2995, dropoff_lng: 36.8085 };

// 1. Can NexG deliver this trip, how soon, and for how much?
const check = await nexg.delivery.check(trip);
if (!check.deliverable) throw new Error(check.message ?? check.reason);

// 2. Book it. You say what and how many; NexG works out the price.
//    Keep your own Idempotency-Key with your record, so a retry never books twice.
const { booking } = await nexg.orders.create(
  {
    service: 'courier',
    quantity: 1,
    ...trip,
    pickup_label: 'Our Westlands shop',
    dropoff_label: 'Upper Hill',
    payment_method: 'on_account',
    note: 'One parcel, fragile.',
  },
  { idempotencyKey: record.bookingKey },
);

// 3. booking.rider_assigned and booking.stage_changed tell you how it goes.`;

export default function BookServicesGuidePage() {
  return (
    <DocPage
      href="/docs/guides/book-services"
      toc={[
        { id: 'who', label: 'Who this is for' },
        { id: 'flow', label: 'Booking a service' },
        { id: 'pricing', label: 'How it is priced and paid' },
        { id: 'live', label: 'Booking for real' },
        { id: 'practise', label: 'Practising' },
        { id: 'calls', label: 'The calls you use' },
      ]}
    >
      <H2 id="who">Who this is for</H2>
      <P>
        Any business on NexG, whatever it sells, can book NexG’s own services for its customers from
        its own system: a hotel booking an airport transfer for a guest, a shop sending a parcel
        with a NexG courier, a tour company booking a venue. This works alongside the guide for your
        kind of business.
      </P>

      <H2 id="flow">Booking a service</H2>
      <Steps>
        <Step title="See what can be booked">
          <P>
            <C>GET /v1/services</C> lists every service with a stable code. It is public, so you can
            read it before you have a key.
          </P>
        </Step>
        <Step title="Check the trip">
          <P>
            For a courier, <C>POST /v1/delivery/check</C> says whether NexG delivers between the two
            points, how long it usually takes and what it costs.
          </P>
        </Step>
        <Step title="Book it">
          <P>
            <C>POST /v1/orders</C> with the service code and how many. The answer is the order, with
            its total, and it comes back as <C>channel: api</C> in your orders and events.
          </P>
        </Step>
        <Step title="Follow it, or cancel it">
          <P>
            Rider and stage events tell you who is coming and where it is. Cancel free of charge
            until a rider is assigned.
          </P>
        </Step>
      </Steps>
      <CodeBlock
        className="mt-6"
        code={BOOK}
        language="javascript"
        title="A courier, with the client library"
      />
      <P>
        The exact fields for each service are on{' '}
        <A href="/docs/reference/create-order">Book a service</A>.
      </P>

      <H2 id="pricing">How it is priced and paid</H2>
      <List>
        <li>
          A request never states a price. A courier costs what the delivery check quotes for the
          same trip; a transfer is charged per passenger and a venue once, from NexG’s fee settings
          for your city. The total is frozen when you book.
        </li>
        <li>
          It is charged to your business’s account with NexG (<C>on_account</C>). Paying an API
          booking by M-Pesa or card is not available yet.
        </li>
        <li>A service NexG has not priced in your city yet cannot be booked live.</li>
      </List>

      <H2 id="live">Booking for real</H2>
      <P>A live key that books needs two things from NexG:</P>
      <List>
        <li>
          NexG confirms your connection, so the owner can issue a live key with{' '}
          <Strong>Make changes</Strong> (
          <A href="/docs/going-live">From your merchant portal to live</A>).
        </li>
        <li>
          NexG switches on live API bookings for your business, with a monthly limit. Until then a
          live booking is refused with <C>403</C>; past the limit it is refused too, and the message
          gives the figures. Ask NexG support from your merchant portal to switch it on or raise the
          limit.
        </li>
      </List>

      <H2 id="practise">Practising</H2>
      <P>
        A test key books in the sandbox: the same checks, a <C>TEST-</C> reference, nothing sent out
        and nothing charged. A service NexG has not priced in your city yet gets a sample price of
        KES 1,000 a unit, so you can build before prices are set. Then move the test booking along
        the way NexG would, and give it a test rider, to see every event your system will receive.
      </P>
      <Callout tone="note" title="Two kinds of order">
        <p>
          Orders your customers placed on NexG (<C>channel: nexg</C>) and services you booked
          yourself (<C>channel: api</C>) come through the same calls and events. You cancel only the
          second kind.
        </p>
      </Callout>

      <H2 id="calls">The calls you use</H2>
      <CallList
        slugs={[
          'list-services',
          'check-delivery',
          'list-zones',
          'create-order',
          'get-order',
          'list-orders',
          'cancel-order',
          'move-test-order',
          'assign-test-rider',
        ]}
        testOnly={['move-test-order', 'assign-test-rider']}
      />
    </DocPage>
  );
}
