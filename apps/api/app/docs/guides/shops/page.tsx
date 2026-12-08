import { CodeBlock } from '@/components/docs/code';
import { DocPage } from '@/components/docs/doc-page';
import { CallList, KindIntro } from '@/components/docs/guide-parts';
import { A, C, Callout, H2, List, P, Step, Steps, Strong, Table } from '@/components/docs/prose';
import { pageMetadata } from '@/lib/reference/navigation';

export const metadata = pageMetadata('/docs/guides/shops');

const EVENT = `{
  "type": "booking.created",
  "data": {
    "booking": {
      "order_id": "0f1e2d3c-4b5a-4697-8a8b-9c0d1e2f3a4b",
      "reference": "NX-261207-0014",
      "channel": "nexg",
      "status": "confirmed",
      "stage": "confirmed",
      "fulfilment": "delivery",
      "payment_method": "mpesa_stk",
      "payment_status": "paid",
      "subtotal_cents": 145000,
      "total_cents": 161625,
      "branch": { "branch_id": "0f1e2d3c-4b5a-4968-8776-655443322110", "name": "Westlands" },
      "items": [
        {
          "line_id": "6a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
          "item_id": "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e",
          "name": "Chicken biryani",
          "variant": "Large",
          "sku": "BIR-CHK-L",
          "quantity": 2,
          "unit_price_cents": 55000,
          "total_cents": 110000,
          "note": "Extra kachumbari, please."
        }
      ]
    }
  }
}`;

const TILL = `// 1. NexG tells you about a new order (verify the signature first: see Events).
const order = event.data.booking;
if (event.type === 'booking.created' && order.channel === 'nexg') {
  await till.queue(order.branch?.branch_id, order.items); // match lines by sku
}

// 2. When the kitchen starts it, then when it is packed:
await nexg.orders.start(order.order_id);
await nexg.orders.ready(order.order_id); // for a delivery, NexG starts finding a rider

// Or, before starting, decline it. A paid order is refunded in full.
await nexg.orders.decline(order.order_id, { reason: 'out_of_stock', note: 'No biryani left today.' });

// 3. Keep prices and stock in step, up to 100 items a call.
await nexg.catalogue.updateMany([{ id: itemId, available: false }]);`;

const PRACTICE = `// With a test key (nexg_test_…).
const nexg = new NexgClient({ apiKey: process.env.NEXG_TEST_KEY });

// A customer orders from your shop: items from your own catalogue, paid by M-Pesa.
const { order } = await nexg.sandbox.placeOrder();

await nexg.orders.start(order.order_id); // preparing
await nexg.orders.ready(order.order_id); // ready: a delivery looks for a rider

// Try a decline on another one: a paid order is refunded in full.
const second = await nexg.sandbox.placeOrder();
await nexg.orders.decline(second.order.order_id, { reason: 'out_of_stock' });`;

export default function ShopsGuidePage() {
  return (
    <DocPage
      href="/docs/guides/shops"
      toc={[
        { id: 'flow', label: 'How an order flows' },
        { id: 'order', label: 'What an order tells you' },
        { id: 'steps', label: 'Start, ready and decline' },
        { id: 'catalogue', label: 'Prices and stock' },
        { id: 'branches', label: 'Many branches' },
        { id: 'practise', label: 'Practising' },
        { id: 'calls', label: 'The calls you use' },
      ]}
    >
      <KindIntro id="shops" />

      <H2 id="flow">How an order flows</H2>
      <Steps>
        <Step title="A customer orders on NexG">
          <P>
            NexG sends <C>booking.created</C> to your webhook endpoint at once, with what was
            ordered, line by line, and the branch that prepares it. Your till, kitchen screen or ERP
            queues it. No polling needed.
          </P>
        </Step>
        <Step title="Your team starts it">
          <P>
            <C>POST /v1/orders/{'{id}'}/start</C> when the kitchen or store starts. The customer
            sees it being prepared.
          </P>
        </Step>
        <Step title="It is packed">
          <P>
            <C>POST /v1/orders/{'{id}'}/ready</C>. For a delivery NexG starts finding a rider at
            once, and <C>booking.rider_assigned</C> tells you who is coming. For a pickup it shows
            ready to collect.
          </P>
        </Step>
        <Step title="NexG takes it from there">
          <P>
            Pickup, arrival and delivery come back to you as <C>booking.stage_changed</C> and{' '}
            <C>booking.status_changed</C> events, so your system closes the order when it is
            delivered.
          </P>
        </Step>
      </Steps>
      <CodeBlock
        className="mt-6"
        code={TILL}
        language="javascript"
        title="A till, with the client library"
      />

      <H2 id="order">What an order tells you</H2>
      <CodeBlock
        className="mt-6"
        code={EVENT}
        language="json"
        title="booking.created (shortened)"
      />
      <Table
        head={['Field', 'Use it to']}
        rows={[
          [
            <C key="f">channel</C>,
            'Tell a customer’s order (nexg) from a NexG service you booked yourself (api).',
          ],
          [<C key="f">branch</C>, 'Send the order to the store that prepares it.'],
          [
            <C key="f">items[].sku</C>,
            'Match each line to your own product. It is the code you set on the version (variant) in your NexG catalogue.',
          ],
          [<C key="f">items[].note</C>, 'Show the customer’s note to the kitchen.'],
          [
            <C key="f">payment_status</C>,
            'Know it is paid before you start. M-Pesa, card and bank transfer orders must be paid first.',
          ],
          [<C key="f">fulfilment</C>, 'delivery, pickup (the customer collects) or digital.'],
        ]}
      />
      <P>
        Amounts are integer cents: <C>161625</C> is KES 1,616.25. Keep <C>order_id</C> and{' '}
        <C>reference</C> next to your own record. Every field is in the{' '}
        <A href="/docs/reference/get-order">reference</A>.
      </P>

      <H2 id="steps">Start, ready and decline</H2>
      <P>
        These are the merchant portal’s own steps, with its rules, held by NexG’s database. Your
        system and your team in the portal can never disagree, and the order’s history says which
        key took each step.
      </P>
      <List>
        <li>
          Start an order once it is paid: one paid by M-Pesa, card or bank transfer is refused until
          the money is in. Ready comes after start.
        </li>
        <li>
          Decline only before you start, with a reason the customer is shown: <C>out_of_stock</C>,{' '}
          <C>closing</C>, <C>too_busy</C>, <C>cannot_deliver</C> or <C>other</C> with a note. A paid
          order is refunded in full at once.
        </li>
        <li>
          The same step twice answers <C>changed: false</C>, so a retry after a timeout is safe.
        </li>
        <li>
          A step that does not fit the order now answers <C>409 conflict</C> with the reason, for
          example that it is not paid yet.
        </li>
      </List>
      <P>
        Taking steps needs a live key with <Strong>Make changes</Strong>, which the owner issues
        once NexG has confirmed your connection. See{' '}
        <A href="/docs/going-live">From your merchant portal to live</A>.
      </P>

      <H2 id="catalogue">Prices and stock</H2>
      <P>
        Your till or ERP stays the master of prices and stock. Send what changed with{' '}
        <C>PATCH /v1/catalog/items</C>, up to 100 items in one all-or-nothing call: the price in
        whole shillings and whether it is available. It is live for the next order. This needs a key
        with <Strong>Update your catalogue</Strong>, which the owner can issue at any time; a test
        key answers with the result but changes nothing.
      </P>

      <H2 id="branches">Many branches</H2>
      <P>
        One business with many stores, a supermarket chain say, uses one key for the whole business.
        Every order names its <C>branch</C>; route it to that store’s POS. Branch ids are listed by{' '}
        <A href="/docs/reference/get-merchant">GET /v1/catalog/merchants/{'{id}'}</A>.
      </P>
      <Callout tone="soon" title="Coming for chains">
        <p>
          A key per branch, listing orders by branch, and product codes on items that have no
          versions. Until then, filter by <C>branch.branch_id</C> in your system, and match an item
          with no versions by its <C>item_id</C> from <C>GET /v1/catalog/items</C>.
        </p>
      </Callout>

      <H2 id="practise">Practising</H2>
      <List>
        <li>
          Add a test webhook endpoint in the <A href="/developers">developer console</A> and press{' '}
          <Strong>Send test event</Strong> to check your handler and its signature check.
        </li>
        <li>
          Place a test customer order with <C>POST /v1/test/orders</C>: it comes from your own
          catalogue, at your main branch, and <C>booking.created</C> reaches your test endpoint with
          its lines. Then start, ready and decline it with your test key, under the same rules and
          with the same answers as a real order. Send <C>paid: false</C> to see start refused until
          the customer pays.
        </li>
        <li>
          Try catalogue updates with a test key: the answer shows the change, nothing is saved.
        </li>
        <li>
          Read your real orders with a live key that only reads. It needs no confirmation, and it is
          the best way to check your mapping of lines, codes and branches.
        </li>
      </List>
      <CodeBlock
        className="mt-6"
        code={PRACTICE}
        language="javascript"
        title="A practice order, with a test key"
      />

      <H2 id="calls">The calls you use</H2>
      <CallList
        slugs={[
          'list-orders',
          'get-order',
          'start-order',
          'ready-order',
          'decline-order',
          'create-test-order',
          'list-catalogue-items',
          'update-catalogue-items',
          'update-catalogue-item',
          'get-merchant',
        ]}
      />
      <P>
        Customers order on NexG, and so the customer cancels their own order; a business cancels
        only the NexG services it booked itself (
        <A href="/docs/guides/book-services">Book NexG riders and rides</A>).
      </P>
    </DocPage>
  );
}
