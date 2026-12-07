import type { Metadata } from 'next';

import {
  approveChangeSet,
  discardDraft,
  rejectChangeSet,
  activateDue,
  submitChangeSet,
} from '@/app/settings/actions';
import { ConsoleHeader } from '@/components/console-header';
import { ConsoleShell } from '@/components/console-shell';
import {
  type ApiConnectionRow,
  type ApiOverview,
  ApiTab,
  type ApiTestRow,
} from '@/components/settings/api';
import type { AdminApiKey } from '@/components/settings/api-keys';
import { type LiveAccessRow, parseLiveAccessRows } from '@/lib/api-live-access';
import { SaveBar, ScheduledBanner } from '@/components/settings/controls';
import {
  EmailDesignsTab,
  type EmailDesignRow,
  type EmailOverview,
} from '@/components/settings/email-designs';
import { EmailRoutingTab, type EmailRouteRow } from '@/components/settings/email-routing';
import type { HolidayAdminRow } from '@/components/settings/holidays';
import {
  type ChangeSetRow,
  type CityRow,
  type DefinitionRow,
  type DispatchRow,
  type IntegrationRow,
  type LegalRow,
  type PaymentRow,
  type PricingRow,
  type RailRow,
  type RetentionRow,
  SettingsTabs,
  type SettlementRow,
  TAB_COPY,
  TAB_GROUP,
  TABS,
  type ZoneRow,
} from '@/components/settings/shared';
import {
  BrandingTab,
  CitiesTab,
  FeesTab,
  PaymentsTab,
  RetentionTab,
  type TabProps,
} from '@/components/settings/tabs';
import {
  WaitlistTab,
  type WaitlistCityRow,
  type WaitlistSignupRow,
} from '@/components/settings/waitlist';
import { SigningTab, type SignerRecord } from '@/components/settings/signing';
import { AGREEMENTS_BUCKET } from '@/lib/merchant-agreement-signing';
import { requireModule, requireStaff } from '@/lib/staff';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Settings' };
export const dynamic = 'force-dynamic';

/**
 * Control → Settings.
 *
 * The module every other module reads from. Three things hold it
 * together, and all three live in the database rather than here:
 *
 *   · Nothing changes silently. A change is a version with an
 *     effective time, an author and a reason, and the old value
 *     stays readable forever.
 *   · Nothing money-shaped changes without a second person, checked
 *     by id rather than by role — somebody holding both Finance and
 *     Ops is still one person.
 *   · Nothing takes effect mid-day unless somebody says why, and
 *     prices cannot take effect mid-day at all.
 *
 * This page renders that and nothing more. Where a control is
 * disabled, the RPC would refuse anyway.
 */
export default async function SettingsPage({
  searchParams,
}: {
  searchParams?: { tab?: string; city?: string };
}) {
  const staff = await requireStaff();
  requireModule(staff, 'settings');

  const supabase = createClient();
  /* Public wrappers — see the note in actions.ts. */
  const s = supabase;

  const tab = TABS.some((t) => t.key === searchParams?.tab) ? searchParams!.tab! : 'cities';

  /* Read only on the tab that shows it. Every other tab pays
     nothing for a list it does not render. */
  let waitlistCities: WaitlistCityRow[] = [];
  let waitlistSignups: WaitlistSignupRow[] = [];
  if (tab === 'waitlist') {
    const [cityRes, signupRes] = await Promise.all([
      s.from('waitlist_city_v').select('*'),
      s.from('waitlist_signup_v').select('*').limit(500),
    ]);
    waitlistCities = (cityRes.data as WaitlistCityRow[] | null) ?? [];
    waitlistSignups = (signupRes.data as WaitlistSignupRow[] | null) ?? [];
  }

  let apiConnections: ApiConnectionRow[] = [];
  let apiTests: ApiTestRow[] = [];
  let apiCanEdit = false;
  let apiOverview: ApiOverview | null = null;
  let apiKeys: AdminApiKey[] | null = null;
  /* Left out for staff who cannot decide them (not super_admin or merchant_ops). */
  let apiLiveAccess: LiveAccessRow[] | null | undefined = undefined;
  const mayDecideLiveAccess = staff.isSuperAdmin || staff.roles.includes('merchant_ops');
  if (tab === 'api') {
    const [conn, runs, may, overview, keys, liveAccess] = await Promise.all([
      s
        .from('api_connection_v' as never)
        .select('*')
        .order('sort')
        .order('name'),
      s
        .from('api_connection_test_v' as never)
        .select('*')
        .order('started_at', { ascending: false })
        .limit(25),
      s.rpc('rpc_settings_may_edit', { p_group: 'payments' }),
      /* Webhook and API-key status. Missing until its migration has run; the
         tab then shows the webhooks without live status. */
      s.rpc('rpc_api_overview' as never),
      /* Staff read every key (api_key_read); never the hash. */
      s
        .from('api_key' as never)
        .select(
          'id, merchant_id, key_prefix, environment, scopes, state, created_at, last_used_at, expires_at, revoked_at, revoke_reason, merchant:merchant_id(trading_name)',
        )
        .order('created_at', { ascending: false })
        .limit(200),
      /* Requests to go live with the API (20270391000100), for those who decide them. */
      mayDecideLiveAccess ? s.rpc('rpc_api_live_access_staff') : null,
    ]);
    apiKeys = keys.error ? null : adminKeys(keys.data);
    if (liveAccess) apiLiveAccess = liveAccess.error ? null : parseLiveAccessRows(liveAccess.data);
    apiConnections = (conn.data as ApiConnectionRow[] | null) ?? [];
    apiTests = (runs.data as ApiTestRow[] | null) ?? [];
    apiCanEdit = may.data === true;
    apiOverview = overview.error
      ? null
      : ((overview.data as unknown as ApiOverview | null) ?? null);
  }

  /* NexG's signatory, signature and letterhead for merchant agreements:
     super admins and legal only; the signature through a short-lived link. */
  let signer: SignerRecord | null = null;
  let signerError: string | null = null;
  let signatureUrl: string | null = null;
  if (tab === 'signing') {
    const { data, error } = await s.rpc('rpc_merchant_agreement_signer_read');
    signer = error ? null : (data as unknown as SignerRecord);
    signerError = error?.message ?? null;
    const path = (data as unknown as { current?: { signature_path?: string } } | null)?.current
      ?.signature_path;
    if (path) {
      const link = await s.storage.from(AGREEMENTS_BUCKET).createSignedUrl(path, 300);
      signatureUrl = link.data?.signedUrl ?? null;
    }
  }

  let emailRoutes: EmailRouteRow[] = [];
  if (tab === 'emails') {
    const { data } = await s.rpc('rpc_email_routes' as never);
    emailRoutes = (data as unknown as EmailRouteRow[] | null) ?? [];
  }

  /* Notifications & templates. The house designs need nothing from the
     database; uploaded ones need 20270127000100_email_designs.sql. */
  let emailDesigns: EmailDesignRow[] = [];
  let emailOverview: EmailOverview | null = null;
  let emailDesignsUnavailable: string | null = null;
  if (tab === 'notifications') {
    const [designsRes, overviewRes] = await Promise.all([
      s.rpc('rpc_email_designs' as never),
      s.rpc('rpc_email_overview' as never),
    ]);
    const error = designsRes.error ?? overviewRes.error;
    if (error) {
      emailDesignsUnavailable =
        error.code === 'PGRST202' || error.code === '42883'
          ? 'Uploading designs is not switched on yet: this database does not have the email designs update. Every email goes out in the house design, shown below.'
          : `Uploaded designs could not be read: ${error.message}`;
    }
    emailDesigns = (designsRes.data as unknown as EmailDesignRow[] | null) ?? [];
    emailOverview = (overviewRes.data as unknown as EmailOverview | null) ?? null;
  }

  const [{ data: cities }, { data: definitions }, { data: changeSets }] = await Promise.all([
    s.from('settings_city_v').select('*').order('sort').order('name'),
    s.from('settings_definition_v').select('*').order('sort'),
    s.from('settings_scheduled_v').select('*').order('requested_at', { ascending: false }),
  ]);

  const cityRows = (cities as CityRow[] | null) ?? [];
  const defs = (definitions as DefinitionRow[] | null) ?? [];
  const sets = (changeSets as ChangeSetRow[] | null) ?? [];

  /* Ordered by the city table's own `sort`, so the default is the
     city the business thinks of first rather than whichever name
     happens to sort earliest. */
  const cityId =
    searchParams?.city ??
    cityRows.find((c) => c.status === 'live')?.city_id ??
    cityRows[0]?.city_id ??
    null;
  const city = cityRows.find((c) => c.city_id === cityId) ?? null;

  /* The selected city's public holidays. Null when the database has no
     holiday calendar yet — the code goes live before its migration is
     applied by hand — and the Cities tab then leaves the section out. */
  let holidays: TabProps['holidays'] = null;
  if (tab === 'cities' && cityId) {
    const [list, place] = await Promise.all([
      s.rpc('rpc_holiday_calendar', { p_city_id: cityId }),
      s.from('city').select('country').eq('id', cityId).maybeSingle(),
    ]);
    if (!list.error && place.data) {
      holidays = {
        country: place.data.country,
        rows: (list.data as HolidayAdminRow[] | null) ?? [],
      };
    }
  }

  /*
   * Which groups this person may edit. Asked of the database rather
   * than inferred from the role list here, so the lock icons and the
   * refusals cannot disagree.
   */
  const groups = [
    'cities',
    'fees',
    'dispatch',
    'settlement',
    'payments',
    'payouts',
    'integrations',
    'notifications',
    'branding',
    'legal',
    'retention',
  ];
  const editable = new Set<string>();
  let permissionError: string | null = null;

  await Promise.all(
    groups.map(async (g) => {
      const { data, error } = await s.rpc('rpc_settings_may_edit', { p_group: g });
      /*
       * An error here is not "you may not edit this". Discarding it
       * rendered the whole module locked with nothing saying why —
       * which is what you see when the settings surface cannot be
       * reached at all, and it reads as a permissions decision
       * somebody made rather than a thing that is broken.
       */
      if (error) permissionError = error.message;
      if (data === true) editable.add(g);
    }),
  );
  const canEdit = (g: string) => editable.has(g);

  if (permissionError) {
    return (
      <ConsoleShell staff={staff} current="/settings">
        <ConsoleHeader title="Settings" breadcrumb="The settings surface could not be reached" />
        <main className="px-4 py-6 sm:px-8">
          <div className="bg-danger-bg border-danger mt-2 rounded-xl border-2 p-5">
            <p className="text-danger text-[0.9375rem] font-extrabold">
              Settings could not be read.
            </p>
            <p className="text-danger mt-2 max-w-[44rem] text-[0.8125rem] font-semibold leading-[1.7]">
              This page is showing nothing rather than a screen of locked controls, because a locked
              control reads as a decision somebody made about your permissions when it actually
              means the page could not look.
            </p>
            <p className="text-muted mt-3 font-mono text-[0.75rem] font-semibold">
              {permissionError}
            </p>
          </div>
        </main>
      </ConsoleShell>
    );
  }

  const [
    { data: zones },
    { data: pricing },
    { data: dispatch },
    { data: settlement },
    { data: payments },
    { data: integrations },
    { data: rails },
    { data: legal },
    { data: retention },
  ] = await Promise.all([
    cityId
      ? s.from('settings_zone_v').select('*').eq('city_id', cityId).order('name')
      : Promise.resolve({ data: [] }),
    cityId
      ? s.from('settings_pricing_v').select('*').eq('city_id', cityId)
      : Promise.resolve({ data: [] }),
    cityId
      ? s.from('settings_dispatch_v').select('*').eq('city_id', cityId).maybeSingle()
      : Promise.resolve({ data: null }),
    cityId
      ? s.from('settings_settlement_v').select('*').eq('city_id', cityId).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.from('payment_method').select('*').order('checkout_order'),
    supabase.from('integration_v').select('*').order('sort'),
    supabase.from('payout_rail').select('*'),
    s.from('settings_legal_v').select('*').order('key'),
    supabase.from('audit_retention_v').select('*').order('subject'),
  ]);

  const props: TabProps = {
    cities: cityRows,
    city,
    zones: (zones as ZoneRow[] | null) ?? [],
    pricing: (pricing as PricingRow[] | null) ?? [],
    dispatch: (dispatch as DispatchRow | null) ?? null,
    settlement: (settlement as SettlementRow | null) ?? null,
    payments: (payments as PaymentRow[] | null) ?? [],
    integrations: (integrations as IntegrationRow[] | null) ?? [],
    rails: (rails as RailRow[] | null) ?? [],
    legal: (legal as LegalRow[] | null) ?? [],
    retention: (retention as RetentionRow[] | null) ?? [],
    definitions: defs,
    changeSets: sets,
    canEdit,
    holidays,
  };

  /* The open draft for this tab and city, which the save bar reads. */
  const group = TAB_GROUP[tab] ?? 'cities';
  const draftSet = sets.find(
    (c) => c.status === 'draft' && c.group === group && (c.city_id ?? null) === (cityId ?? null),
  );

  const anyImmediateBlocked = draftSet
    ? Object.keys(draftSet.diff).some((k) => {
        const key = k.split(':')[0];
        return defs.find((d) => d.key === key)?.can_be_immediate === false;
      })
    : false;

  /* The strictest pair in the draft, computed the same way the
     database computes it, so the dialog does not promise a lighter
     approval than the RPC will demand. */
  const pair = draftSet
    ? (Object.keys(draftSet.diff)
        .map(
          (k) =>
            defs.find((d) => d.key === k.split(':')[0])?.effective_pair ?? 'single:ops_manager',
        )
        .sort((a, b) => rank(b) - rank(a))[0] ?? 'single:ops_manager')
    : 'single:ops_manager';

  return (
    <ConsoleShell staff={staff} current="/settings">
      <ConsoleHeader
        title={TAB_COPY[tab]!.title}
        breadcrumb={TAB_COPY[tab]!.subtitle}
        action={
          <SaveBar
            draft={
              draftSet
                ? {
                    change_set_id: draftSet.change_set_id,
                    title: draftSet.title,
                    changes: Number(draftSet.changes),
                    diff: draftSet.diff,
                    impact: draftSet.impact,
                    anyImmediateBlocked,
                    pair,
                  }
                : null
            }
            onSubmit={submitChangeSet}
            onDiscard={discardDraft}
          />
        }
      />

      <main className="px-4 py-6 sm:px-8">
        <SettingsTabs current={tab} />

        <ScheduledBanner
          sets={sets
            .filter((c) => c.status !== 'draft')
            .map((c) => ({
              change_set_id: c.change_set_id,
              title: c.title,
              status: c.status,
              effective_from: c.effective_from,
              immediate: c.immediate,
              changes: Number(c.changes),
              requested_by_name: c.requested_by_name,
              approved_by_name: c.approved_by_name,
              reason: c.reason,
            }))}
          onApprove={approveChangeSet}
          onReject={rejectChangeSet}
          onActivate={activateDue}
        />

        {tab === 'cities' && <CitiesTab {...props} />}
        {tab === 'fees' && <FeesTab {...props} />}
        {tab === 'payments' && <PaymentsTab {...props} />}
        {tab === 'notifications' && (
          <EmailDesignsTab
            designs={emailDesigns}
            overview={emailOverview}
            unavailable={emailDesignsUnavailable}
          />
        )}
        {tab === 'emails' && <EmailRoutingTab routes={emailRoutes} />}
        {tab === 'signing' && (
          <SigningTab record={signer} signatureUrl={signatureUrl} error={signerError} />
        )}
        {tab === 'api' && (
          <ApiTab
            connections={apiConnections}
            tests={apiTests}
            canEdit={apiCanEdit}
            integrations={props.integrations}
            overview={apiOverview}
            keys={apiKeys}
            liveAccess={apiLiveAccess}
            origins={{
              web: (process.env.NEXT_PUBLIC_WEB_ORIGIN ?? 'https://nexgapp.com').replace(
                /\/+$/,
                '',
              ),
              api: (process.env.NEXT_PUBLIC_API_ORIGIN ?? 'https://api.nexgapp.com').replace(
                /\/+$/,
                '',
              ),
            }}
          />
        )}
        {tab === 'branding' && <BrandingTab {...props} />}
        {tab === 'retention' && <RetentionTab {...props} />}
        {tab === 'waitlist' && <WaitlistTab cities={waitlistCities} signups={waitlistSignups} />}
      </main>
    </ConsoleShell>
  );
}

/* The same ordering the database uses in fn_required_pair. */
function rank(pair: string): number {
  if (pair.includes('super_admin')) return 4;
  if (!pair.startsWith('single:')) return 3;
  return 1;
}

interface ApiKeyRow {
  id: string;
  merchant_id: string | null;
  key_prefix: string;
  environment: string | null;
  scopes: string[] | null;
  state: string;
  created_at: string;
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  revoke_reason: string | null;
  merchant: { trading_name: string } | { trading_name: string }[] | null;
}

/** API keys as the API tab lists them, newest first. */
function adminKeys(data: unknown): AdminApiKey[] {
  const now = Date.now();
  return ((data as ApiKeyRow[] | null) ?? []).map((k) => {
    const merchant = Array.isArray(k.merchant) ? k.merchant[0] : k.merchant;
    return {
      id: k.id,
      merchantId: k.merchant_id,
      merchantName: merchant?.trading_name ?? null,
      prefix: k.key_prefix,
      environment: k.environment === 'test' ? 'test' : 'live',
      scopes: k.scopes ?? [],
      state:
        k.state !== 'active'
          ? 'revoked'
          : k.expires_at && Date.parse(k.expires_at) <= now
            ? 'expired'
            : 'active',
      createdAt: k.created_at,
      lastUsedAt: k.last_used_at,
      revokedAt: k.revoked_at,
      revokeReason: k.revoke_reason,
    };
  });
}
