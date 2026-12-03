import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth: {} }) }));

import {
  SESSION_START_FAILED,
  sessionStarter,
  startAnonymousSession,
} from './use-registration-session';

describe('starting the anonymous registration session', () => {
  it('runs the robot check first and signs in with its token', async () => {
    const order: string[] = [];
    const signInAnonymously = vi.fn(async (input: { options: { captchaToken?: string } }) => {
      order.push(`sign-in:${input.options.captchaToken}`);
      return { data: { user: { id: 'user-1' } }, error: null };
    });
    const id = await startAnonymousSession({ signInAnonymously }, async () => {
      order.push('captcha');
      return 'token-1';
    });
    expect(id).toBe('user-1');
    expect(order).toEqual(['captcha', 'sign-in:token-1']);
  });

  it('sends no token where the robot check is not configured', async () => {
    const signInAnonymously = vi.fn(async () => ({
      data: { user: { id: 'user-1' } },
      error: null,
    }));
    await startAnonymousSession({ signInAnonymously }, async () => undefined);
    expect(signInAnonymously).toHaveBeenCalledWith({ options: {} });
  });

  it('fails with a message a visitor can act on, never with a half-made session', async () => {
    const refused = { signInAnonymously: async () => ({ data: { user: null }, error: 'no' }) };
    await expect(startAnonymousSession(refused, async () => 'token')).rejects.toThrow(
      SESSION_START_FAILED,
    );
    const empty = { signInAnonymously: async () => ({ data: { user: null }, error: null }) };
    await expect(startAnonymousSession(empty, async () => 'token')).rejects.toThrow(
      SESSION_START_FAILED,
    );
  });
});

describe('one session start shared by everything that needs it', () => {
  it('starts once however many saves and email codes are waiting', async () => {
    let release: (id: string) => void = () => undefined;
    const start = vi.fn(() => new Promise<string>((resolve) => (release = resolve)));
    const whenSession = sessionStarter(start);
    const waiting = [whenSession(), whenSession(), whenSession()];
    release('user-1');
    expect(await Promise.all(waiting)).toEqual(['user-1', 'user-1', 'user-1']);
    expect(await whenSession()).toBe('user-1');
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('forgets a failed start, so the next save tries again', async () => {
    const start = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error(SESSION_START_FAILED))
      .mockResolvedValueOnce('user-2');
    const whenSession = sessionStarter(start);
    await expect(whenSession()).rejects.toThrow(SESSION_START_FAILED);
    expect(await whenSession()).toBe('user-2');
    expect(start).toHaveBeenCalledTimes(2);
  });

  it('turns an unknown failure into the same message', async () => {
    const whenSession = sessionStarter(() => Promise.reject('offline'));
    await expect(whenSession()).rejects.toThrow(SESSION_START_FAILED);
  });
});
