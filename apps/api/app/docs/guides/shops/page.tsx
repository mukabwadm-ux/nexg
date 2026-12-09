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

export default function ShopsGuidePage() {
  return (
    <DocPage
      href="/docs/guides/shops"
      toc={[
        { id: 'flow', label: 'How an order flows' },
        { id: 'order', label: 'What an order tells you' },
        { id: 'steps', label: 'Start, ready and decline' },
        { id: 'catalogue', label: 'Products, prices and stock' },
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

      <H2 id="catalogue">Products, prices and stock</H2>
      <P>
        Your till, ERP or stock system stays the master of your products. Send them with{' '}
        <A href="/docs/reference/sync-catalogue-items">PUT /v1/catalog/items</A>, up to 100 a call,
        each named by your own product code: a new code makes a product (name and price needed), a
        code NexG knows changes only what you send. They appear in your merchant portal’s Menu page,
        beside the products typed in there, and can be ordered at once. A live key adds new products
        once NexG has confirmed your connection; changing prices and availability never waits.
      </P>
      <P>
        Send stock with <A href="/docs/reference/set-catalogue-stock">PUT /v1/catalog/stock</A>:
        how many of each product, or each version, a branch has, up to 500 counts a call. Each
        order goes to the customer’s nearest branch that has everything in it and takes from that
        branch’s count; a cancelled order puts it back there. Once you count a product at a branch,
        only branches that count it sell it, and it shows as sold out when none of them has any.
        Products added in the portal
        before you had codes are given one in the Menu page; versions (sizes, colours) get theirs in
        the portal’s versions editor.
      </P>
      <P>
        To change only prices or availability by NexG’s ids, <C>PATCH /v1/catalog/items</C> still
        works. All of these need a key with <Strong>Update your catalogue</Strong>; a test key
        answers with the result but changes nothing.
      </P>

      <H2 id="branches">Many branches</H2>
      <P>
        Every order names its <C>branch</C>. A business with many stores, a supermarket chain say,
        can give each store’s till its own key: in the developer console, the owner picks the branch
        when making the key. A branch key lists and steps that branch’s orders only and sends that
        branch’s stock without naming it. Products and prices are shared by every branch, so they
        are sent with a key for the whole business, which also sees every branch’s orders.
      </P>
      <Callout tone="soon" title="Still to come for chains">
        <p>
          One order comes from one branch: a basket no single branch can fill is refused, not
          split. Branch prices and webhooks for one branch come next. Bookings (appointments,
          rentals) work with keys for the whole business only.
        </p>
      </Callout>

      <H2 id="practise">Practising</H2>
      <List>
        <li>
          Add a test webhook endpoint in the <A href="/developers">developer console</A> and press{' '}
          <Strong>Send test event</Strong> to check your handler and its signature check.
        </li>
        <li>
          Try catalogue updates with a test key: the answer shows the change, nothing is saved.
        </li>
        <li>
          Read your real orders with a live key that only reads. It needs no confirmation, and it is
          the best way to check your mapping of lines, codes and branches.
        </li>
      </List>
      <Callout tone="soon" title="Practice orders">
        <p>
          Sample customer orders for test keys, so start, ready and decline can be practised in the
          sandbox. Until then, take your first steps on a real order with your team watching in the
          portal, after NexG confirms.
        </p>
      </Callout>

      <H2 id="calls">The calls you use</H2>
      <CallList
        slugs={[
          'list-orders',
          'get-order',
          'start-order',
          'ready-order',
          'decline-order',
          'list-catalogue-items',
          'sync-catalogue-items',
          'set-catalogue-stock',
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
