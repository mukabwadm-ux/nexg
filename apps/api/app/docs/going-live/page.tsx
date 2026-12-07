import { DocPage } from '@/components/docs/doc-page';
import { A, C, Callout, H2, List, P, Step, Steps, Strong, Table } from '@/components/docs/prose';
import { pageMetadata } from '@/lib/reference/navigation';

export const metadata = pageMetadata('/docs/going-live');

export default function GoingLivePage() {
  return (
    <DocPage
      href="/docs/going-live"
      toc={[
        { id: 'portal-first', label: 'Your merchant portal comes first' },
        { id: 'steps', label: 'The five steps' },
        { id: 'who-does-what', label: 'Who does what' },
        { id: 'what-needs-nexg', label: 'What needs NexG’s confirmation' },
        { id: 'checklist', label: 'Before you ask NexG' },
        { id: 'after', label: 'After going live' },
      ]}
    >
      <H2 id="portal-first">Your merchant portal comes first</H2>
      <P>
        The API always acts for one business, and that business is on NexG with its own merchant
        portal. That is where NexG knows the business, its branches, its catalogue or offerings, and
        the people who run it. A key is issued for that business, sees only its orders and bookings,
        and is governed by the same rules as the portal.
      </P>
      <P>
        If your business is not on NexG yet,{' '}
        <A href="https://nexgapp.com/merchants/join">join NexG</A> first and finish setting it up.
        The API connects a business that already sells or takes bookings on NexG; it does not
        replace joining.
      </P>

      <H2 id="steps">The five steps</H2>
      <Steps>
        <Step title="Your business is live on NexG">
          <P>
            Your merchant portal is set up and NexG has approved the business. You can still issue
            test keys while you are setting up, so your developer can start early.
          </P>
        </Step>
        <Step title="The owner issues a test key">
          <P>
            The owner of the business signs in to the <A href="/developers">developer console</A>{' '}
            with the same NexG account, chooses the business and issues a <Strong>test key</Strong>{' '}
            (it starts <C>nexg_test_</C>). Only the owner issues keys for a business. Pass the key
            to your developer through a password manager or secret store, never by chat or email.
          </P>
        </Step>
        <Step title="Your developer builds and practises">
          <P>
            Your developer follows the <A href="/docs/merchants">guide for your kind of business</A>{' '}
            and builds against the sandbox. Test keys never touch real orders, bookings or money.
            Add a test webhook endpoint in the console so NexG sends your system events, and use{' '}
            <Strong>Send test event</Strong> to check your handler.
          </P>
          <P>
            Reading your real orders and bookings, and updating your catalogue, need no
            confirmation: the owner can issue a live key for those whenever the business is live.
          </P>
        </Step>
        <Step title="The owner asks NexG to go live">
          <P>
            In the merchant portal, open <Strong>Settings › API and webhooks</Strong> and choose{' '}
            <Strong>Ask NexG to go live</Strong>. Say in a line what your developer tested. Only the
            owner can ask.
          </P>
        </Step>
        <Step title="NexG confirms">
          <P>
            NexG checks the connection and confirms. If something needs fixing, NexG says what in
            the same place, and the owner asks again once it is fixed. Once confirmed, the owner
            issues a <Strong>live key</Strong> with <Strong>Make changes</Strong> in the developer
            console, and your system runs your business for real.
          </P>
        </Step>
      </Steps>

      <H2 id="who-does-what">Who does what</H2>
      <Table
        head={['Who', 'Does', 'Where']}
        rows={[
          [
            'The business owner',
            'Issues and revokes keys, adds webhook endpoints, asks NexG to go live.',
            'Developer console; merchant portal, Settings › API and webhooks',
          ],
          [
            'Your developer',
            'Builds and tests the connection with the key the owner gives them.',
            'These docs, the API reference, the client library',
          ],
          [
            'NexG',
            'Confirms the connection before live changes, and supports you after.',
            'NexG Admin; support from your merchant portal',
          ],
        ]}
      />

      <H2 id="what-needs-nexg">What needs NexG’s confirmation</H2>
      <P>
        A key carries scopes. Everything a live key can <Strong>change</Strong> on your business is
        in one scope, <C>merchant_write</C>, shown as <Strong>Make changes</Strong> in the console,
        and that is the one NexG confirms first.
      </P>
      <Table
        head={['Scope', 'In the console', 'Live key']}
        rows={[
          [<C key="s">public_read</C>, 'Read the public catalog', 'Any time'],
          [
            <C key="s">merchant_read</C>,
            'Read your orders and bookings',
            'Any time, once the business is live',
          ],
          [
            <C key="s">catalogue_write</C>,
            'Update your catalogue',
            'Any time: prices and what is sold out',
          ],
          [
            <C key="s">merchant_write</C>,
            'Make changes',
            'After NexG confirms: start, ready and decline orders; accept, price and run bookings; book NexG services on your account',
          ],
        ]}
      />
      <P>Test keys can carry every scope from the start: in the sandbox nothing is real.</P>

      <H2 id="checklist">Before you ask NexG</H2>
      <List>
        <li>
          Your system receives events at an HTTPS endpoint, checks every signature, and answers{' '}
          <C>2xx</C> quickly. See <A href="/docs/events">Events</A>.
        </li>
        <li>It stores NexG’s ids (order_id, reservation id) and references next to your own.</li>
        <li>
          It handles errors by HTTP status and <C>error.code</C>, waits for <C>Retry-After</C> after
          a <C>429</C>, and retries only what is <A href="/docs/idempotency">safe to retry</A>.
        </li>
        <li>
          It sends <C>expected_version</C> and an <C>Idempotency-Key</C> on every booking change,
          and reads the booking again after a <C>409</C>.
        </li>
        <li>Keys live in a secret store on your server, never in a website, app or repository.</li>
        <li>Someone at your business knows how to revoke a key, in the console or the portal.</li>
      </List>

      <H2 id="after">After going live</H2>
      <List>
        <li>
          Every change your system makes is recorded against its key, in the order’s or booking’s
          history and in NexG’s audit log, the same as a change made in the portal.
        </li>
        <li>
          Your team can keep using the merchant portal alongside your system. Both follow the same
          rules, so they never disagree.
        </li>
        <li>
          NexG can withdraw live changes if a connection misbehaves. Its live keys that make changes
          then stop at once, and the owner sees why in the portal.
        </li>
        <li>
          Watch the <A href="/docs/changelog">changelog</A>: NexG adds to the API without breaking
          what you built.
        </li>
      </List>
      <Callout tone="note" title="Need help?">
        <p>
          Ask NexG support from your merchant portal. Include the key prefix (never the key) and the{' '}
          <C>X-Request-Id</C> header from the error, and NexG can find the request.
        </p>
      </Callout>
    </DocPage>
  );
}
