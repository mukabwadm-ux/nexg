'use client';

import { getCaptchaToken } from '@nexg/ui';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';

import { createClient } from '@/lib/supabase/client';

export const SESSION_START_FAILED =
  'We could not start a secure registration session. Check your connection and try again.';

type AnonymousAuth = {
  signInAnonymously: (input: { options: { captchaToken?: string } }) => PromiseLike<{
    data: { user: { id: string } | null };
    error: unknown;
  }>;
};

/**
 * Starts the anonymous session that owns a visitor's draft application: the
 * robot check first, then the sign-in. Resolves to the new user's id.
 */
export async function startAnonymousSession(
  auth: AnonymousAuth,
  captcha: () => Promise<string | undefined> = getCaptchaToken,
): Promise<string> {
  const captchaToken = await captcha();
  const { data, error } = await auth.signInAnonymously({
    options: captchaToken ? { captchaToken } : {},
  });
  if (error || !data.user?.id) throw new Error(SESSION_START_FAILED);
  return data.user.id;
}

/**
 * One shared start: every caller that needs the session waits on the same
 * attempt, and a failed attempt is forgotten so the next call tries again.
 */
export function sessionStarter(start: () => Promise<string>): () => Promise<string> {
  let pending: Promise<string> | null = null;
  return () => {
    pending ??= start().catch((error: unknown) => {
      pending = null;
      throw error instanceof Error ? error : new Error(SESSION_START_FAILED);
    });
    return pending;
  };
}

/**
 * The registration form for a visitor with no session yet.
 *
 * The form used to wait for the page's scripts, then the robot check, then an
 * anonymous sign-in before it showed a single field: about half a minute on a
 * slow line (1 Dec 2026). Now the form is in the page from the start, and the
 * session is only what the first save, or the first email code, waits for.
 *
 * - `ready`: the page's scripts have arrived, so typing is safe to accept.
 * - `handover`: this browser already holds a session the server did not see
 *   (an expired token it can renew). The server is asked again, because that
 *   session may own a draft.
 * - `whenSession`: starts the session if nothing has yet, and resolves to its id.
 * - `prepare`: the same, ahead of need, so the first save does not wait for it.
 */
export function useRegistrationSession({ eager }: { eager: boolean }): {
  actorId: string | null;
  ready: boolean;
  handover: boolean;
  whenSession: () => Promise<string>;
  prepare: () => void;
} {
  const router = useRouter();
  const [actorId, setActorId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [handover, setHandover] = useState(false);
  const starter = useRef<(() => Promise<string>) | null>(null);

  const whenSession = useCallback(() => {
    starter.current ??= sessionStarter(async () => {
      const id = await startAnonymousSession(createClient().auth);
      setActorId(id);
      return id;
    });
    return starter.current();
  }, []);
  const prepare = useCallback(() => {
    void whenSession().catch(() => undefined);
  }, [whenSession]);

  useEffect(() => {
    let live = true;
    // A browser that cannot answer (no storage, a client that will not start)
    // is treated as having no session: the form opens, and the first save says so.
    const held = async () => {
      try {
        return Boolean((await createClient().auth.getSession()).data.session);
      } catch {
        return false;
      }
    };
    void held().then((signedIn) => {
      if (!live) return;
      if (signedIn) {
        setHandover(true);
        router.refresh();
        return;
      }
      setReady(true);
      if (eager) prepare();
    });
    return () => {
      live = false;
    };
  }, [router, eager, prepare]);

  return { actorId, ready, handover, whenSession, prepare };
}
