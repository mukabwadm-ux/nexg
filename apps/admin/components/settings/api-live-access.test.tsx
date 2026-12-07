import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { type LiveAccessRow, parseLiveAccessRows } from '@/lib/api-live-access';

import { ApiLiveAccessWaiting } from './api-live-access';

const row = (over: Partial<LiveAccessRow>): LiveAccessRow => ({
  merchant_id: '20000000-0000-4000-8000-000000000002',
  trading_name: 'Fixture Kitchen',
  city: 'Nairobi',
  state: 'requested',
  request_note: null,
  requested_at: '2026-12-05T08:30:00Z',
  decision_note: null,
  decided_at: null,
  decided_by: null,
  test_keys: 0,
  last_test_call: null,
  live_change_keys: 0,
  ...over,
});
const render = (rows: LiveAccessRow[] | null) =>
  renderToStaticMarkup(<ApiLiveAccessWaiting rows={rows} />);

describe('Waiting for NexG to confirm, in Settings › API', () => {
  it('lists only the waiting requests, longest wait first, each linking to its merchant', () => {
    const html = render([
      row({
        merchant_id: '20000000-0000-4000-8000-000000000003',
        trading_name: 'Fixture Bakery',
        requested_at: '2026-12-06T08:30:00Z',
        request_note: 'Ready when you are.',
        test_keys: 1,
        last_test_call: '2026-12-06T07:00:00Z',
      }),
      row({}),
      row({
        merchant_id: '20000000-0000-4000-8000-000000000004',
        trading_name: 'Fixture Done',
        state: 'confirmed',
      }),
    ]);
    expect(html).toContain('Waiting for NexG to confirm');
    expect(html.indexOf('Fixture Kitchen')).toBeLessThan(html.indexOf('Fixture Bakery'));
    expect(html).not.toContain('Fixture Done');
    expect(html).toContain('href="/merchants/20000000-0000-4000-8000-000000000002#api-live"');
    expect(html).toContain('Nairobi');
    expect(html).toContain('Asked 5 Dec 2026, 11:30 · No test keys, no test calls yet');
    expect(html).toContain('1 test key, last test call 6 Dec 2026, 10:00');
    expect(html).toContain('Ready when you are.');
    expect(html).toContain('1 business confirmed so far');
  });

  it('says so when nobody is waiting, and when the requests cannot be read', () => {
    expect(render([])).toContain('Nobody is waiting.');
    expect(render([row({ state: 'refused' })])).toContain('Nobody is waiting.');
    expect(render(null)).toContain('The requests could not be read right now.');
  });
});

describe('reading rpc_api_live_access_staff', () => {
  it('keeps well-formed rows and drops the rest', () => {
    expect(parseLiveAccessRows(null)).toEqual([]);
    const rows = parseLiveAccessRows([
      { ...row({}), test_keys: '3', live_change_keys: null, city: null },
      { merchant_id: 'x', state: 'unknown', requested_at: '2026-12-05T08:30:00Z' },
      'nonsense',
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ test_keys: 3, live_change_keys: 0, city: null });
  });
});
