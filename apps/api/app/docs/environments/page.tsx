import { CodeBlock } from '@/components/docs/code';
import { DocPage } from '@/components/docs/doc-page';
import { A, C, Callout, H2, List, P, Step, Steps, Strong, Table } from '@/components/docs/prose';
import { pageMetadata } from '@/lib/reference/navigation';

export const metadata = pageMetadata('/docs/environments');

const TEST_BOOKING = `HTTP/1.1 201 Created
NexG-Environment: test
Location: /v1/orders/0b7e5c1a-3f2d-4c8e-9a61-5d4f3e2b1a09

{
  "ok": true,
  "data": {
    "booking": {
      "order_id": "0b7e5c1a-3f2d-4c8e-9a61-5d4f3e2b1a09",
      "reference": "TEST-261114-4F9A2C",
      "service": "airport_transfer",
      "quantity": 2,
      "total_cents": 200000,
      "currency": "KES",
      "payment_method": "on_account",
      "scheduled_for": null
    }
  },
  "meta": { "api_version": "v1" }
}`;

const MOVE_TEST_BOOKING = `curl -X POST https://api.nexgapp.com/v1/test/orders/0b7e5c1a-3f2d-4c8e-9a61-5d4f3e2b1a09/status \
  -H "X-Api-Key: $NEXG_TEST_KEY" \
  -H "Content-Type: application/json" \
  -d '{"status": "confirmed"}'`;

export default function EnvironmentsPage() {
  return (
    <DocPage
      href="/docs/environments"
      toc={[
        { id: 'base-urls', label: 'Base URLs' },
        { id: 'today', label: 'Sandbox and live today' },
        { id: 'test-keys', label: 'Test keys' },
        { id: 'moving-test-bookings', label: 'Moving a test booking' },
        { id: 'practising-steps', label: 'Practising your own steps' },
        { id: 'sandbox-to-live', label: 'From sandbox to live' },
        { id: 'keys', label: 'Keys and environments' },
      ]}
    >
      <H2 id="base-urls">Base URLs</H2>
      <Table
        head={['What', 'URL', 'Notes']}
        rows={[
          [
            'The API',
            <C key="u">https://api.nexgapp.com/v1</C>,
            'Every endpoint in the reference.',
          ],
          [
            'Callbacks to NexG',
            <C key="u">https://nexgapp.com/api/…</C>,
            'Where partners send signed events, such as the bank webhook.',
          ],
          [
            'Local development',
            <C key="u">http://localhost:3002</C>,
            'For people working on NexG itself: pnpm --filter @nexg/api dev.',
          ],
        ]}
      />
      <P>
        Use HTTPS for every call. Do not let your HTTP client follow a redirect to another host with
        your key attached.
      </P>

      <H2 id="today">Sandbox and live today</H2>
      <P>
        What sandbox means depends on what you are connecting. Here is where each part of NexG
        stands.
      </P>
      <Table
        head={['Part', 'Sandbox', 'Live']}
        rows={[
          [
            'The NexG API',
            'Test keys (nexg_test_…) on api.nexgapp.com. Everything they change happens in the sandbox.',
            'Live keys on api.nexgapp.com. Reads change nothing. Changes are real, and need NexG’s confirmation first.',
          ],
          [
            'Bank collections',
            'The NexG Sandbox Bank, on NexG’s test deployments. No real money moves.',
            'Not connected yet. The sandbox bank is refused on the production site.',
          ],
          [
            'Your systems (POS, ERP, booking, inventory)',
            'A sandbox connection NexG registers and tests, which may be plain http.',
            'A separate live connection: https on a public host, with live credentials.',
          ],
        ]}
      />
      <Callout tone="note" title="Practise with a test key">
        <p>
          A read cannot change anything at NexG, but a change made with a live key is real: an order
          started, a booking cancelled, a service booked. Build and practise with a test key, and
          the owner issues a live key that makes changes once NexG has confirmed your connection (
          <A href="/docs/going-live">From your merchant portal to live</A>).
        </p>
      </Callout>

      <H2 id="test-keys">Test keys</H2>
      <P>
        Choose <Strong>Test key</Strong> in the <A href="/developers">developer console</A>. A test
        key starts <C>nexg_test_</C> and calls the same URL as a live key. The key decides where a
        request goes, so going live means changing the key and nothing else.
      </P>
      <Table
        head={['', 'Test key', 'Live key']}
        rows={[
          ['Public reads', 'The same live public data.', 'The same live public data.'],
          [
            <C key="e">POST /v1/orders</C>,
            'A sandbox booking with a TEST- reference. Nothing is dispatched, charged or sent to anyone.',
            'A real order, charged to your merchant’s account.',
          ],
          [
            <C key="e">GET /v1/orders</C>,
            'Your test bookings and test customer orders only.',
            'Your real orders only.',
          ],
          [
            'Reservations',
            'Test reservations you make with POST /v1/test/reservations: accept, decline, move, start, complete, cancel, check in, the driver and their position, under the real rules.',
            'Your real bookings.',
          ],
          [
            'Catalogue and booking setup',
            'Reads your real catalogue and setup. A change answers with the result and saves nothing.',
            'Saved, live for the next order or booking.',
          ],
          [
            'Order steps',
            'Start, ready and decline on test customer orders you place with POST /v1/test/orders, under the real rules.',
            'Real, once NexG has confirmed your connection.',
          ],
          [
            'Quote prices and workflow steps',
            'final_price_cents on a test quote, and the steps of a test workflow booking (POST /v1/test/reservations with a workflow offering_model), under the same rules. Pay either with POST /v1/test/reservations/{id}/pay.',
            'Real, once NexG has confirmed your connection.',
          ],
          [
            'Price of a booking',
            'NexG’s price where it has one, otherwise a sample price: KES 1,000 a unit, or KES 1,000 for a flat-priced service.',
            'NexG’s price. A service NexG has not priced in your city is refused.',
          ],
          [
            'Rate limit',
            'A bucket of its own, shared by your test keys.',
            'Your live bucket, shared by your live keys.',
          ],
          [
            <A key="e" href="/docs/events">
              Events
            </A>,
            'Sent to your test endpoints.',
            'Sent to your live endpoints.',
          ],
          [
            'Status changes',
            'You move a test booking yourself, through the API or the developer console.',
            'As the merchant and NexG work on the booking.',
          ],
        ]}
      />
      <P>
        A test booking goes through the same checks as a live one: the key&apos;s scope, the{' '}
        <A href="/docs/idempotency">Idempotency-Key</A>, and every field of the request. Idempotency
        keys used with a test key are kept apart from live ones. A test key can never reach a real
        order, and a live key never writes to the sandbox.
      </P>
      <P>
        Every successful answer to a request with a key carries <C>NexG-Environment</C>, <C>live</C>{' '}
        or <C>test</C>, so your logs show which kind of key made each call.
      </P>
      <CodeBlock className="mt-6" code={TEST_BOOKING} language="http" title="A test booking" />

      <H2 id="moving-test-bookings">Moving a test booking</H2>
      <P>
        A real booking changes as the merchant, NexG and the rider work on it. Nobody works on a
        test booking, so you move it yourself, and each move sends the event a live booking would:{' '}
        <C>booking.status_changed</C>, or <C>booking.stage_changed</C> for a move inside one status
        such as picked_up to arriving. A test ride or courier can also be given a test rider, which
        sends <C>booking.rider_assigned</C>.
      </P>
      <List>
        <li>
          <Strong>With the API:</Strong>{' '}
          <A href="/docs/reference/move-test-order">POST /v1/test/orders/{'{id}'}/status</A>, with a
          test key that has <C>merchant_write</C> and the status or the stage to move to. Assign a
          test rider with{' '}
          <A href="/docs/reference/assign-test-rider">POST /v1/test/orders/{'{id}'}/rider</A>.
        </li>
        <li>
          <Strong>Without code:</Strong> in the <A href="/developers">developer console</A>, under{' '}
          <Strong>Test bookings</Strong>, make a sample booking and press Confirm, Start, Arriving,
          Complete or Cancel, and Assign rider for a ride or courier.
        </li>
      </List>
      <P>
        A booking only moves forward: placed, confirmed, preparing, ready, picked_up, arriving,
        delivered. You may skip ahead, and you may cancel it at any point before it is completed.
        Completed and cancelled are final. A live key cannot move a booking this way.
      </P>
      <CodeBlock
        className="mt-6"
        code={MOVE_TEST_BOOKING}
        language="curl"
        title="Confirm a test booking"
      />

      <H2 id="practising-steps">Practising your own steps</H2>
      <P>
        Your system can also take, on test orders and bookings, the steps it will take on real
        ones, under the same rules and with the same answers:
      </P>
      <List>
        <li>
          <Strong>Orders:</Strong>{' '}
          <A href="/docs/reference/create-test-order">POST /v1/test/orders</A> places a customer
          order from your own catalogue; start, ready and decline it with your test key.
        </li>
        <li>
          <Strong>Quotes:</Strong> make a test reservation with <C>price_required: true</C> and
          accept it with <C>final_price_cents</C>.
        </li>
        <li>
          <Strong>Workflows:</Strong> make a test reservation with a workflow{' '}
          <C>offering_model</C> (a tour, laundry, made to order, a membership, freight or a service
          job) and take its steps. See{' '}
          <A href="/docs/guides/specialist#practise">Specialist workflows</A>.
        </li>
        <li>
          <Strong>Payment:</Strong>{' '}
          <A href="/docs/reference/pay-test-reservation">
            POST /v1/test/reservations/{'{id}'}/pay
          </A>{' '}
          pays a test reservation as the customer would.
        </li>
      </List>

      <H2 id="sandbox-to-live">From sandbox to live</H2>
      <P>
        Banks and partner systems that NexG calls are connected twice: once in sandbox, once in
        live. NexG registers each connection in its admin console, under{' '}
        <Strong>Settings, API &amp; Webhooks</Strong>.
      </P>
      <Steps>
        <Step title="Share your sandbox details">
          <P>
            Give NexG your sandbox base URL, a path it can call to check the connection (such as{' '}
            <C>/health</C>), and how it should authenticate: a bearer token, an API key header, or
            basic authentication. Credentials go into NexG&apos;s vault through the console. Never
            send them by email or chat.
          </P>
        </Step>
        <Step title="NexG tests the connection">
          <P>
            The test runs from NexG&apos;s database, so your credentials are used there and never
            shown to a browser or a person. The connection is marked connected or failing, with the
            status code and the time it took.
          </P>
        </Step>
        <Step title="Test the whole flow">
          <P>
            Run real scenarios end to end in sandbox: for a bank, every outcome the{' '}
            <A href="/docs/bank-transfers">Sandbox Bank</A> can produce, and every webhook retry.
          </P>
        </Step>
        <Step title="Go live">
          <P>
            NexG registers the live connection with your live URL and credentials. A live URL must
            use https and a public host; a local or private address is refused. Bank connections go
            live only after NexG finance approves limits and reconciliation.
          </P>
        </Step>
      </Steps>

      <H2 id="keys">Keys and environments</H2>
      <List>
        <li>
          An API key from the <A href="/developers">developer console</A> is live or test, and both
          work against <C>https://api.nexgapp.com</C>. A test key starts <C>nexg_test_</C>. Keep
          test keys out of production, and live keys out of your tests.
        </li>
        <li>
          Credentials for a connection NexG calls are separate for sandbox and live. A sandbox
          secret must never be reused in live.
        </li>
        <li>
          A shared webhook secret is generated where the sender runs, at least 32 characters long,
          and stored by NexG in its vault. It is never sent by email or chat.
        </li>
      </List>
    </DocPage>
  );
}
