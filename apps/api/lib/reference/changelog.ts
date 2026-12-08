import type { ChangelogEntry } from './types';

/**
 * What changed in the NexG API, newest first.
 *
 * Add an entry in the same pull request as the change. The tests check
 * that every live endpoint in `endpoints.ts` has an `added` entry naming
 * its slug, that every slug named here exists, and that dates run newest
 * first, so the reference and this list move together.
 */
export const CHANGELOG: ChangelogEntry[] = [
  {
    date: '2026-12-08',
    kind: 'added',
    title: 'Practise everything with a test key',
    body: [
      'Place a test customer order from your own catalogue with POST /v1/test/orders, then start, ready and decline it with your test key, under the same rules and with the same answers as real orders.',
      'Make a test booking of any workflow kind (a tour, laundry, made to order, a membership, freight or a service job) with POST /v1/test/reservations and a workflow offering_model, and take its steps with POST /v1/reservations/{id}/steps. The steps run under the same workflow rules as live.',
      'Make a test quote with price_required true, accept it with final_price_cents, and pay a test reservation with POST /v1/test/reservations/{id}/pay.',
    ],
    endpoints: ['create-test-order', 'pay-test-reservation'],
  },
  {
    date: '2026-12-08',
    kind: 'changed',
    title: 'Test keys take order steps, workflow steps and quote prices',
    body: [
      'Start, ready and decline now work with a test key, on test customer orders. Workflow steps work with a test key on test workflow bookings, and accept takes final_price_cents on a test quote. Before, a test key was refused.',
      'A test reservation now has price_required, price_guide and workflow, as a real one does. A test booking with a workflow moves only by its steps: start, complete, reschedule and the test status move refuse it.',
    ],
    endpoints: [
      'start-order',
      'ready-order',
      'decline-order',
      'create-test-reservation',
      'move-test-reservation',
      'reservation-step',
      'accept-reservation',
    ],
  },
  {
    date: '2026-12-08',
    kind: 'fixed',
    title: 'Starting a diagnosis takes the customer’s agreement',
    body: [
      'StartDiagnosis on a service job now sends customer_agreed: true, with a note, once the customer agreed the diagnosis. Before, the step was refused.',
    ],
    endpoints: ['reservation-step'],
  },
  {
    date: '2026-12-08',
    kind: 'fixed',
    title: 'Bookings are connected to the booking engine',
    body: [
      'The API is now connected to NexG’s booking engine, so reservations, offerings and resources answer with a live key instead of 503. Read and list reservations; accept, price, decline, reschedule, start, complete and cancel them; check a customer in; take workflow steps; set a driver and share their location; and keep offerings, departures and resources in step.',
      'With a test key, offerings and resources answer from the booking engine too, and changes to them are dry runs. Test reservations work as before.',
      'A 503 from these calls now means the booking engine did not answer for a moment: retry with the same Idempotency-Key.',
    ],
    endpoints: [
      'list-reservations',
      'get-reservation',
      'create-reservation',
      'accept-reservation',
      'decline-reservation',
      'reschedule-reservation',
      'start-reservation',
      'complete-reservation',
      'cancel-reservation',
      'check-in-reservation',
      'reservation-step',
      'set-reservation-driver',
      'share-driver-location',
      'list-offerings',
      'create-offering',
      'update-offering',
      'add-departure',
      'list-resources',
      'create-resource',
      'close-resource',
      'reopen-resource',
    ],
  },
  {
    date: '2026-12-07',
    kind: 'changed',
    title: 'NexG confirms each connection before live changes',
    body: [
      'A live key with merchant_write (Make changes in the developer console) can now be issued, by the business owner, once NexG has confirmed the connection. The owner asks from the merchant portal, under Settings, API and webhooks, after the developer has built and practised with a test key. If NexG asks for fixes, the owner sees why there and asks again.',
      'Reading orders and bookings, and updating the catalogue and booking setup, need no confirmation. NexG can withdraw live changes, which revokes the business’s live keys that make changes at once.',
      'The docs now start from the merchant portal, with one guide for each kind of business on NexG: shops and restaurants, appointments and classes, quotes and transfers, rentals and storage, and specialist workflows, and a page listing every category and subcategory with its guide.',
    ],
    endpoints: ['start-order', 'accept-reservation', 'reservation-step', 'create-order'],
  },
  {
    date: '2026-12-07',
    kind: 'added',
    title: 'Run your customers’ orders from your till',
    body: [
      'A shop’s own till, POS or ERP can now take the steps the merchant portal takes on a customer’s NexG order: POST /v1/orders/{id}/start when the kitchen or store starts it, /ready when it is packed (NexG then starts finding a rider for a delivery), and /decline with a reason before it starts (a paid order is refunded in full). The rules are the portal’s own.',
      'Orders now show what was ordered: channel (nexg or api), fulfilment, subtotal_cents, the branch that prepares it, and items, line by line with the variant and your own sku. Events carry the same, so booking.created tells your system what to prepare and where.',
    ],
    endpoints: ['start-order', 'ready-order', 'decline-order'],
  },
  {
    date: '2026-12-07',
    kind: 'added',
    title: 'Every kind of booking, from your own system',
    body: [
      'Tours, laundry pickup and return, made to order, memberships, freight and service jobs run through their own steps. Their reservations now carry workflow, with the steps you can take now in workflow.next_steps, and POST /v1/reservations/{id}/steps takes one: collect, weigh and price a laundry load, confirm a freight collection, start a tour.',
    ],
    endpoints: ['reservation-step'],
  },
  {
    date: '2026-12-07',
    kind: 'changed',
    title: 'Price a quote when you accept it',
    body: [
      'A quote, or a trip the customer asked you to price, now shows price_required true and its price_guide. Accept it with final_price_cents: the customer then pays that price in full through NexG.',
      'A rental with a deposit shows deposit: what the customer paid with it, and return_due once it is back and NexG owes it to them.',
    ],
    endpoints: ['accept-reservation'],
  },
  {
    date: '2026-11-27',
    kind: 'added',
    title: 'Run your bookings from your own system',
    body: [
      'POST /v1/reservations records a booking your team took by phone or at the desk, so NexG’s calendar holds the time. POST /v1/reservations/{id}/reschedule moves one before it starts; /start and /complete mark the trip begun and done; /cancel cancels one before it starts, and when the customer has paid, NexG refunds them in full (refund_state review_required). POST /v1/reservations/check-in checks the code a customer shows.',
      'POST /v1/offerings and POST /v1/resources add offerings and vehicles, rooms or guides on NexG’s standard terms.',
      'A transfer now carries the customer’s flight number in trip.flight_number. PUT /v1/reservations/{id}/driver/location shares where the driver is, and the customer follows it on their booking while the trip is on; it shows in driver.location.',
      'Test keys can now reschedule, start, complete and cancel test reservations and share their driver’s position, and the developer console sends a sample reservation event (created, status changed or updated) to a test endpoint.',
      'A test key now tries changes to offerings and resources as dry runs: every rule is checked against your real setup and the answer shows the change as it would be, with applied false, but nothing is saved and no event is sent. Live answers carry applied true.',
    ],
    endpoints: [
      'create-reservation',
      'check-in-reservation',
      'reschedule-reservation',
      'start-reservation',
      'complete-reservation',
      'cancel-reservation',
      'create-offering',
      'create-resource',
      'share-driver-location',
    ],
  },
  {
    date: '2026-11-27',
    kind: 'added',
    title: 'Your booking setup and reservations, from your own system',
    body: [
      'Your system can now keep NexG in step. GET /v1/offerings and GET /v1/resources read what you sell and the vehicles, rooms and guides it uses, each with a version. PATCH /v1/offerings/{id} changes a price or stops new bookings, POST /v1/offerings/{id}/departures adds, changes or closes a tour’s departures, and POST /v1/resources/{id}/closures marks a vehicle busy (DELETE opens the time again). Each change needs the version you read and an Idempotency-Key.',
      'POST /v1/reservations/{id}/accept confirms a waiting reservation and /decline declines one that is still unpaid. PUT /v1/reservations/{id}/driver tells the customer who is coming: first name, vehicle and plate, never a phone number. Reservations now carry driver.',
      'Test keys get a sandbox: POST /v1/test/reservations makes a test reservation, POST /v1/test/reservations/{id}/status moves it, and accept, decline, driver and GET /v1/reservations work on it, with events to your test endpoints.',
    ],
    endpoints: [
      'list-offerings',
      'update-offering',
      'add-departure',
      'list-resources',
      'close-resource',
      'reopen-resource',
      'accept-reservation',
      'decline-reservation',
      'set-reservation-driver',
      'create-test-reservation',
      'move-test-reservation',
    ],
  },
  {
    date: '2026-11-27',
    kind: 'added',
    title: 'Reservations: tours, transfers, rentals and appointments',
    body: [
      'GET /v1/reservations lists what customers booked with your business on NexG and what your team entered in the calendar: tour seats, transfers, rentals, appointments, and requests waiting for you. They come oldest change first, and updated_after asks only for what changed since your last call. GET /v1/reservations/{id} reads one, with the name it is under, the trip’s pickup and drop-off, and the notes.',
      'Three new events tell your endpoints as reservations change: reservation.created, reservation.status_changed and reservation.updated. They carry the reservation’s summary; read the guest’s name and the trip with GET /v1/reservations/{id} when one arrives.',
      'A reservation never carries a phone number or an email address. A test key reads none yet.',
    ],
    endpoints: ['list-reservations', 'get-reservation'],
  },
  {
    date: '2026-11-24',
    kind: 'changed',
    title: 'Bookings show their rider',
    body: [
      'Every order now has rider. Once a rider takes the delivery job, it gives the rider’s first name, vehicle and plate, so your team can hand the order to the right person. NexG never shares a rider’s phone number or surname.',
      'From pickup until delivery, rider.location says where the rider is: latitude, longitude, and at, when the rider’s app sent it. It is null before pickup, after delivery, and until the app sends a position. rider is null until a rider takes the job, and after a cancellation.',
      'GET /v1/orders, GET /v1/orders/{id} and every order event carry it, so booking.rider_assigned now says who took the job. In the sandbox, a test rider answers in the same shape: located at the pickup point once picked up, and at the drop-off point while arriving.',
    ],
    endpoints: ['list-orders', 'get-order', 'assign-test-rider'],
  },
  {
    date: '2026-11-23',
    kind: 'changed',
    title: 'Live bookings: NexG’s approval, a monthly limit, couriers priced per km',
    body: [
      'A live key books for real only once NexG has switched on live API bookings for your merchant, with a monthly limit. Until then POST /v1/orders answers 403, and a test key books in the sandbox. A booking that would pass the limit answers 409 conflict.',
      'A courier is now priced per kilometre by the delivery check, once per trip: the fee POST /v1/delivery/check quotes for the same pickup and drop-off is exactly what you pay, and a trip the check refuses is refused with its message. Transfers are still charged per passenger, and venue bookings once.',
      'The sandbox prices couriers the same way, and refuses the trips the live API would refuse.',
    ],
    endpoints: ['create-order'],
  },
  {
    date: '2026-11-23',
    kind: 'added',
    title: 'Cancelling a booking',
    body: [
      'POST /v1/orders/{id}/cancel cancels one of your API bookings, free of charge, until a rider is assigned. NexG cancels the dispatch job, keeps your reason with the order and sends booking.status_changed.',
      'After a rider is assigned, or once the booking is under way or paid, the answer is 409 with the new error code conflict, and NexG support handles it. Cancelling twice answers the same, so a retry is safe. A test key cancels sandbox bookings under the same rule.',
    ],
    endpoints: ['cancel-order'],
  },
  {
    date: '2026-11-23',
    kind: 'added',
    title: 'TypeScript client library',
    body: [
      'npm install @nexg-org/api-client: a typed method for every endpoint, retries after a 429 or a server error where sending again is safe, an idempotency key on every booking, pagination, and verifyWebhook for the order events NexG posts to you. No dependencies; Node 20 or later, Deno, Bun and edge runtimes.',
    ],
    endpoints: [],
  },
  {
    date: '2026-11-18',
    kind: 'added',
    title: 'Update many catalogue items at once',
    body: [
      'PATCH /v1/catalog/items changes the price or availability of up to 100 of your items in one call, so a till or ERP can keep a whole price list in step without one call per item. Each change follows the rules of PATCH /v1/catalog/items/{id}.',
      'It is all or nothing: if any item is refused, nothing in the call is saved, and ids your merchant does not have come back together, each named by its place in the list. One call costs one token. A test key answers with the result and saves nothing.',
    ],
    endpoints: ['update-catalogue-items'],
  },
  {
    date: '2026-11-18',
    kind: 'added',
    title: 'Can NexG deliver here?',
    body: [
      'POST /v1/delivery/check takes a pickup and a drop-off and answers whether NexG can deliver the trip now, and why not when it cannot: a pickup or drop-off outside the areas NexG serves, a trip longer than NexG goes, or deliveries into the drop-off zone paused.',
      'When it can, the answer gives the city, the zone at each end, the straight-line distance, the drop-off zone’s usual delivery time and the delivery fee from NexG’s rate card. It needs no key, like the zone list.',
    ],
    endpoints: ['check-delivery'],
  },
  {
    date: '2026-11-18',
    kind: 'added',
    title: 'OpenAPI spec and Postman collection',
    body: [
      'https://api.nexgapp.com/openapi.json describes every endpoint in OpenAPI 3.1, for code generators and API clients. https://api.nexgapp.com/postman.json is a Postman collection of the same: import it and set apiKey to a test key.',
      'Both are built from the same source as this reference, so they always match it.',
    ],
    endpoints: [],
  },
  {
    date: '2026-11-18',
    kind: 'added',
    title: 'Rider milestones in order events',
    body: [
      'booking.stage_changed: a booking’s stage changed inside the same status, such as picked_up to arriving, or preparing to ready. Every stage change now sends exactly one event: booking.status_changed when the status changes, booking.stage_changed when it does not.',
      'booking.rider_assigned: a rider took the booking’s delivery job, and again when another rider takes over. It carries the booking and assigned_at; details about the rider will follow.',
      'In the sandbox, POST /v1/test/orders/{id}/rider gives a test ride or courier a test rider. The console’s Test bookings card has the same button.',
    ],
    endpoints: ['assign-test-rider'],
  },
  {
    date: '2026-11-18',
    kind: 'changed',
    title: 'Test bookings move by stage too',
    body: [
      'POST /v1/test/orders/{id}/status takes a stage (confirmed, preparing, ready, picked_up, arriving, delivered or cancelled) as well as a status, so you can try booking.stage_changed. The answer then also gives previous_stage.',
    ],
    endpoints: ['move-test-order'],
  },
  {
    date: '2026-11-17',
    kind: 'added',
    title: 'Updating your catalogue',
    body: [
      'PATCH /v1/catalog/items/{id} changes an item’s price or availability, so your own till or ERP can keep NexG in step. A live change applies to the next order; a test key answers with the result and saves nothing.',
      'GET /v1/catalog/items lists every item of your merchant, sold-out ones included, with the ids to update.',
      'Both use catalogue_write, a new scope that an owner can put on a live key in the developer console. It cannot book services or read orders.',
    ],
    endpoints: ['list-catalogue-items', 'update-catalogue-item'],
  },
  {
    date: '2026-11-17',
    kind: 'fixed',
    title: 'Every request checks its key and spends its tokens',
    body: [
      'On the public read endpoints, NexG could reuse a key check and a token spend for up to five minutes, the time it keeps their data. Repeated requests with a key then spent no tokens, and a revoked key kept working until that time ran out. Now the key is checked and the tokens are spent on every request, and a revoked key is refused at once everywhere.',
    ],
    endpoints: [
      'list-merchants',
      'get-merchant',
      'list-zones',
      'list-experiences',
      'list-services',
    ],
  },
  {
    date: '2026-11-17',
    kind: 'added',
    title: 'Test bookings that move',
    body: [
      'A test booking no longer stays requested. Move it to confirmed, in_progress, completed or cancelled with POST /v1/test/orders/{id}/status and a test key, and each move sends booking.status_changed to your test endpoints, so you can build for status changes before you go live.',
      'The developer console can do the same without code: under Test bookings, make a sample booking and move it on with a button.',
    ],
    endpoints: ['move-test-order'],
  },
  {
    date: '2026-11-17',
    kind: 'added',
    title: 'Revoking keys',
    body: [
      'The developer console now lists your keys, named by their first characters, and revokes them. Every request with a revoked key is refused from that moment.',
      'A merchant’s keys can be revoked by its owner, in the console or in Settings › API & webhooks on nexgapp.com. A key with no merchant can be revoked by whoever issued it.',
    ],
    endpoints: [],
  },
  {
    date: '2026-11-17',
    kind: 'added',
    title: 'Order events',
    body: [
      'NexG now posts an event to your server when one of your bookings is created or its status changes, so you no longer have to poll. Add an https endpoint, live or test, in the developer console, under Webhooks.',
      'Each event is signed with the endpoint’s secret, the same way banks sign the events they send NexG, and is retried for about two days until your server answers 2xx. The console lists each endpoint’s recent deliveries and sends a test event on request.',
    ],
    endpoints: [],
  },
  {
    date: '2026-11-17',
    kind: 'changed',
    title: 'A status for every booking',
    body: [
      'Orders now carry status beside stage: requested, confirmed, in_progress, completed or cancelled, the same five words for every kind of booking. stage keeps the detail, such as picked_up. A booking completed and later disputed or refunded stays completed.',
    ],
    endpoints: ['list-orders', 'get-order'],
  },
  {
    date: '2026-11-17',
    kind: 'changed',
    title: 'Every branch of a merchant',
    body: [
      'GET /v1/catalog/merchants/{id} now lists every open branch in data.branches, the primary one first, with its address, position, contact and today’s hours. The merchant’s own branch_ fields still describe the primary branch.',
    ],
    endpoints: ['get-merchant'],
  },
  {
    date: '2026-11-14',
    kind: 'fixed',
    title: 'A venue booking is charged once',
    body: [
      'POST /v1/orders charged a flat-priced service, such as a venue booking, its price times the quantity. It is now charged once per booking, whatever the quantity. Transfers and couriers are still charged per passenger or parcel.',
    ],
    endpoints: ['create-order'],
  },
  {
    date: '2026-11-14',
    kind: 'added',
    title: 'Test keys and a sandbox for bookings',
    body: [
      'The developer console issues test keys as well as live ones. A test key starts nexg_test_ and calls the same URL. It reads the same public data, but POST /v1/orders with it records a sandbox booking with a TEST- reference that never becomes an order, and GET /v1/orders reads those test bookings, never real orders.',
      'A test booking goes through the same checks as a live one. Where NexG has not priced a service in your city yet, it gets a sample price of KES 1,000 a unit. Test keys spend from a rate-limit bucket of their own, and every successful answer to a request with a key names its kind in the NexG-Environment header.',
    ],
    endpoints: [],
  },
  {
    date: '2026-11-14',
    kind: 'added',
    title: 'Book a service',
    body: [
      'POST /v1/orders books a service for your guests, such as an airport transfer, a courier or a venue, with a key that has merchant_write. NexG prices it from its fee settings for your city, and the booking is charged to your merchant’s account.',
      'Every booking needs an Idempotency-Key: a retry with the same key gets the first answer back and never books twice. The answer is 201 with the receipt as data.booking and a Location header for the full order.',
      'A service can be booked in a city once NexG has priced it there, and there is no test mode yet: every booking is a real order.',
    ],
    endpoints: ['create-order'],
  },
  {
    date: '2026-11-11',
    kind: 'fixed',
    title: 'Keys are always checked, and every /v1 answer is JSON',
    body: [
      'A key sent as X-Api-Key to merchants, a merchant, experiences, zones or services could be answered from NexG’s cache without being checked, so an unknown or revoked key got 200 instead of 401. A request that carries a key is now never answered from a cache: the key is checked and the request spends tokens every time. Requests without a key are cached as before.',
      'Answers to requests with a key carry RateLimit-Remaining: the whole tokens left in your bucket after that request.',
      'A path under /v1 that is not an endpoint answers 404 not_found as JSON instead of a web page, and a method an endpoint does not accept answers 405 method_not_allowed with an Allow header instead of an empty body.',
    ],
    endpoints: [
      'list-merchants',
      'get-merchant',
      'list-zones',
      'list-experiences',
      'list-services',
      'list-orders',
      'get-order',
    ],
  },
  {
    date: '2026-11-10',
    kind: 'added',
    title: 'Read one order by id',
    body: [
      'GET /v1/orders/{id} returns one of your merchant’s orders, as the same object the list returns. It needs a key with merchant_read; an id from another merchant is answered as not found.',
    ],
    endpoints: ['get-order'],
  },
  {
    date: '2026-11-10',
    kind: 'fixed',
    title: 'Your orders, lists, paging, search and error statuses',
    body: [
      'GET /v1/orders works: every call used to fail with 500 inside the database read behind it. Pages of orders now start with the newest and follow the cursor without losing any.',
      'limit is accepted (1 to 100) instead of always being refused. Pages after the first no longer skip merchants or events. A cursor the endpoint did not issue is refused with 400 instead of starting again at page one.',
      'q may contain commas and parentheses. GET /v1/experiences lists upcoming events again: ticket_bands and suggested_blocks are lists, as the database stores them. An unknown city on experiences returns an empty list instead of every city.',
      'An unknown merchant answers 404 instead of 400, and server failures answer 500 instead of 400, always with the JSON error body. NexG now logs the X-Request-Id of every server error, so a quoted id can be traced.',
    ],
    endpoints: ['list-merchants', 'get-merchant', 'list-zones', 'list-experiences', 'list-orders'],
  },
  {
    date: '2026-11-10',
    kind: 'docs',
    title: 'New developer documentation',
    body: [
      'A new home page, guides to authentication, errors, rate limits, webhooks and connecting your systems, and an endpoint reference with request samples in curl, JavaScript and Python.',
      'The reference and this changelog are generated from one registry that is checked against the API’s routes on every change, and they list known issues alongside each endpoint.',
    ],
    endpoints: [],
  },
  {
    date: '2026-11-10',
    kind: 'added',
    title: 'Bank collections and the signed bank webhook',
    body: [
      'Banks can send signed collection events to NexG, verified with an HMAC-SHA256 signature in X-Bank-Signature. Each event is recorded once, and only a verified event marks an order paid.',
      'Available with the NexG Sandbox Bank on test deployments. The production site waits for a real bank.',
    ],
    endpoints: ['bank-webhook', 'bank-webhook-check'],
  },
  {
    date: '2026-11-09',
    kind: 'changed',
    title: 'Developer console sign-in checks for bots',
    body: [
      'Signing in to the developer console now includes a Cloudflare Turnstile check, like the rest of nexgapp.com. API keys and requests are unaffected.',
    ],
    endpoints: [],
  },
  {
    date: '2026-11-02',
    kind: 'changed',
    title: 'One rate-limit bucket per merchant or developer',
    body: [
      'Requests spend tokens from a single bucket shared by all of a merchant’s keys (or all of a developer’s keys without a merchant), refilled each minute. Public reads cost 1 token and merchant order reads cost 3. A 429 carries Retry-After in seconds.',
      'Requests without a key share one anonymous bucket of 120 tokens a minute.',
      'Merchant keys stop working while the merchant is paused, suspended or delisted, or while its application is waiting for approval. They work again once it may operate.',
    ],
    endpoints: [
      'list-merchants',
      'get-merchant',
      'list-zones',
      'list-experiences',
      'list-services',
      'list-orders',
    ],
  },
  {
    date: '2026-10-22',
    kind: 'added',
    title: 'Read your merchant orders',
    body: [
      'GET /v1/orders returns the orders of the merchant your key is bound to, newest first. It needs a key with merchant_read; the key, never the request, decides the merchant.',
    ],
    endpoints: ['list-orders'],
  },
  {
    date: '2026-10-21',
    kind: 'added',
    title: 'NexG API v1',
    body: [
      'Public reads of live merchants and their catalogues, delivery zones, upcoming experiences and bookable services, all under /v1.',
      'The developer console at api.nexgapp.com/developers issues keys, chosen by merchant name rather than by id.',
    ],
    endpoints: [
      'list-merchants',
      'get-merchant',
      'list-zones',
      'list-experiences',
      'list-services',
    ],
  },
];
