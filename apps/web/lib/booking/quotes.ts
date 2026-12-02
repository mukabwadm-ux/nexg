/**
 * Quote requests (public.quote_request, 20270385000100): a customer asks a
 * business for a price, the business replies, the customer pays in full.
 * Shared by the customer's account and the merchant portal's Requests inbox.
 */

export type QuoteStatus =
  | 'requested'
  | 'quoted'
  | 'accepted'
  | 'paid'
  | 'completed'
  | 'declined'
  | 'cancelled';

export interface QuoteRequest {
  id: string;
  reference: string;
  merchant_id: string;
  catalogue_item_id: string | null;
  item_name: string;
  answers: Record<string, unknown>;
  status: QuoteStatus;
  quoted_cents: number | null;
  quote_note: string | null;
  quote_valid_until: string | null;
  declined_reason: string | null;
  paid_cents: number | null;
  paid_at: string | null;
  created_at: string;
}

export const QUOTE_COLUMNS =
  'id, reference, merchant_id, catalogue_item_id, item_name, answers, status, quoted_cents, quote_note, quote_valid_until, declined_reason, paid_cents, paid_at, created_at';

const STATUS_LABEL: Record<QuoteStatus, string> = {
  requested: 'Waiting for the business',
  quoted: 'Price ready: pay to accept',
  accepted: 'Accepted, waiting for payment',
  paid: 'Paid',
  completed: 'Done',
  declined: 'Declined',
  cancelled: 'Cancelled',
};

export const quoteStatusLabel = (status: QuoteStatus) => STATUS_LABEL[status] ?? status;

/** The business's view of the same states. */
const MERCHANT_LABEL: Record<QuoteStatus, string> = {
  requested: 'New: reply with a price',
  quoted: 'Priced, waiting for the customer',
  accepted: 'Customer is paying',
  paid: 'Paid: do the job',
  completed: 'Done',
  declined: 'Declined',
  cancelled: 'Cancelled by the customer',
};

export const merchantQuoteLabel = (status: QuoteStatus) => MERCHANT_LABEL[status] ?? status;

const text = (v: unknown) =>
  typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '';

/**
 * The customer's answers as short lines, in a fixed order (Discovery's item
 * sheet: OfferingAnswers). Unknown keys are left out.
 */
export function quoteAnswerLines(answers: Record<string, unknown> | null | undefined): string[] {
  const a = answers ?? {};
  const when = [text(a.date), text(a.time)].filter(Boolean).join(' ');
  const until = [text(a.endDate), text(a.endTime)].filter(Boolean).join(' ');
  const people = Number(a.adults ?? 0) + Number(a.children ?? 0) || Number(a.travellers ?? 0) || 0;
  return [
    text(a.brief),
    when && (until ? `${when} to ${until}` : when),
    text(a.place) &&
      (text(a.dropoff) ? `${text(a.place)} → ${text(a.dropoff)}` : `At ${text(a.place)}`),
    !text(a.place) && text(a.dropoff) ? `To ${text(a.dropoff)}` : '',
    text(a.returnPlace) && `Return at ${text(a.returnPlace)}`,
    people > 0 ? `${people} ${people === 1 ? 'person' : 'people'}` : '',
    Number(a.bags) > 0 ? `${Number(a.bags)} bags` : '',
    a.meetGreet === true ? 'Meet and greet' : '',
    a.driver === true ? 'With a driver' : '',
    text(a.budget) && `Budget ${text(a.budget)}`,
    text(a.contact) && `Contact ${text(a.contact)}`,
    text(a.notes),
  ].filter((line): line is string => Boolean(line));
}
