import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@nexg/ui', async (original) => ({
  ...(await original<object>()),
  useToast: () => ({ toast: vi.fn() }),
}));

import type { LiveAccessRow } from '@/lib/api-live-access';

import { ApiLiveAccessCard, LiveAccessNoteForm } from './api-live-access-card';

const merchantId = '20000000-0000-4000-8000-000000000002';
const row = (over: Partial<LiveAccessRow> = {}): LiveAccessRow => ({
  merchant_id: merchantId,
  trading_name: 'Fixture Kitchen',
  city: 'Nairobi',
  state: 'requested',
  request_note: 'Our developer has finished testing.',
  requested_at: '2026-12-05T08:30:00Z',
  decision_note: null,
  decided_at: null,
  decided_by: null,
  test_keys: 2,
  last_test_call: '2026-12-06T11:15:00Z',
  live_change_keys: 0,
  ...over,
});
const render = (access: LiveAccessRow | null) =>
  renderToStaticMarkup(
    <ApiLiveAccessCard
      merchantId={merchantId}
      access={access}
      onDecide={async () => ({ ok: true, message: 'Done.' })}
    />,
  );
const buttons = (html: string) =>
  [...html.matchAll(/<button[^>]*>(?:<[^>]+>)*([^<]+)/g)].map((m) => m[1]!.trim());

describe('the live API connection card', () => {
  it('says plainly when nobody has asked, with nothing to decide', () => {
    const html = render(null);
    expect(html).toContain('Live API connection');
    expect(html).toContain('Not asked yet');
    expect(html).toContain('The owner asks from their merchant portal');
    expect(buttons(html)).toEqual([]);
    expect(html).not.toContain('merchant_write');
  });

  it('shows a waiting request with the owner’s note, their practice, and Confirm or Refuse', () => {
    const html = render(row());
    expect(html).toContain('Waiting for NexG');
    expect(html).toContain('Waiting for NexG since 5 Dec 2026, 11:30.');
    expect(html).toContain('From the owner');
    expect(html).toContain('Our developer has finished testing.');
    expect(html).toContain('2 active');
    expect(html).toContain('6 Dec 2026, 14:15');
    expect(html).toContain('Live keys that make changes');
    expect(html).not.toContain('not made a test call');
    expect(buttons(html)).toEqual(['Confirm', 'Refuse']);
  });

  it('warns when they have not made a test call yet', () => {
    const html = render(row({ test_keys: 0, last_test_call: null }));
    expect(html).toContain('None');
    expect(html).toContain('Never');
    expect(html).toContain('They have not made a test call yet.');
  });

  it('shows who confirmed it and when, and offers Withdraw', () => {
    const html = render(
      row({
        state: 'confirmed',
        decided_at: '2026-12-07T09:00:00Z',
        decided_by: 'Ops Fixture',
        live_change_keys: 1,
      }),
    );
    expect(html).toContain('>Confirmed<');
    expect(html).toContain('Confirmed on 7 Dec 2026 by Ops Fixture.');
    expect(html).toContain('1 active');
    expect(buttons(html)).toEqual(['Withdraw']);
  });

  it('shows a refusal with the note the business sees, and lets NexG confirm after all', () => {
    const html = render(
      row({
        state: 'refused',
        decision_note: 'Declining orders failed in testing.',
        decided_at: '2026-12-07T09:00:00Z',
        decided_by: 'Ops Fixture',
      }),
    );
    expect(html).toContain('Not confirmed');
    expect(html).toContain('Refused or withdrawn on 7 Dec 2026 by Ops Fixture.');
    expect(html).toContain('Note shown to the business');
    expect(html).toContain('Declining orders failed in testing.');
    expect(buttons(html)).toEqual(['Confirm']);
  });
});

describe('the note for refusing or withdrawing', () => {
  const form = (kind: 'refuse' | 'withdraw', note: string, liveChangeKeys = 0) =>
    renderToStaticMarkup(
      <LiveAccessNoteForm
        id="note"
        kind={kind}
        note={note}
        liveChangeKeys={liveChangeKeys}
        busy={false}
        onNote={() => undefined}
        onSubmit={() => undefined}
        onCancel={() => undefined}
      />,
    );
  const submit = (html: string) =>
    html.match(/<button[^>]*>(?:<[^>]+>)*(Refuse|Withdraw[^<]*)/)![0];

  it('cannot be sent without a note', () => {
    expect(submit(form('refuse', ''))).toContain('disabled=""');
    expect(submit(form('refuse', '   '))).toContain('disabled=""');
    expect(submit(form('refuse', 'Test calls failed.'))).not.toContain('disabled=""');
    expect(form('refuse', '')).toContain('The business sees this');
  });

  it('warns that withdrawing revokes their live change keys at once', () => {
    const html = form('withdraw', 'Orders declined in error', 2);
    expect(html).toContain('Withdrawing revokes their 2 live keys that make changes at once.');
    expect(submit(html)).toContain('Withdraw and revoke keys');
  });

  it('says what refusing does, with and without live change keys', () => {
    expect(form('refuse', 'x')).toContain('cannot make changes until NexG confirms');
    expect(form('refuse', 'x', 1)).toContain('Refusing revokes their 1 live key that make changes');
  });
});
