'use client';

import { Button, Card, cn, controlClassName, describedBy, Field, useToast } from '@nexg/ui';
import { TriangleAlert } from 'lucide-react';
import { useRouter } from 'next/navigation';
import * as React from 'react';

import {
  liveAccessBadge,
  liveAccessHeadline,
  liveAccessWhen,
  NOTE_MAX,
  type LiveAccessDecision,
  type LiveAccessRow,
} from '@/lib/api-live-access';

type Outcome = { ok: boolean; message: string };

const keysWord = (n: number) => (n === 1 ? 'live key' : 'live keys');

/**
 * Live API connection for one merchant. NexG confirms each connection before
 * the merchant's own system may make changes through the live API (owner,
 * 7 Dec 2026): start, ready and decline orders, accept, price and step
 * bookings, book NexG services. The owner asks from the merchant portal;
 * super_admin or merchant_ops decide here (rpc_api_live_access_decide).
 * Refusing, or withdrawing after a confirm, needs a note the business sees
 * and revokes their live keys that make changes at once.
 */
export function ApiLiveAccessCard({
  merchantId,
  access,
  onDecide,
}: {
  merchantId: string;
  /** The merchant's row from rpc_api_live_access_staff; null when nobody has asked. */
  access: LiveAccessRow | null;
  onDecide: (decision: LiveAccessDecision, note: string) => Promise<Outcome>;
}) {
  const { toast } = useToast();
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [form, setForm] = React.useState<'refuse' | 'withdraw' | null>(null);
  const [note, setNote] = React.useState('');

  const state = access?.state ?? 'none';
  const badge = liveAccessBadge(state);

  const decide = async (decision: LiveAccessDecision) => {
    setBusy(true);
    const result = await onDecide(decision, decision === 'confirm' ? '' : note);
    setBusy(false);
    if (!result.ok) {
      toast({ title: 'Not saved', description: result.message, tone: 'danger' });
      return;
    }
    toast({ title: result.message, tone: decision === 'confirm' ? 'success' : undefined });
    setForm(null);
    setNote('');
    router.refresh();
  };

  return (
    <Card id="api-live" className="scroll-mt-24 p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="text-sm font-extrabold uppercase tracking-wide">Live API connection</h2>
        <span
          className={`rounded-full px-2 py-0.5 text-[0.6875rem] font-extrabold ${badge.className}`}
        >
          {badge.label}
        </span>
      </div>
      <p className="text-muted mt-2 text-sm font-semibold leading-[1.7]">
        NexG confirms a business&apos;s connection before its own system can make changes through
        the live API: start, ready and decline orders, accept and price bookings, book NexG
        services. Reading orders and updating the catalogue need no confirmation.
      </p>

      <p className="mt-4 text-sm font-bold leading-[1.7]">{liveAccessHeadline(access)}</p>

      {access?.request_note && <Quote label="From the owner" text={access.request_note} />}
      {access?.decision_note && (
        <Quote
          label={state === 'refused' ? 'Note shown to the business' : 'NexG’s note'}
          text={access.decision_note}
        />
      )}

      {access && (
        <dl className="border-border mt-4 grid gap-3 border-t pt-4 sm:grid-cols-3">
          <Fact
            label="Test keys"
            value={access.test_keys ? `${access.test_keys} active` : 'None'}
          />
          <Fact
            label="Last test call"
            value={access.last_test_call ? liveAccessWhen(access.last_test_call) : 'Never'}
          />
          <Fact label="Live keys that make changes" value={`${access.live_change_keys} active`} />
        </dl>
      )}

      {state === 'requested' && access && !access.last_test_call && (
        <p className="bg-warning-bg text-warning mt-4 flex gap-2 rounded-xl p-3 text-xs font-bold leading-[1.6]">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          They have not made a test call yet. Check their developer has built and tested the
          connection before you confirm.
        </p>
      )}

      {access && form === null && (
        <div className="mt-5 flex flex-wrap gap-2">
          {state !== 'confirmed' && (
            <Button
              type="button"
              variant={state === 'requested' ? 'black' : 'outline'}
              disabled={busy}
              loading={busy}
              loadingText="Confirming…"
              onClick={() => decide('confirm')}
            >
              Confirm
            </Button>
          )}
          {state === 'requested' && (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setForm('refuse')}
            >
              Refuse
            </Button>
          )}
          {state === 'confirmed' && (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setForm('withdraw')}
            >
              Withdraw
            </Button>
          )}
        </div>
      )}

      {access && form !== null && (
        <LiveAccessNoteForm
          id={`api_live_note_${merchantId}`}
          kind={form}
          note={note}
          liveChangeKeys={access.live_change_keys}
          busy={busy}
          onNote={setNote}
          onSubmit={() => decide(form)}
          onCancel={() => {
            setForm(null);
            setNote('');
          }}
        />
      )}
    </Card>
  );
}

function Quote({ label, text }: { label: string; text: string }) {
  return (
    <figure className="border-border bg-bg mt-3 rounded-xl border p-3">
      <figcaption className="text-muted-light text-[0.6875rem] font-extrabold uppercase tracking-wide">
        {label}
      </figcaption>
      <blockquote className="mt-1 whitespace-pre-line text-sm leading-[1.7]">{text}</blockquote>
    </figure>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted-light text-xs font-semibold">{label}</dt>
      <dd className="mt-0.5 text-sm font-bold">{value}</dd>
    </div>
  );
}

/**
 * The note for refusing or withdrawing. The business sees it, so it is
 * required; the warning says plainly what happens to their live keys.
 */
export function LiveAccessNoteForm({
  id,
  kind,
  note,
  liveChangeKeys,
  busy,
  onNote,
  onSubmit,
  onCancel,
}: {
  id: string;
  kind: 'refuse' | 'withdraw';
  note: string;
  liveChangeKeys: number;
  busy: boolean;
  onNote: (note: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  const hint = 'The business sees this in their merchant portal. Say what to fix.';
  const canSend = note.trim().length > 0 && !busy;
  const keys = `${liveChangeKeys} ${keysWord(liveChangeKeys)}`;
  const warning =
    kind === 'withdraw'
      ? `Withdrawing revokes their ${keys} that make changes at once. Their system stops starting, readying and declining orders until NexG confirms again. Reading orders and the catalogue keep working.`
      : liveChangeKeys > 0
        ? `Refusing revokes their ${keys} that make changes at once.`
        : 'Their live keys cannot make changes until NexG confirms. They can ask again once fixed.';

  return (
    <div className="border-border mt-5 grid gap-3 rounded-xl border p-4">
      <Field id={id} label="Note for the business" hint={hint} required>
        <textarea
          id={id}
          rows={3}
          maxLength={NOTE_MAX}
          required
          value={note}
          placeholder="For example: your test calls failed on declining orders."
          aria-describedby={describedBy(id, hint)}
          className={cn(controlClassName, 'border-border-strong h-auto min-h-[5.5rem] py-2')}
          onChange={(event) => onNote(event.target.value)}
        />
      </Field>
      <p className="text-muted-light -mt-1 text-right text-xs font-semibold">
        {note.length}/{NOTE_MAX}
      </p>
      <p
        role="note"
        className={cn(
          'flex gap-2 rounded-xl p-3 text-xs font-bold leading-[1.6]',
          kind === 'withdraw' || liveChangeKeys > 0
            ? 'bg-danger-bg text-danger'
            : 'bg-bg text-muted',
        )}
      >
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        {warning}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="danger"
          disabled={!canSend}
          loading={busy}
          loadingText={kind === 'withdraw' ? 'Withdrawing…' : 'Refusing…'}
          onClick={onSubmit}
        >
          {kind === 'withdraw' ? 'Withdraw and revoke keys' : 'Refuse'}
        </Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
