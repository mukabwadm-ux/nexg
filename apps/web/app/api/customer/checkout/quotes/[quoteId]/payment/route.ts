import { readResourcePayment, startResourcePayment } from '@/lib/booking/resource-payment';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request, { params }: { params: { quoteId: string } }) {
  return readResourcePayment(request, 'quote', params.quoteId);
}

export function POST(request: Request, { params }: { params: { quoteId: string } }) {
  return startResourcePayment(request, 'quote', params.quoteId);
}
