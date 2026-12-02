'use client';

import { ConnectedApplication } from '@/components/onboarding/connected-application';
import { FormUntilReady } from '@/components/onboarding/form-until-ready';
import { MerchantRegistrationFormFrame } from '@/components/onboarding/merchant-registration-page';
import { useRegistrationSession } from '@/components/onboarding/use-registration-session';

/**
 * The registration form on /merchants for a visitor with no session.
 *
 * The form is in the page from the start. Most people reading /merchants
 * never register, and each anonymous session is a user in the auth table, so
 * the session that will own the draft starts only when someone begins to use
 * the form: on their first click or keystroke in it, ready for the first save.
 */
export function RegistrationSessionStart({
  emailOtpEnabled = false,
}: {
  emailOtpEnabled?: boolean;
}) {
  const { actorId, ready, handover, whenSession, prepare } = useRegistrationSession({
    eager: false,
  });

  if (handover)
    return (
      <div
        aria-live="polite"
        className="border-border bg-surface text-ink rounded-2xl border p-6 shadow-[0_16px_42px_rgb(20_20_20/0.06)]"
      >
        <div className="space-y-4" aria-label="Opening your saved registration">
          <p className="text-muted text-sm font-semibold">Opening your saved registration…</p>
          {[0, 1, 2].map((row) => (
            <div key={row} className="bg-ink/[0.06] h-11 animate-pulse rounded-lg" />
          ))}
        </div>
      </div>
    );

  return (
    <FormUntilReady ready={ready}>
      <div onPointerDownCapture={prepare} onFocusCapture={prepare}>
        <MerchantRegistrationFormFrame>
          <ConnectedApplication
            actorId={actorId}
            whenSession={whenSession}
            anonymousSession
            emailOtpEnabled={emailOtpEnabled}
            rememberInUrl={false}
            showDemo={false}
          />
        </MerchantRegistrationFormFrame>
      </div>
    </FormUntilReady>
  );
}
