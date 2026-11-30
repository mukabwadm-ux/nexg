/**
 * Join every business that invited this account.
 *
 * An owner invites somebody by email from the Team page, and the invitation
 * says to sign in at nexgapp.com with that address. Whatever way they sign
 * in or sign up, the moment their confirmed address is known this turns the
 * open invitations for it into memberships (`rpc_merchant_invites_accept`).
 *
 * Best effort by design: a failure here must never stop somebody signing
 * in. The invitation stays open and the next sign-in, or a visit to
 * /merchants/join, tries again.
 */
export type MerchantInviteCheck = { ok: true; joined: number } | { ok: false };

export async function checkMerchantInvites(client: unknown): Promise<MerchantInviteCheck> {
  try {
    const { data, error } = await (
      client as { rpc: (fn: string) => PromiseLike<{ data: unknown; error: unknown }> }
    ).rpc('rpc_merchant_invites_accept');
    const result = data as { ok?: unknown; joined?: unknown } | null;
    if (error || result?.ok !== true || !Array.isArray(result.joined)) return { ok: false };
    return { ok: true, joined: result.joined.length };
  } catch {
    return { ok: false };
  }
}

/** Non-merchant entry points continue to treat invite acceptance as best effort. */
export async function acceptMerchantInvites(client: unknown): Promise<number> {
  const result = await checkMerchantInvites(client);
  return result.ok ? result.joined : 0;
}
