import { beforeEach, describe, expect, it, vi } from 'vitest';

import { finishMerchantEmailSignIn, signIn } from './actions';

const mock = vi.hoisted(() => ({
  rpc: vi.fn(),
  getUser: vi.fn(),
  signInWithPassword: vi.fn(),
  redirect: vi.fn(),
  staffMerchant: vi.fn(),
}));

vi.mock('@/lib/current-business', () => ({ readStaffMerchantHome: mock.staffMerchant }));
vi.mock('next/navigation', () => ({ redirect: mock.redirect }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: () => ({ auth: mock, rpc: mock.rpc }),
}));

function form() {
  const data = new FormData();
  data.set('portal', 'merchant');
  data.set('email', 'owner@example.test');
  data.set('password', 'fixture password');
  data.set('next', '/merchant/menu');
  return data;
}

describe('returning merchant sign-in', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mock.getUser.mockResolvedValue({
      data: { user: { id: 'owner', is_anonymous: false, email_confirmed_at: 'verified' } },
      error: null,
    });
    mock.staffMerchant.mockResolvedValue({ home: null, failed: false });
    mock.signInWithPassword.mockResolvedValue({ error: null });
    mock.rpc.mockImplementation(async (fn: string) =>
      fn === 'fn_partner_home'
        ? { data: { kind: 'merchant', home: '/merchant' }, error: null }
        : { data: { ok: true, joined: [] }, error: null },
    );
  });

  it('opens the saved workspace for password sign-in and preserves a workspace bookmark', async () => {
    expect(await signIn(form())).toMatchObject({ ok: true, redirectTo: '/merchant/menu' });
    expect(mock.rpc.mock.calls).toEqual([['rpc_merchant_invites_accept'], ['fn_partner_home']]);
  });

  it('accepts existing invites before routing a verified email-code account', async () => {
    expect(await finishMerchantEmailSignIn()).toMatchObject({ ok: true, redirectTo: '/merchant' });
    expect(mock.rpc.mock.calls).toEqual([['rpc_merchant_invites_accept'], ['fn_partner_home']]);
  });

  it('keeps a failed workspace read out of registration for either method', async () => {
    mock.rpc.mockResolvedValue({ data: null, error: { message: 'temporary error' } });
    for (const result of [await signIn(form()), await finishMerchantEmailSignIn()]) {
      expect(result).toMatchObject({
        ok: false,
        message: expect.stringContaining('saved workspace'),
      });
      expect(result).not.toHaveProperty('redirectTo');
    }
    expect(mock.redirect).not.toHaveBeenCalled();
  });

  it('does not attach a workspace to a different account', async () => {
    mock.rpc.mockResolvedValueOnce({ data: { ok: true, joined: [] }, error: null });
    mock.rpc.mockResolvedValueOnce({ data: { kind: 'guest', home: '/' }, error: null });
    expect(await signIn(form())).toMatchObject({
      ok: false,
      message: expect.stringContaining('no merchant workspace'),
    });
  });

  it('does not confuse a failed invite check with a missing workspace', async () => {
    mock.rpc.mockImplementation(async (fn: string) =>
      fn === 'fn_partner_home'
        ? { data: { kind: 'guest', home: '/' }, error: null }
        : { data: null, error: { code: '57014' } },
    );
    for (const result of [await signIn(form()), await finishMerchantEmailSignIn()]) {
      expect(result).toMatchObject({
        ok: false,
        message: expect.stringContaining('could not check your merchant invitations'),
      });
      expect(result).not.toHaveProperty('redirectTo');
    }
  });

  it('opens an existing workspace even if the invitation check fails', async () => {
    mock.rpc.mockResolvedValueOnce({ data: null, error: { code: '57014' } });
    expect(await finishMerchantEmailSignIn()).toMatchObject({ ok: true, redirectTo: '/merchant' });
  });

  it('opens merchant access for a staff account only when it has merchant membership', async () => {
    mock.rpc.mockImplementation(async (fn: string) =>
      fn === 'fn_partner_home'
        ? { data: { kind: 'staff', home: '/' }, error: null }
        : { data: { ok: true, joined: [] }, error: null },
    );
    expect(await finishMerchantEmailSignIn()).toMatchObject({
      ok: false,
      message: expect.stringContaining('no merchant workspace'),
    });
    mock.staffMerchant.mockResolvedValue({
      home: { kind: 'merchant', id: 'fixture', home: '/merchant' },
      failed: false,
    });
    expect(await signIn(form())).toMatchObject({ ok: true, redirectTo: '/merchant/menu' });
    expect(await finishMerchantEmailSignIn()).toMatchObject({ ok: true, redirectTo: '/merchant' });
  });

  it('does not accept invitations for an anonymous or unconfirmed code session', async () => {
    mock.getUser.mockResolvedValue({ data: { user: { id: 'anonymous', is_anonymous: true } } });
    expect(await finishMerchantEmailSignIn()).toMatchObject({ ok: false });
    expect(mock.rpc).not.toHaveBeenCalled();
  });
});
