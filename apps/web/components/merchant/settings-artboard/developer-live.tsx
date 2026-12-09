'use client';

import { buttonVariants, cn } from '@nexg/ui';
import { CircleAlert, CircleCheck, Clock, ExternalLink, FlaskConical, Rocket } from 'lucide-react';
import * as React from 'react';

import {
  loadDeveloperAccess,
  requestGoLive,
  revokeDeveloperKey,
  type DeveloperAccess,
  type DeveloperEndpoint,
  type DeveloperKey,
  type GoLiveAccess,
} from '@/app/merchant/settings/developer-actions';

import type { Tone } from './model';
import { Action, Badge, Card, Empty, Note } from './ui';
import s from './settings.module.css';

export const DEVELOPER_CONSOLE_URL = 'https://api.nexgapp.com/developers';
export const API_DOCS_URL = 'https://api.nexgapp.com/docs';
const EVENTS_DOCS_URL = 'https://api.nexgapp.com/docs/events';
export const GOING_LIVE_DOCS_URL = 'https://api.nexgapp.com/docs/going-live';
const GO_LIVE_NOTE_LIMIT = 500;

const SCOPE_WORDS: Record<string, string> = {
  public_read: 'Public catalogue',
  merchant_read: 'Your orders',
  merchant_write: 'Make changes',
  catalogue_write: 'Update catalogue',
  internal_read: 'NexG internal',
  internal_write: 'NexG internal',
};

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-KE', {
        timeZone: 'Africa/Nairobi',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : null;

function TestBadge() {
  return (
    <Badge tone="info">
      <FlaskConical size={12} aria-hidden="true" /> Test
    </Badge>
  );
}

function KeysTable({
  keys,
  onRevoke,
  pending = false,
}: {
  keys: DeveloperKey[];
  /** Given to the owner only: the database lets no one else revoke a key. */
  onRevoke?: (key: DeveloperKey) => void;
  pending?: boolean;
}) {
  if (!keys.length) {
    return (
      <Empty title="No API keys yet">
        Create one in the developer console. The key is shown once there, so copy it to your system
        straight away.
      </Empty>
    );
  }
  return (
    <div className={s.tableWrap}>
      <table className={s.table}>
        <thead>
          <tr>
            <th>Key</th>
            <th>Can</th>
            <th>Status</th>
            <th>Last used</th>
            {onRevoke && (
              <th>
                <span className="sr-only">Actions</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {keys.map((k) => (
            <tr key={k.id}>
              <td>
                <strong className="font-mono">{k.prefix}…</strong>{' '}
                {k.environment === 'test' && <TestBadge />}
                <span className={cn(s.small, s.muted)} style={{ display: 'block' }}>
                  {k.branchName ? `${k.branchName} only · ` : ''}Created {when(k.createdAt)}
                </span>
              </td>
              <td className={s.muted}>
                {[...new Set(k.scopes.map((x) => SCOPE_WORDS[x] ?? x))].join(', ')}
              </td>
              <td>
                <Badge
                  tone={
                    k.state === 'active' ? 'success' : k.state === 'expired' ? 'warning' : 'neutral'
                  }
                >
                  {k.state === 'active' ? 'Active' : k.state === 'expired' ? 'Expired' : 'Revoked'}
                </Badge>
              </td>
              <td className={s.muted}>{when(k.lastUsedAt) ?? 'Not used yet'}</td>
              {onRevoke && (
                <td>
                  {k.state === 'active' && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => onRevoke(k)}
                      className={buttonVariants({ variant: 'outline', size: 'sm' })}
                    >
                      Revoke
                    </button>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function EndpointsList({
  endpoints,
  isOwner,
}: {
  endpoints: DeveloperEndpoint[] | null;
  isOwner: boolean;
}) {
  if (endpoints === null) {
    return <Note>Your webhook endpoints could not be read right now. They are not affected.</Note>;
  }
  if (!endpoints.length) {
    return (
      <Empty title="No webhook endpoints yet">
        {isOwner
          ? 'Add one in the developer console, and NexG will post each new booking and status change to your system.'
          : 'The business owner can add one in the developer console.'}
      </Empty>
    );
  }
  return (
    <div className={s.tableWrap}>
      <table className={s.table}>
        <thead>
          <tr>
            <th>Address</th>
            <th>Status</th>
            <th>Last delivery</th>
          </tr>
        </thead>
        <tbody>
          {endpoints.map((e) => (
            <tr key={e.id}>
              <td>
                <span className={s.url}>{e.url}</span> {e.environment === 'test' && <TestBadge />}
              </td>
              <td>
                <Badge tone={e.enabled ? 'success' : 'neutral'}>{e.enabled ? 'On' : 'Off'}</Badge>
              </td>
              <td className={s.muted}>
                {e.lastDeliveryAt
                  ? `${e.lastDeliveryOk ? 'Worked' : 'Failed'}${e.lastStatusCode ? ` (${e.lastStatusCode})` : ''}, ${when(e.lastDeliveryAt)}`
                  : 'Nothing sent yet'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const GO_LIVE_BADGE: Record<GoLiveAccess['state'], { tone: Tone; label: string }> = {
  none: { tone: 'neutral', label: 'Off' },
  requested: { tone: 'warning', label: 'Waiting for NexG' },
  confirmed: { tone: 'success', label: 'On' },
  refused: { tone: 'danger', label: 'Needs fixes' },
};

const GO_LIVE_ICON: Record<GoLiveAccess['state'], { tone: Tone; icon: React.ReactNode }> = {
  none: { tone: 'neutral', icon: <Rocket size={20} aria-hidden="true" /> },
  requested: { tone: 'warning', icon: <Clock size={20} aria-hidden="true" /> },
  confirmed: { tone: 'success', icon: <CircleCheck size={20} aria-hidden="true" /> },
  refused: { tone: 'danger', icon: <CircleAlert size={20} aria-hidden="true" /> },
};

function GoLiveQuote({
  label,
  children,
  fix = false,
}: {
  label: string;
  children: React.ReactNode;
  fix?: boolean;
}) {
  return (
    <div className={cn(s.goLiveQuote, fix && s.goLiveFix)}>
      <span>{label}</span>
      <p>{children}</p>
    </div>
  );
}

/** The owner's request: an optional note, then one button. */
function GoLiveForm({
  again,
  pending,
  onAsk,
}: {
  again: boolean;
  pending: boolean;
  onAsk: (note: string) => void;
}) {
  const [note, setNote] = React.useState('');
  const id = React.useId();
  return (
    <form
      className={s.goLiveForm}
      aria-label={again ? 'Ask NexG again' : 'Ask NexG to go live'}
      onSubmit={(event) => {
        event.preventDefault();
        onAsk(note);
      }}
    >
      <div className={s.field}>
        <label htmlFor={`${id}-note`}>
          <span>What did your developer test?</span>{' '}
          <span className={s.muted} style={{ fontWeight: 400 }}>
            (optional)
          </span>
        </label>
        <textarea
          id={`${id}-note`}
          aria-describedby={`${id}-hint`}
          value={note}
          maxLength={GO_LIVE_NOTE_LIMIT}
          disabled={pending}
          placeholder="For example: we took a test order, marked it ready, and got each event."
          onChange={(event) => setNote(event.target.value)}
        />
        <small id={`${id}-hint`}>
          {again ? 'Tell NexG what you fixed. ' : 'This helps NexG check your connection quickly. '}
          {note.length}/{GO_LIVE_NOTE_LIMIT} characters.
        </small>
      </div>
      <div className={s.actions}>
        <Action type="submit" variant="gold" loading={pending} disabled={pending}>
          {again ? 'Ask NexG again' : 'Ask NexG to go live'}
        </Action>
      </div>
    </form>
  );
}

/**
 * Going live with the API. A developer builds with test keys; the owner then
 * asks NexG to go live, and once NexG confirms, the business's live keys may
 * make changes. Reading orders and updating the catalogue never wait on this.
 */
function GoLiveCard({
  goLive,
  isOwner,
  pending,
  notice,
  onAsk,
  headingRef,
}: {
  goLive: GoLiveAccess | null;
  isOwner: boolean;
  pending: boolean;
  notice: { ok: boolean; text: string } | null;
  onAsk: (note: string) => void;
  headingRef: React.Ref<HTMLHeadingElement>;
}) {
  const badge = goLive ? GO_LIVE_BADGE[goLive.state] : null;
  const look = goLive ? GO_LIVE_ICON[goLive.state] : null;
  // The database refuses a request until the business itself is live.
  const canAsk = goLive?.state === 'none' || goLive?.state === 'refused';
  const blocked = canAsk && goLive?.businessLive === false;

  let body: React.ReactNode = null;
  if (goLive?.state === 'none') {
    body = (
      <>
        <h3 ref={headingRef} tabIndex={-1}>
          Let your system make changes
        </h3>
        <p>
          Going live lets your live keys accept or decline customer orders, mark them ready, accept
          and price bookings, and book NexG services. NexG checks your connection and confirms it
          first. Reading orders and updating your catalogue work without it.
        </p>
      </>
    );
  } else if (goLive?.state === 'requested') {
    body = (
      <>
        <h3 ref={headingRef} tabIndex={-1}>
          Waiting for NexG to confirm
        </h3>
        <p>
          {goLive.requestedAt ? `Asked on ${when(goLive.requestedAt)}. ` : null}
          NexG is checking your connection and will confirm it here. Your test keys keep working in
          the meantime.
        </p>
        {goLive.requestNote && <GoLiveQuote label="Note to NexG">{goLive.requestNote}</GoLiveQuote>}
      </>
    );
  } else if (goLive?.state === 'confirmed') {
    body = (
      <>
        <h3 ref={headingRef} tabIndex={-1}>
          Live changes are on
        </h3>
        <p>
          {goLive.decidedAt
            ? `NexG confirmed your connection on ${when(goLive.decidedAt)}. `
            : 'NexG confirmed your connection. '}
          {isOwner
            ? 'Create a live key that can “Make changes” in the developer console, then add it to your system.'
            : 'Your business owner creates a live key that can “Make changes” in the developer console.'}
        </p>
        {goLive.decisionNote && (
          <GoLiveQuote label="Note from NexG">{goLive.decisionNote}</GoLiveQuote>
        )}
        {isOwner && (
          <p style={{ marginTop: 16 }}>
            <a
              href={DEVELOPER_CONSOLE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(buttonVariants({ variant: 'outline' }), s.button)}
            >
              Create a live key
              <ExternalLink size={16} aria-hidden="true" />
              <span className="sr-only">(opens the developer console in a new tab)</span>
            </a>
          </p>
        )}
      </>
    );
  } else if (goLive?.state === 'refused') {
    body = (
      <>
        <h3 ref={headingRef} tabIndex={-1}>
          NexG asked for a few fixes
        </h3>
        <p>
          {goLive.decidedAt
            ? `NexG checked your connection on ${when(goLive.decidedAt)}. `
            : 'NexG checked your connection. '}
          {isOwner
            ? 'Fix what NexG asked for below, then ask again.'
            : 'Once it is fixed, your business owner asks NexG again.'}
        </p>
        {goLive.decisionNote && (
          <GoLiveQuote label="What NexG asked you to fix" fix>
            {goLive.decisionNote}
          </GoLiveQuote>
        )}
      </>
    );
  }

  return (
    <Card
      title="Going live"
      description="NexG confirms your connection before your live keys can make changes."
      action={badge && <Badge tone={badge.tone}>{badge.label}</Badge>}
    >
      <div aria-live="polite" style={notice ? { marginBottom: 16 } : undefined}>
        {notice?.ok && <Note tone="success">{notice.text}</Note>}
      </div>
      {notice && !notice.ok && (
        <div role="alert" style={{ marginBottom: 16 }}>
          <Note tone="warning">{notice.text}</Note>
        </div>
      )}
      {goLive === null ? (
        <Note>
          Whether this business can go live could not be read right now. Your keys are not affected.
        </Note>
      ) : (
        <>
          <div className={s.goLiveState}>
            <span className={cn(s.roundIcon, s.smallRound, look && s[look.tone])}>
              {look?.icon}
            </span>
            <div>{body}</div>
          </div>
          {blocked ? (
            <div style={{ marginTop: 20 }}>
              <Note tone="warning">
                {isOwner
                  ? 'Your business goes live on NexG first. Then ask NexG to go live with the API.'
                  : 'Your business goes live on NexG first. Then your business owner can ask NexG to go live with the API.'}
              </Note>
            </div>
          ) : canAsk && isOwner ? (
            <GoLiveForm again={goLive.state === 'refused'} pending={pending} onAsk={onAsk} />
          ) : goLive.state === 'none' ? (
            <div style={{ marginTop: 20 }}>
              <Note>Your business owner asks NexG to go live.</Note>
            </div>
          ) : null}
        </>
      )}
      <p className={s.small} style={{ marginTop: 12 }}>
        <a
          className={s.textLink}
          href={GOING_LIVE_DOCS_URL}
          target="_blank"
          rel="noopener noreferrer"
        >
          How going live works
          <ExternalLink size={14} aria-hidden="true" />
        </a>
      </p>
    </Card>
  );
}

/**
 * Settings › API & webhooks for a real workspace.
 *
 * Keys and webhook endpoints are created in the developer console on
 * api.nexgapp.com, signed in with the same NexG account; this screen sends
 * people there and shows, read-only, what this business already has.
 */
export function LiveDeveloperAccess({
  merchantId,
  initial,
}: {
  merchantId: string;
  /** Rendered as given; when absent, the screen loads it. */
  initial?: DeveloperAccess;
}) {
  const [access, setAccess] = React.useState<DeveloperAccess | null>(initial ?? null);
  const [pending, startTransition] = React.useTransition();
  const [notice, setNotice] = React.useState<{ ok: boolean; text: string } | null>(null);
  const [goLiveNotice, setGoLiveNotice] = React.useState<{ ok: boolean; text: string } | null>(
    null,
  );
  // After a request goes through, the form gives way to the new state: focus
  // its heading so keyboard and screen reader users land on what changed.
  const goLiveHeading = React.useRef<HTMLHeadingElement>(null);
  const [goLiveAnswered, setGoLiveAnswered] = React.useState(0);
  React.useEffect(() => {
    if (goLiveAnswered) goLiveHeading.current?.focus();
  }, [goLiveAnswered]);

  function askGoLive(note: string) {
    startTransition(async () => {
      setGoLiveNotice(null);
      const result = await requestGoLive(merchantId, note);
      if (result.ok && result.access.ok) {
        setAccess(result.access);
        setGoLiveAnswered((n) => n + 1);
      }
      setGoLiveNotice({ ok: result.ok, text: result.message });
    });
  }

  function revoke(key: DeveloperKey) {
    const reason = window.prompt(
      `Revoke the key ${key.prefix}…?\n\nAny system still using it is refused at once, and it cannot be switched back on. If a system still needs access, create a new key in the developer console first.\n\nWhy are you revoking it? (optional)`,
      '',
    );
    if (reason === null) return;
    startTransition(async () => {
      setNotice(null);
      const result = await revokeDeveloperKey(merchantId, key.id, reason);
      if (result.ok) setAccess(result.access);
      setNotice({ ok: result.ok, text: result.message });
    });
  }

  React.useEffect(() => {
    if (initial) return;
    let live = true;
    loadDeveloperAccess(merchantId)
      .then((result) => live && setAccess(result))
      .catch(
        () => live && setAccess({ ok: false, message: 'Developer access could not be loaded.' }),
      );
    return () => {
      live = false;
    };
  }, [merchantId, initial]);

  return (
    <div className={s.stack}>
      <Card
        title="API & webhooks"
        description="Connect your own systems to NexG with an API key."
        action={
          <a
            href={DEVELOPER_CONSOLE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(buttonVariants({ variant: 'gold' }), s.button)}
          >
            Open developer console
            <ExternalLink size={16} aria-hidden="true" />
          </a>
        }
      >
        <p>
          With an API key, your system can read your NexG orders, get an event each time a booking
          is created or changes status, and book NexG services such as airport transfers. Create
          keys and webhook endpoints in the developer console, signed in with this same NexG
          account. Try everything first with a test key: test bookings never become real orders.
        </p>
        <p className={s.small} style={{ marginTop: 12 }}>
          <a className={s.textLink} href={API_DOCS_URL} target="_blank" rel="noopener noreferrer">
            Read the API documentation
            <ExternalLink size={14} aria-hidden="true" />
          </a>
        </p>
        {access?.ok && !access.isOwner && (
          <Note>
            Only the business owner can create API keys and webhook endpoints. You can see what is
            connected below.
          </Note>
        )}
      </Card>

      {access === null ? (
        <Card title="Connected to this business">
          <p className={s.muted} role="status">
            Loading…
          </p>
        </Card>
      ) : !access.ok ? (
        <Card title="Connected to this business">
          <Note tone="warning">{access.message}</Note>
        </Card>
      ) : (
        <>
          <GoLiveCard
            goLive={access.goLive}
            isOwner={access.isOwner}
            pending={pending}
            notice={goLiveNotice}
            onAsk={askGoLive}
            headingRef={goLiveHeading}
          />
          <Card
            title="API keys"
            description={
              access.isOwner
                ? 'Keys for this business. The key itself is shown only once, in the console, and NexG does not keep a copy. Revoke a key the moment it may have leaked.'
                : 'Keys for this business. The key itself is shown only once, in the console, and NexG does not keep a copy. Only the business owner can revoke a key.'
            }
          >
            {notice && (
              <div role={notice.ok ? 'status' : 'alert'} style={{ marginBottom: 12 }}>
                <Note tone={notice.ok ? 'success' : 'warning'}>{notice.text}</Note>
              </div>
            )}
            <KeysTable
              keys={access.keys}
              onRevoke={access.isOwner ? revoke : undefined}
              pending={pending}
            />
          </Card>
          <Card
            title="Webhook endpoints"
            description={
              <>
                Where NexG sends this business&apos;s booking events.{' '}
                <a
                  className={s.textLink}
                  href={EVENTS_DOCS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  How events work
                </a>
              </>
            }
          >
            <EndpointsList endpoints={access.endpoints} isOwner={access.isOwner} />
          </Card>
        </>
      )}
    </div>
  );
}
