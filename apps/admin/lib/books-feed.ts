import 'server-only';

import { createClient } from '@/lib/supabase/server';

/** Finance's ledger entries on their way to Aureus (public.rpc_fin_books_status). */
export interface BooksFeed {
  waiting: number;
  oldest_waiting_at: string | null;
  delivered: number;
  last_delivered_at: string | null;
}

/** Null when it cannot be read; the badge then says so rather than guessing. */
export async function booksFeedStatus(): Promise<BooksFeed | null> {
  try {
    const { data, error } = await createClient().rpc('rpc_fin_books_status');
    if (error || !data || typeof data !== 'object') return null;
    return data as unknown as BooksFeed;
  } catch {
    return null;
  }
}
