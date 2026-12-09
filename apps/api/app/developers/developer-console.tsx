'use client';

import { Button, Card, CardContent, CardHeader, CardTitle } from '@nexg/ui';
import { Building2, CheckCircle2, FlaskConical } from 'lucide-react';
import { useState, useTransition } from 'react';

import type { DeveloperMerchant, LiveChanges } from '@/lib/merchants';

import { issueApiKey } from './actions';

type Environment = 'live' | 'test';

const ENVIRONMENTS: { id: Environment; label: string; hint: string }[] = [
  {
    id: 'live',
    label: 'Live key',
    hint: 'Real data: the public catalog and your merchant’s real orders.',
  },
  {
    id: 'test',
    label: 'Test key',
    hint: 'For building. Bookings go to a sandbox and never become orders.',
  },
];

const MAKE_CHANGES_HINT =
  'Start, ready and decline your customers’ orders; accept, price and run bookings; book NexG services on your account.';

function scopeOptions(environment: Environment, liveChanges: LiveChanges | null) {
  return [
    {
      id: 'public_read',
      label: 'Read the public catalog',
      hint: 'Merchants, zones, experiences, services. Start here.',
      disabled: false,
    },
    environment === 'test'
      ? {
          id: 'merchant_read',
          label: 'Read your test orders and bookings',
          hint: 'GET /v1/orders and /v1/reservations list what your test keys made, never real ones.',
          disabled: false,
        }
      : {
          id: 'merchant_read',
          label: 'Read your orders and bookings',
          hint: 'Your customers’ orders and bookings, with their lines, branch and steps.',
          disabled: false,
        },
    environment === 'test'
      ? {
          id: 'merchant_write',
          label: 'Make changes in the sandbox',
          hint: 'Test bookings and changes to test reservations. Nothing real is changed, dispatched or charged.',
          disabled: false,
        }
      : {
          id: 'merchant_write',
          label: 'Make changes',
          hint:
            liveChanges === 'confirmed'
              ? MAKE_CHANGES_HINT
              : `${MAKE_CHANGES_HINT} Needs NexG’s confirmation first: ${LIVE_CHANGES_STATE[liveChanges ?? 'none']}`,
          disabled: liveChanges !== 'confirmed',
        },
    environment === 'test'
      ? {
          id: 'catalogue_write',
          label: 'Try catalogue updates',
          hint: 'PATCH /v1/catalog/items/{id} answers with the result but changes nothing.',
          disabled: false,
        }
      : {
          id: 'catalogue_write',
          label: 'Update your catalogue',
          hint: 'Prices and what is sold out, from your till or ERP (PATCH /v1/catalog/items/{id}). Live for the next order.',
          disabled: false,
        },
  ];
}

const LIVE_CHANGES_LABEL: Record<LiveChanges, string | null> = {
  none: null,
  requested: 'waiting for NexG to confirm live changes',
  confirmed: 'live changes confirmed',
  refused: 'NexG asked for changes before going live',
};

/** Where NexG's confirmation stands, said to the developer. */
const LIVE_CHANGES_STATE: Record<LiveChanges, string> = {
  none: 'your business owner asks NexG to go live in the merchant portal (Settings, API and webhooks).',
  requested: 'your business owner has asked, and NexG is checking.',
  confirmed: 'confirmed.',
  refused: 'NexG asked for changes; your business owner sees what in the merchant portal.',
};

/** The first call worth making with a new key: a test booking if it can book. */
function firstCall(rawKey: string, scopes: string[]) {
  if (scopes.includes('merchant_write')) {
    return `curl -X POST https://api.nexgapp.com/v1/orders \\
  -H "X-Api-Key: ${rawKey}" \\
  -H "Idempotency-Key: my-first-test-booking-0001" \\
  -H "Content-Type: application/json" \\
  -d '{"service": "airport_transfer", "quantity": 2,
       "pickup_label": "JKIA Terminal 1A", "pickup_lat": -1.3192, "pickup_lng": 36.9278,
       "dropoff_label": "Westlands, Nairobi", "dropoff_lat": -1.2648, "dropoff_lng": 36.8027}'`;
  }
  if (scopes.includes('catalogue_write')) {
    return `curl -H "X-Api-Key: ${rawKey}" \\
  https://api.nexgapp.com/v1/catalog/items`;
  }
  return `curl -H "X-Api-Key: ${rawKey}" \\
  https://api.nexgapp.com/v1/catalog/merchants`;
}

/**
 * The key issuing form.
 *
 * The merchant is chosen from a list, not typed as a UUID. A person
 * does not know their merchant id, and asking for one turns a
 * two-minute task into a database query. Where the list is empty the
 * form says what to do about that instead of showing a field that
 * cannot be filled in correctly.
 *
 * Booking is offered on test keys only. A test booking never becomes
 * an order; who may book for real is NexG's decision.
 */
export function DeveloperConsole({
  merchants,
  email,
}: {
  merchants: DeveloperMerchant[];
  email: string | null;
}) {
  const [pending, startTransition] = useTransition();
  const [environment, setEnvironment] = useState<Environment>('live');
  const [scopes, setScopes] = useState<string[]>(['public_read']);
  const [merchantId, setMerchantId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [rateLimit, setRateLimit] = useState(60);
  const [issued, setIssued] = useState<{
    rawKey: string;
    keyPrefix: string;
    scopes: string[];
    environment: Environment;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const wantsMerchantScope = scopes.some(
    (s) => s === 'merchant_read' || s === 'merchant_write' || s === 'catalogue_write',
  );

  function toggleScope(scope: string) {
    setScopes((current) =>
      current.includes(scope) ? current.filter((s) => s !== scope) : [...current, scope],
    );
  }

  const liveChanges = merchants.find((m) => m.id === merchantId)?.liveChanges ?? null;

  function chooseEnvironment(next: Environment) {
    setEnvironment(next);
    // Making changes live needs NexG's confirmation: dropped rather than left ticked out of sight.
    if (next === 'live' && liveChanges !== 'confirmed') {
      setScopes((current) => current.filter((s) => s !== 'merchant_write'));
    }
  }

  const branches = merchants.find((m) => m.id === merchantId)?.branches ?? [];
  const isOwner = merchants.find((m) => m.id === merchantId)?.role === 'owner';

  function chooseMerchant(next: string) {
    setMerchantId(next);
    setBranchId('');
    const confirmed = merchants.find((m) => m.id === next)?.liveChanges === 'confirmed';
    if (environment === 'live' && !confirmed) {
      setScopes((current) => current.filter((s) => s !== 'merchant_write'));
    }
  }

  function submit(formData: FormData) {
    startTransition(async () => {
      setError(null);
      const result = await issueApiKey(formData);
      if (result.ok) {
        setIssued(result.key);
      } else {
        setError(result.message);
      }
    });
  }

  if (issued) {
    const test = issued.environment === 'test';
    return (
      <div className="space-y-6">
        <Card className="border-ink/20 border-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              {test ? 'Your test key' : 'Your key'}
              {test && (
                <span className="border-ink/30 text-ink/80 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold">
                  <FlaskConical className="h-3 w-3" aria-hidden="true" />
                  Test
                </span>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-ink/80 text-sm">
              This is the only time it will be shown. We store a hash, so it cannot be recovered
              later. Copy it now.
            </p>
            <pre className="bg-ink text-bg overflow-x-auto whitespace-pre-wrap break-all rounded p-4 font-mono text-xs">
              {issued.rawKey}
            </pre>
            <p className="text-ink/60 text-xs">Scopes: {issued.scopes.join(', ')}</p>
            {test && (
              <p className="text-ink/80 text-sm">
                Bookings made with this key go to the sandbox: they get a TEST- reference and never
                become orders. Successful answers to it carry the header{' '}
                <code className="font-mono text-xs">NexG-Environment: test</code>.
              </p>
            )}
            <pre className="bg-surface overflow-x-auto whitespace-pre-wrap rounded p-3 font-mono text-xs">
              {firstCall(issued.rawKey, issued.scopes)}
            </pre>
            <div className="flex flex-wrap gap-3">
              <Button onClick={() => setIssued(null)}>Issue another</Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {email && (
        <p className="text-ink/60 text-sm">
          Signed in as <span className="text-ink font-semibold">{email}</span>
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Issue an API key</CardTitle>
        </CardHeader>
        <CardContent>
          <form action={submit} className="space-y-6">
            <fieldset className="space-y-3">
              <legend className="mb-2 text-sm font-bold">Live or test?</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {ENVIRONMENTS.map((e) => (
                  <label
                    key={e.id}
                    className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
                      environment === e.id
                        ? 'border-ink bg-bg'
                        : 'border-border hover:border-border-strong'
                    }`}
                  >
                    <input
                      type="radio"
                      name="environment"
                      value={e.id}
                      checked={environment === e.id}
                      onChange={() => chooseEnvironment(e.id)}
                      className="mt-1"
                    />
                    <span>
                      <span className="flex items-center gap-2 text-sm font-medium">
                        {e.id === 'test' && (
                          <FlaskConical className="text-ink/50 h-4 w-4" aria-hidden="true" />
                        )}
                        {e.label}
                      </span>
                      <span className="text-ink/60 block text-xs">{e.hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className="space-y-3">
              <legend className="mb-2 text-sm font-bold">What will this key do?</legend>
              {scopeOptions(environment, liveChanges).map((s) => (
                <label
                  key={s.id}
                  className={`flex items-start gap-3 ${s.disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
                >
                  <input
                    type="checkbox"
                    name="scopes"
                    value={s.id}
                    checked={scopes.includes(s.id)}
                    onChange={() => toggleScope(s.id)}
                    disabled={s.disabled}
                    className="mt-1"
                  />
                  <span>
                    <span className="font-medium">{s.label}</span>
                    <span className="text-ink/60 block text-xs">{s.hint}</span>
                  </span>
                </label>
              ))}
              {environment === 'live' && liveChanges !== 'confirmed' && (
                <p className="text-ink/60 text-xs">
                  Build and practise with a test key first. When it works, your business owner asks
                  NexG to go live in the merchant portal, and NexG confirms.{' '}
                  <a href="/docs/going-live" className="underline">
                    How going live works
                  </a>
                </p>
              )}
            </fieldset>

            <fieldset className="space-y-3">
              <legend className="text-sm font-bold">Merchant</legend>

              {merchants.length > 0 ? (
                <>
                  <p className="text-ink/60 text-xs">
                    {wantsMerchantScope
                      ? 'Choose the merchant this key acts for. The merchant scopes above need one.'
                      : 'Optional. A key with no merchant sees public data only.'}
                  </p>

                  <div className="space-y-2">
                    <label
                      className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
                        merchantId === ''
                          ? 'border-ink bg-bg'
                          : 'border-border hover:border-border-strong'
                      }`}
                    >
                      <input
                        type="radio"
                        name="merchant_id"
                        value=""
                        checked={merchantId === ''}
                        onChange={() => chooseMerchant('')}
                        className="mt-1"
                      />
                      <span>
                        <span className="text-sm font-medium">No merchant</span>
                        <span className="text-ink/60 block text-xs">
                          Public data only. The right choice while you are evaluating the API.
                        </span>
                      </span>
                    </label>

                    {merchants.map((m) => (
                      <label
                        key={m.id}
                        className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
                          merchantId === m.id
                            ? 'border-ink bg-bg'
                            : 'border-border hover:border-border-strong'
                        }`}
                      >
                        <input
                          type="radio"
                          name="merchant_id"
                          value={m.id}
                          checked={merchantId === m.id}
                          onChange={() => chooseMerchant(m.id)}
                          className="mt-1"
                        />
                        <span className="flex-1">
                          <span className="flex items-center gap-2 text-sm font-medium">
                            <Building2 className="text-ink/50 h-4 w-4" aria-hidden="true" />
                            {m.tradingName}
                            {m.bookable && (
                              <CheckCircle2
                                className="h-4 w-4 text-green-600"
                                aria-label="Live and taking bookings"
                              />
                            )}
                          </span>
                          <span className="text-ink/60 block text-xs">
                            {[
                              m.cityName,
                              m.bookable ? 'live' : m.status.replace(/_/g, ' '),
                              m.role,
                              LIVE_CHANGES_LABEL[m.liveChanges],
                            ]
                              .filter(Boolean)
                              .join(' - ')}
                          </span>
                        </span>
                      </label>
                    ))}
                  </div>

                  {merchantId && isOwner && branches.length > 1 && (
                    <div className="space-y-1 pt-1">
                      <label htmlFor="branch_id" className="text-sm font-bold">
                        Branch
                      </label>
                      <select
                        id="branch_id"
                        name="branch_id"
                        value={branchId}
                        onChange={(e) => setBranchId(e.target.value)}
                        className="border-border bg-surface w-full rounded-lg border p-2 text-sm"
                      >
                        <option value="">Whole business</option>
                        {branches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                            {b.primary ? ' (main)' : ''}
                          </option>
                        ))}
                      </select>
                      <p className="text-ink/60 text-xs">
                        {branchId
                          ? 'This key reads and steps this branch’s orders only and sends this branch’s stock. It cannot change products, which every branch shares, or use bookings.'
                          : 'This key works for every branch. Choose a branch for a till or stock system that serves one branch.'}
                      </p>
                    </div>
                  )}

                  {wantsMerchantScope && !merchantId && (
                    <p className="text-danger text-xs font-semibold">
                      Pick a merchant above, or untick the merchant scopes to issue a public-only
                      key.
                    </p>
                  )}
                </>
              ) : (
                <div className="border-border bg-surface rounded-lg border p-4">
                  <p className="text-ink text-sm font-bold">No merchants on this account</p>
                  <p className="text-ink/70 mt-1 text-xs">
                    You can still issue a key for the public catalog. Reading orders and making test
                    bookings need a key for a merchant you own.
                  </p>
                  <input type="hidden" name="merchant_id" value="" />
                </div>
              )}
            </fieldset>

            <div className="space-y-2">
              <label htmlFor="rate_limit" className="text-sm font-bold">
                Tokens per minute
              </label>
              <input
                id="rate_limit"
                name="rate_limit"
                type="number"
                min={10}
                max={600}
                value={rateLimit}
                onChange={(e) => setRateLimit(Number(e.target.value))}
                className="w-32 rounded border px-3 py-2 text-sm"
              />
              <p className="text-ink/60 text-xs">
                Keys share one bucket per merchant or developer. Public reads and catalogue updates
                cost one token, order reads three and bookings five. Adding a key does not add a
                separate quota. Test keys have a bucket of their own, so testing never uses up your
                live quota.
              </p>
            </div>

            {error && (
              <p
                role="alert"
                className="text-danger border-danger/40 bg-danger/5 rounded border px-3 py-2 text-sm font-semibold"
              >
                {error}
              </p>
            )}

            <Button type="submit" disabled={pending}>
              {pending ? 'Issuing...' : environment === 'test' ? 'Issue test key' : 'Issue key'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
