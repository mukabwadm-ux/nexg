import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/app/merchant/settings/developer-actions', () => ({
  loadDeveloperAccess: vi.fn(),
  requestGoLive: vi.fn(),
  revokeDeveloperKey: vi.fn(),
}));

import type { DeveloperAccess, GoLiveAccess } from '@/app/merchant/settings/developer-actions';

import { DEVELOPER_CONSOLE_URL, GOING_LIVE_DOCS_URL, LiveDeveloperAccess } from './developer-live';

const MERCHANT = '22222222-2222-4222-8222-222222222222';

const ACCESS: DeveloperAccess = {
  ok: true,
  isOwner: true,
  keys: [
    {
      id: 'k1',
      prefix: 'a1b2c3d4',
      environment: 'live',
      scopes: ['public_read', 'merchant_read'],
      branchName: null,
      state: 'active',
      createdAt: '2026-11-14T08:00:00+00:00',
      lastUsedAt: null,
    },
    {
      id: 'k2',
      prefix: 'nexg_test_9f8e',
      environment: 'test',
      scopes: ['merchant_write'],
      branchName: null,
      state: 'revoked',
      createdAt: '2026-11-15T08:00:00+00:00',
      lastUsedAt: '2026-11-16T08:00:00+00:00',
    },
  ],
  endpoints: [
    {
      id: 'e1',
      url: 'https://hooks.example.com/nexg',
      environment: 'live',
      enabled: true,
      lastDeliveryAt: '2026-11-17T10:00:00+00:00',
      lastDeliveryOk: true,
      lastStatusCode: 200,
    },
  ],
  goLive: {
    state: 'none',
    requestNote: null,
    requestedAt: null,
    decisionNote: null,
    decidedAt: null,
    businessLive: true,
  },
};

const withGoLive = (goLive: Partial<GoLiveAccess> | null, isOwner = true): DeveloperAccess => ({
  ...(ACCESS as Extract<DeveloperAccess, { ok: true }>),
  isOwner,
  goLive: goLive && { ...(ACCESS as Extract<DeveloperAccess, { ok: true }>).goLive!, ...goLive },
});

const render = (access: DeveloperAccess) =>
  renderToStaticMarkup(<LiveDeveloperAccess merchantId={MERCHANT} initial={access} />);

describe('Settings › API & webhooks for a real workspace', () => {
  it('sends people to the developer console and shows what is connected', () => {
    const html = render(ACCESS);
    expect(html).toContain(`href="${DEVELOPER_CONSOLE_URL}"`);
    expect(html).toContain('Open developer console');
    expect(html).toContain('a1b2c3d4…');
    expect(html).toContain('Public catalogue, Your orders');
    expect(html).toContain('Make changes');
    expect(html).not.toContain('Book services');
    expect(html).toContain('Not used yet');
    expect(html).toContain('Revoked');
    expect(html).toContain('https://hooks.example.com/nexg');
    expect(html).toContain('Worked (200)');
    expect(html).not.toContain('Only the business owner');
    expect(html).not.toContain('Developer access is not available');
  });

  it('offers the owner Revoke on each active key, and nothing on a revoked one', () => {
    const html = render(ACCESS);
    expect(html.match(/>Revoke</g)).toHaveLength(1);
    expect(html).toContain('Revoke a key the moment it may have leaked.');
  });

  it('shows a team member the keys without Revoke', () => {
    const html = render({ ...ACCESS, isOwner: false });
    expect(html).toContain('a1b2c3d4…');
    expect(html).not.toMatch(/>Revoke</);
    expect(html).toContain('Only the business owner can revoke a key.');
  });

  it('tells a team member that only the owner creates keys', () => {
    const html = render({ ...ACCESS, isOwner: false, keys: [], endpoints: [] });
    expect(html).toContain('Only the business owner can create API keys and webhook endpoints.');
    expect(html).toContain('No API keys yet');
    expect(html).toContain('The business owner can add one in the developer console.');
  });

  it('keeps the keys when the endpoints cannot be read, and says why when nothing can', () => {
    expect(render({ ...ACCESS, endpoints: null })).toContain(
      'Your webhook endpoints could not be read right now.',
    );
    const html = render({ ok: false, message: 'Developer access could not be loaded.' });
    expect(html).toContain('Developer access could not be loaded.');
    expect(html).toContain(`href="${DEVELOPER_CONSOLE_URL}"`);
  });
});

describe('Settings › API & webhooks › Going live', () => {
  const ASK = />Ask NexG to go live</;
  const AGAIN = />Ask NexG again</;

  it('explains going live and lets the owner ask, with an optional note', () => {
    const html = render(withGoLive({ state: 'none' }));
    expect(html).toContain('Going live');
    expect(html).toContain('>Off<');
    expect(html).toContain('NexG checks your connection and confirms it first.');
    expect(html).toContain('Reading orders and updating your catalogue work without it.');
    expect(html).toMatch(ASK);
    expect(html).toContain('What did your developer test?');
    expect(html).toContain('maxLength="500"');
    expect(html).toMatch(/<label for="([^"]+)-note"/);
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain(`href="${GOING_LIVE_DOCS_URL}"`);
    expect(html).not.toContain('merchant_write');
  });

  it('tells a team member the owner asks, without the button', () => {
    const html = render(withGoLive({ state: 'none' }, false));
    expect(html).toContain('Your business owner asks NexG to go live.');
    expect(html).not.toMatch(ASK);
    expect(html).not.toContain('<textarea');
  });

  it('says the business goes live on NexG first, and offers no button until then', () => {
    const html = render(withGoLive({ state: 'none', businessLive: false }));
    expect(html).toContain(
      'Your business goes live on NexG first. Then ask NexG to go live with the API.',
    );
    expect(html).not.toMatch(ASK);
    const member = render(withGoLive({ state: 'none', businessLive: false }, false));
    expect(member).toContain('Your business goes live on NexG first.');
    expect(member).not.toMatch(ASK);
  });

  it('shows the request waiting, with when it was asked and the note', () => {
    const html = render(
      withGoLive({
        state: 'requested',
        requestNote: 'We took a test order and marked it ready.',
        requestedAt: '2026-12-07T08:00:00+00:00',
      }),
    );
    expect(html).toContain('Waiting for NexG to confirm');
    expect(html).toContain('Asked on 7 Dec 2026.');
    expect(html).toContain('Note to NexG');
    expect(html).toContain('We took a test order and marked it ready.');
    expect(html).not.toMatch(ASK);
    expect(html).not.toMatch(AGAIN);
  });

  it('shows live changes on, with the date and a way to create a live key', () => {
    const html = render(
      withGoLive({
        state: 'confirmed',
        requestedAt: '2026-12-07T08:00:00+00:00',
        decidedAt: '2026-12-08T08:00:00+00:00',
      }),
    );
    expect(html).toContain('Live changes are on');
    expect(html).toContain('NexG confirmed your connection on 8 Dec 2026.');
    expect(html).toContain('“Make changes”');
    expect(html).toContain('Create a live key');
    expect(html.split(`href="${DEVELOPER_CONSOLE_URL}"`)).toHaveLength(3);
    expect(html).toContain('>On<');
    expect(html).not.toMatch(ASK);

    const member = render(withGoLive({ state: 'confirmed' }, false));
    expect(member).toContain('Live changes are on');
    expect(member).not.toContain('Create a live key');
  });

  it('shows what NexG asked to fix and lets the owner ask again', () => {
    const refused = {
      state: 'refused' as const,
      decisionNote: 'Mark orders ready only when they are.',
      decidedAt: '2026-12-08T08:00:00+00:00',
    };
    const html = render(withGoLive(refused));
    expect(html).toContain('What NexG asked you to fix');
    expect(html).toContain('Mark orders ready only when they are.');
    expect(html).toContain('NexG checked your connection on 8 Dec 2026.');
    expect(html).toContain('Needs fixes');
    expect(html).toMatch(AGAIN);

    const member = render(withGoLive(refused, false));
    expect(member).toContain('What NexG asked you to fix');
    expect(member).toContain('your business owner asks NexG again');
    expect(member).not.toMatch(AGAIN);
    expect(member).not.toMatch(ASK);
  });

  it('keeps the rest of the screen when the state cannot be read', () => {
    const html = render(withGoLive(null));
    expect(html).toContain('Whether this business can go live could not be read right now.');
    expect(html).toContain('a1b2c3d4…');
    expect(html).not.toMatch(ASK);
  });
});
