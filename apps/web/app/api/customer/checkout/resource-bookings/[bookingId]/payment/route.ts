import { readResourcePayment, startResourcePayment } from '@/lib/booking/resource-payment';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request, { params }: { params: { bookingId: string } }) {
  return readResourcePayment(request, 'booking', params.bookingId);
}

export function POST(request: Request, { params }: { params: { bookingId: string } }) {
  return startResourcePayment(request, 'booking', params.bookingId);
}
