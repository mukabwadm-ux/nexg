import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ rpc: vi.fn() }));
const revalidated = vi.hoisted(() => [] as string[]);
vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: (path: string) => revalidated.push(path) }));
vi.mock('@/lib/supabase/server', () => ({ createClient: () => db }));
/* Not used by the decision; kept out so the test loads only what it needs. */
vi.mock('@/lib/merchant-agreement-signing', () => ({}));
vi.mock('@/lib/merchant-dpa-signing', () => ({}));
vi.mock('@/lib/merchant-live-email', () => ({}));

import { decideApiLiveAccess } from './actions';

const MERCHANT = '20000000-0000-4000-8000-000000000002';
const ok = { data: { merchant_id: MERCHANT, state: 'confirmed' }, error: null };
const failed = (error: { code: string; message: string; hint?: string }) => ({
  data: null,
  error: { details: '', hint: null, ...error },
});

describe('deciding a merchant’s live API connection', () => {
  beforeEach(() => {
    db.rpc.mockReset();
    revalidated.length = 0;
  });

  it('confirms with the merchant and no note', async () => {
    db.rpc.mockResolvedValueOnce(ok);
    expect(await decideApiLiveAccess(MERCHANT, 'confirm', '  ')).toEqual({
      ok: true,
      message: 'Confirmed. The owner can now issue live keys that make changes.',
    });
    expect(db.rpc).toHaveBeenCalledWith('rpc_api_live_access_decide', {
      p_merchant_id: MERCHANT,
      p_confirm: true,
    });
    expect(revalidated).toEqual([`/merchants/${MERCHANT}`, '/settings']);
  });

  it('refuses with the trimmed note, which the business sees', async () => {
    db.rpc.mockResolvedValueOnce(ok);
    expect(await decideApiLiveAccess(MERCHANT, 'refuse', '  Test calls failed. ')).toEqual({
      ok: true,
      message: 'Refused. The business sees your note.',
    });
    expect(db.rpc).toHaveBeenCalledWith('rpc_api_live_access_decide', {
      p_merchant_id: MERCHANT,
      p_confirm: false,
      p_note: 'Test calls failed.',
    });
  });

  it('withdraws as a refusal and says the change keys stopped', async () => {
    db.rpc.mockResolvedValueOnce(ok);
    const result = await decideApiLiveAccess(MERCHANT, 'withdraw', 'Orders declined in error');
    expect(db.rpc.mock.calls[0]![1]).toMatchObject({ p_confirm: false });
    expect(result.ok).toBe(true);
    expect(result.message).toContain('Withdrawn. Their live keys that make changes stopped');
  });

  it('needs a note to refuse or withdraw, and never asks the database without one', async () => {
    for (const decision of ['refuse', 'withdraw'] as const) {
      expect(await decideApiLiveAccess(MERCHANT, decision, '   ')).toEqual({
        ok: false,
        message: 'Say why, so the business knows what to fix.',
      });
    }
    expect(db.rpc).not.toHaveBeenCalled();
    expect(revalidated).toEqual([]);
  });

  it('cuts a note to the 500 characters the database keeps', async () => {
    db.rpc.mockResolvedValueOnce(ok);
    await decideApiLiveAccess(MERCHANT, 'refuse', 'x'.repeat(620));
    expect((db.rpc.mock.calls[0]![1] as { p_note: string }).p_note).toHaveLength(500);
  });

  it.each([
    [
      { code: '42501', message: 'Not allowed.' },
      'Only a super admin, or Merchant Ops for this business’s city, can decide this.',
    ],
    [
      { code: 'P0002', message: 'This business has not asked to go live.' },
      'This business has not asked to go live, so there is nothing to decide yet.',
    ],
    [
      {
        code: '22023',
        hint: 'note_needed',
        message: 'Say why, so the business knows what to fix.',
      },
      'Say why, so the business knows what to fix.',
    ],
    [
      { code: 'PGRST202', message: 'Could not find the function' },
      'Live API confirmation is not switched on in the database yet.',
    ],
    [{ code: 'XX000', message: 'Something odd.' }, 'Something odd.'],
  ])('turns %o into a plain message', async (error, message) => {
    db.rpc.mockResolvedValueOnce(failed(error));
    expect(await decideApiLiveAccess(MERCHANT, 'refuse', 'Because')).toEqual({
      ok: false,
      message,
    });
    expect(revalidated).toEqual([]);
  });
});
