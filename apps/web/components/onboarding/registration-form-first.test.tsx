import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth: {} }) }));
vi.mock('@/lib/supabase/protected-actor', () => ({ subscribeProtectedActor: () => () => {} }));
vi.mock('@/app/(customer)/sign-in/actions', () => ({ sendMerchantPasswordSetupLink: vi.fn() }));
vi.mock('@/app/(customer)/merchants/register/business-email-actions', () => ({
  requestBusinessEmailCode: vi.fn(),
  confirmBusinessEmailCode: vi.fn(),
}));
vi.mock('@/components/onboarding/merchant-registration-page', () => ({
  MerchantRegistrationFormFrame: ({ children }: { children: React.ReactNode }) => (
    <div data-frame="">{children}</div>
  ),
}));

import { RegistrationSessionStart } from '@/components/merchants/registration-session-start';

import { ApplicationSessionBootstrap } from './application-session-bootstrap';
import { FormUntilReady } from './form-until-ready';

/*
 * What the server sends a visitor who has no session: the page as it is
 * before any script has run. It used to be a "Preparing your secure
 * registration…" card; the form followed only after the scripts, the robot
 * check and an anonymous sign-in.
 */
describe('the registration form for a visitor with no session', () => {
  it.each([
    ['/merchants/register', <ApplicationSessionBootstrap key="page" emailOtpEnabled />],
    ['/merchants', <RegistrationSessionStart key="card" emailOtpEnabled />],
  ])('%s sends the form itself, not a waiting card', (_page, element) => {
    const html = renderToStaticMarkup(element);
    expect(html).not.toContain('Preparing your secure registration');
    expect(html).toMatch(/<input[^>]*type="email"/);
    expect(html).toMatch(/<button[^>]*type="submit"/);
  });

  it('cannot be typed into until the page can keep what is typed', () => {
    const html = renderToStaticMarkup(<ApplicationSessionBootstrap emailOtpEnabled />);
    expect(html).toMatch(/^<div inert="" aria-busy="true"/);
  });

  it('opens up once the page is ready', () => {
    const html = renderToStaticMarkup(
      <FormUntilReady ready>
        <input />
      </FormUntilReady>,
    );
    expect(html).not.toContain('inert');
    expect(html).toContain('aria-busy="false"');
  });
});
