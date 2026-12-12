'use client';

import type { ReactNode } from 'react';
import { CaptchaPreload } from '@nexg/ui';
import { ConnectedApplication } from '@/components/onboarding/connected-application';
import { FormUntilReady } from '@/components/onboarding/form-until-ready';
import { useRegistrationSession } from '@/components/onboarding/use-registration-session';

/**
 * The registration form for a visitor with no session, on /merchants/register.
 *
 * The form is in the page from the start. The anonymous session that will own
 * the draft starts in the background as the page opens, since someone on this
 * page came to register; the first save waits for it only if it is not there
 * yet. Only a browser that already holds a session, which may own a draft,
 * goes back to the server instead.
 */
export function ApplicationSessionBootstrap({
  emailOtpEnabled = false,
  prefill,
  children,
}: {
  emailOtpEnabled?: boolean;
  prefill?: Record<string, unknown>;
  /* Shown under the waiting message, e.g. the demo link. */
  children?: ReactNode;
} = {}) {
  const { actorId, ready, handover, whenSession } = useRegistrationSession({ eager: true });

  if (handover)
    return (
      <main className="mx-auto max-w-xl p-6">
        <h2 className="text-2xl font-extrabold">Merchant onboarding</h2>
        <section className="border-border bg-surface mt-5 rounded-xl border p-6" aria-live="polite">
          <p>Opening your saved registration…</p>
        </section>
        {children}
      </main>
    );

  return (
    <FormUntilReady ready={ready}>
      {/* The robot check's script downloads with the page, not after it. */}
      <CaptchaPreload />
      <ConnectedApplication
        actorId={actorId}
        whenSession={whenSession}
        anonymousSession
        emailOtpEnabled={emailOtpEnabled}
        {...(prefill ? { prefill } : {})}
      />
    </FormUntilReady>
  );
}
