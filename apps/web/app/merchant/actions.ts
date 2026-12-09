'use server';

import { revalidatePath } from 'next/cache';

import { merchantActionClient, requireMerchantActionObject } from '@/lib/merchant-action-access';
import { mediaPayload, type PromoMediaRef } from '@/lib/promo-media';
import { checkMerchantMedia } from '@/lib/promo-media-server';
import { requireMerchant } from '@/lib/partner';

/**
 * What a merchant can do from their own dashboard.
 *
 * Every one of these is an RPC that re-checks the merchant owns the
 * business, because a server action is still just an HTTP endpoint
 * and this file is not the security boundary — the database is.
 */

export interface Outcome {
  ok: boolean;
  message?: string;
  data?: Record<string, unknown>;
}

function unwrap(
  data: unknown,
  error: { message: string } | null,
  paths: string[] = [],
  /* What to say when the RPC returns a row rather than a
     `{ok, note}` envelope — an upsert hands back the record, so
     there is no message in it to show. */
  okMessage?: string,
): Outcome {
  if (error) return { ok: false, message: error.message.replace(/^.*?:\s*/, '') };
  for (const p of paths) revalidatePath(p);
  const r = (data ?? {}) as Record<string, unknown>;
  return {
    ok: r.ok !== false,
    message: (r.note as string | undefined) ?? (r.message as string | undefined) ?? okMessage,
    data: r,
  };
}

const ALL = [
  '/merchant/hours',
  '/merchant/disputes',
  '/merchant/reviews',
  '/merchant/settings',
  '/merchant/support',
  '/merchant',
  '/merchant/orders',
  '/merchant/stores',
  '/merchant/documents',
  '/merchant/team',
];

/** Open and closed for business, with the reason recorded. */
export async function setAcceptingOrders(
  merchantId: string,
  accepting: boolean,
  reason: string,
): Promise<Outcome> {
  const { client } = await merchantActionClient({ merchantId: merchantId });
  const { data, error } = await client.rpc('rpc_merchant_control', {
    p_merchant_id: merchantId,
    p_control: 'accepting_orders',
    p_value: accepting as never,
    p_source: 'merchant',
    p_reason: reason || undefined,
  });
  return unwrap(data, error, ALL);
}

/**
 * Busy mode: longer quotes for a while, rather than closing.
 *
 * The control takes the moment it ends, not a duration — so the
 * conversion happens here once, and "20 minutes" cannot drift into
 * meaning something else on another screen.
 */
export async function setBusyMode(
  merchantId: string,
  minutes: number | null,
  reason: string,
): Promise<Outcome> {
  const { client } = await merchantActionClient({ merchantId: merchantId });
  const { data, error } = await client.rpc('rpc_merchant_control', {
    p_merchant_id: merchantId,
    p_control: 'busy_mode_until',
    p_value: (minutes === null
      ? null
      : new Date(Date.now() + minutes * 60_000).toISOString()) as never,
    p_source: 'merchant',
    p_reason: reason || undefined,
  });
  return unwrap(data, error, ALL);
}

export async function setPrep(
  merchantId: string,
  minutes: number,
  capacity: number | null,
): Promise<Outcome> {
  const { client } = await merchantActionClient({ merchantId: merchantId });
  const { data, error } = await client.rpc('rpc_merchant_set_prep', {
    p_merchant_id: merchantId,
    p_minutes: minutes,
    p_capacity: capacity ?? undefined,
  });
  return unwrap(data, error, ALL);
}

// ───────────────────────────────────────────────────── stores

export async function addStore(input: {
  merchantId: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  makePrimary: boolean;
}): Promise<Outcome> {
  const { client } = await merchantActionClient({ access: 'setup', merchantId: input.merchantId });
  const { data, error } = await client.rpc('rpc_merchant_add_store', {
    p_merchant_id: input.merchantId,
    p_name: input.name,
    p_address: input.address,
    p_lat: input.lat,
    p_lng: input.lng,
    p_make_primary: input.makePrimary,
  });
  return unwrap(data, error, ALL);
}

export async function renameStore(
  branchId: string,
  name: string,
  address: string,
): Promise<Outcome> {
  const { client, merchantId: authorizedMerchantId } = await merchantActionClient({
    access: 'setup',
  });
  await requireMerchantActionObject(client, 'merchant_branch', branchId, authorizedMerchantId);
  const { data, error } = await client.rpc('rpc_merchant_rename_store', {
    p_branch_id: branchId,
    p_name: name,
    p_address: address || undefined,
  });
  return unwrap(data, error, ALL);
}

export async function closeStore(branchId: string, reason: string): Promise<Outcome> {
  const { client, merchantId: authorizedMerchantId } = await merchantActionClient();
  await requireMerchantActionObject(client, 'merchant_branch', branchId, authorizedMerchantId);
  const { data, error } = await client.rpc('rpc_merchant_close_store', {
    p_branch_id: branchId,
    p_reason: reason,
  });
  return unwrap(data, error, ALL);
}

// ──────────────────────────────────────────────────── featured

export async function requestFeatured(input: {
  merchantId: string;
  placementId: string;
  weekStart: string;
  weeks: number;
  note: string;
  /** The product a Best sellers slot promotes. */
  itemId?: string;
  /** A homepage slot's card: the merchant's own media and line, for review. */
  card?: { media: PromoMediaRef | null; blurb: string } | null;
}): Promise<Outcome> {
  const { client, merchantId } = await merchantActionClient({ merchantId: input.merchantId });
  const card =
    input.card && (input.card.media || input.card.blurb.trim())
      ? { media: mediaPayload(input.card.media), blurb: input.card.blurb.trim() || null }
      : null;
  if (card) {
    const refused = await checkMerchantMedia(client, merchantId, input.card?.media ?? null);
    if (refused) return { ok: false, message: refused };
  }
  const { data, error } = await client.rpc('rpc_merchant_request_featured', {
    p_merchant_id: input.merchantId,
    p_placement_id: input.placementId,
    p_week_start: input.weekStart,
    p_weeks: input.weeks,
    p_note: input.note || undefined,
    ...(input.itemId ? { p_item_id: input.itemId } : {}),
    ...(card ? { p_creative: card } : {}),
  } as never);
  return unwrap(data, error, ['/merchant', '/merchant/featured', '/merchant/promotions']);
}

export async function withdrawFeatured(bookingId: string): Promise<Outcome> {
  const { client, merchantId: authorizedMerchantId } = await merchantActionClient();
  await requireMerchantActionObject(client, 'featured_booking', bookingId, authorizedMerchantId);
  const { data, error } = await client.rpc('rpc_merchant_withdraw_featured', {
    p_booking_id: bookingId,
  });
  return unwrap(data, error, ['/merchant', '/merchant/featured', '/merchant/promotions']);
}

// ──────────────────────────────────────────────────── messages

/**
 * Marking a message read.
 *
 * Done when the merchant opens the messages page rather than on a
 * button, because a badge that only clears when somebody presses
 * something is a badge people learn to ignore.
 */
export async function markMessagesRead(merchantId: string): Promise<void> {
  const { client } = await merchantActionClient({ merchantId: merchantId });
  const supabase = client;
  await supabase
    .from('merchant_message')
    .update({ read_at: new Date().toISOString() })
    .eq('merchant_id', merchantId)
    .eq('direction', 'out')
    .is('read_at', null);
  revalidatePath('/merchant');
  revalidatePath('/merchant/messages');
}

export async function setItemAvailable(itemId: string, available: boolean): Promise<Outcome> {
  const { client, merchantId: authorizedMerchantId } = await merchantActionClient({
    access: 'setup',
  });
  const { data, error } = await client
    .from('catalogue_item')
    .update({ available })
    .eq('id', itemId)
    .eq('merchant_id', authorizedMerchantId)
    .select('id')
    .maybeSingle();
  if (error) return { ok: false, message: error.message };
  if (!data) return { ok: false, message: 'This item is not in your current workspace.' };
  revalidatePath('/merchant/menu');
  return {
    ok: true,
    message: available ? 'Back on the menu.' : 'Off the menu until you turn it back on.',
  };
}

/**
 * Sold out: the item stays on the menu, marked sold out, and checkout refuses
 * it. Off the menu (setItemAvailable) hides it instead.
 */
export async function setItemSoldOut(itemId: string, soldOut: boolean): Promise<Outcome> {
  const { client, merchantId: authorizedMerchantId } = await merchantActionClient({
    access: 'setup',
  });
  const { data, error } = await client
    .from('catalogue_item')
    .update({ sold_out: soldOut })
    .eq('id', itemId)
    .eq('merchant_id', authorizedMerchantId)
    .select('id')
    .maybeSingle();
  if (error) return { ok: false, message: error.message };
  if (!data) return { ok: false, message: 'This item is not in your current workspace.' };
  revalidatePath('/merchant/menu');
  return {
    ok: true,
    message: soldOut
      ? 'Marked sold out. Customers still see it, but cannot order it.'
      : 'Back in stock.',
  };
}

/**
 * The shop's own code for a product (its till or ERP code), which its system
 * uses to send products and stock through the API. Empty clears it. The
 * database keeps each code once per business (20270393000100).
 */
export async function setItemCode(itemId: string, code: string): Promise<Outcome> {
  const value = code.trim();
  if (value && !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/.test(value)) {
    return {
      ok: false,
      message: 'A code is letters, digits and . _ / -, up to 64, starting with a letter or digit.',
    };
  }
  const { client, merchantId: authorizedMerchantId } = await merchantActionClient({
    access: 'setup',
  });
  const { data, error } = await client
    .from('catalogue_item')
    .update({ code: value || null })
    .eq('id', itemId)
    .eq('merchant_id', authorizedMerchantId)
    .select('id')
    .maybeSingle();
  if (error) {
    if (error.code === '23505')
      return { ok: false, message: `The code ${value} is already another product's.` };
    return { ok: false, message: error.message };
  }
  if (!data) return { ok: false, message: 'This item is not in your current workspace.' };
  revalidatePath('/merchant/menu');
  return { ok: true, message: value ? `Code set to ${value}.` : 'Code cleared.' };
}

/**
 * How many of a product a branch has, or null to stop counting. The main
 * branch's count is what customers can buy: at 0 the product shows as sold
 * out, and orders take from it (rpc_merchant_stock_set, 20270393000100).
 */
export async function setItemStock(
  itemId: string,
  branchId: string,
  onHand: number | null,
): Promise<Outcome> {
  if (onHand !== null && (!Number.isInteger(onHand) || onHand < 0 || onHand > 10_000_000)) {
    return { ok: false, message: 'Stock is a whole number from 0.' };
  }
  const { client, merchantId: authorizedMerchantId } = await merchantActionClient({
    access: 'setup',
  });
  await requireMerchantActionObject(client, 'merchant_branch', branchId, authorizedMerchantId);
  const { data: item } = await client
    .from('catalogue_item')
    .select('id')
    .eq('id', itemId)
    .eq('merchant_id', authorizedMerchantId)
    .maybeSingle();
  if (!item) return { ok: false, message: 'This item is not in your current workspace.' };
  const { error } = await client.rpc('rpc_merchant_stock_set', {
    p_branch_id: branchId,
    p_item_id: itemId,
    p_on_hand: onHand ?? undefined, // left out = default null: stop counting here
  });
  if (error) return { ok: false, message: error.message };
  revalidatePath('/merchant/menu');
  return {
    ok: true,
    message: onHand === null ? 'No longer counted at this branch.' : `Stock set to ${onHand}.`,
  };
}

/** Digital: delivered as a code in the customer's app (an eSIM, a voucher), no rider. */
export async function setItemDigital(itemId: string, digital: boolean): Promise<Outcome> {
  const { client, merchantId: authorizedMerchantId } = await merchantActionClient({
    access: 'setup',
  });
  const { data, error } = await client
    .from('catalogue_item')
    .update({ digital })
    .eq('id', itemId)
    .eq('merchant_id', authorizedMerchantId)
    .select('id')
    .maybeSingle();
  if (error) return { ok: false, message: error.message };
  if (!data) return { ok: false, message: 'This item is not in your current workspace.' };
  revalidatePath('/merchant/menu');
  return {
    ok: true,
    message: digital
      ? 'Saved. Customers get this item as a code in the app, with no delivery.'
      : 'Saved. This item is delivered as usual.',
  };
}

/** The buyer must give a passport or national ID to order it (an eSIM). */
export async function setItemRequiresBuyerId(itemId: string, required: boolean): Promise<Outcome> {
  const { client, merchantId: authorizedMerchantId } = await merchantActionClient({
    access: 'setup',
  });
  const { data, error } = await client
    .from('catalogue_item')
    .update({ requires_buyer_id: required })
    .eq('id', itemId)
    .eq('merchant_id', authorizedMerchantId)
    .select('id')
    .maybeSingle();
  if (error) return { ok: false, message: error.message };
  if (!data) return { ok: false, message: 'This item is not in your current workspace.' };
  revalidatePath('/merchant/menu');
  return {
    ok: true,
    message: required
      ? "Saved. Checkout asks for the buyer's passport or national ID."
      : 'Saved. No ID is asked for this item.',
  };
}

/** The smallest basket the shop takes, in whole shillings; null for none. */
export async function setMinOrder(minOrderKes: number | null): Promise<Outcome> {
  const { client, merchantId } = await merchantActionClient({ access: 'setup' });
  if (minOrderKes !== null && (!Number.isInteger(minOrderKes) || minOrderKes < 1))
    return { ok: false, message: 'Enter a whole amount in shillings, or leave it empty for none.' };
  const { data, error } = await client.rpc('rpc_merchant_set_min_order', {
    p_merchant_id: merchantId,
    p_min_order_kes: minOrderKes ?? undefined,
  });
  if (error) return { ok: false, message: error.message };
  revalidatePath('/merchant/menu');
  const reply = data as { message?: string } | null;
  return { ok: true, message: reply?.message ?? 'Saved.' };
}

/**
 * Whether an item takes a message (a cake's writing, a card) and what
 * customers are asked. An empty label turns messages off.
 */
export async function setItemMessage(
  itemId: string,
  label: string,
  maxLength = 100,
): Promise<Outcome> {
  const { client, merchantId: authorizedMerchantId } = await merchantActionClient({
    access: 'setup',
  });
  const asked = label.trim() || null;
  if (asked && asked.length > 60)
    return { ok: false, message: 'Keep the question to 60 characters.' };
  if (!Number.isInteger(maxLength) || maxLength < 1 || maxLength > 500)
    return { ok: false, message: 'Allow between 1 and 500 characters.' };
  const { data, error } = await client
    .from('catalogue_item')
    .update({ message_label: asked, message_max_length: maxLength })
    .eq('id', itemId)
    .eq('merchant_id', authorizedMerchantId)
    .select('id')
    .maybeSingle();
  if (error) return { ok: false, message: error.message };
  if (!data) return { ok: false, message: 'This item is not in your current workspace.' };
  revalidatePath('/merchant/menu');
  return {
    ok: true,
    message: asked
      ? `Saved. Customers are asked "${asked}", up to ${maxLength} characters.`
      : 'Saved. This item no longer takes a message.',
  };
}

/*
 * Prices and new items. Row security on catalogue_item already limits
 * every write here to members of the merchant, and checkout re-reads the
 * price from this table, so a change is live for the next order.
 */
function cleanPrice(value: number): number | null {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n > 0 && n <= 1_000_000 ? n : null;
}

export async function setItemPrice(itemId: string, priceKes: number): Promise<Outcome> {
  const { client, merchantId: authorizedMerchantId } = await merchantActionClient({
    access: 'setup',
  });
  const price = cleanPrice(priceKes);
  if (price === null) return { ok: false, message: 'Enter a price between KES 1 and 1,000,000.' };
  const { data, error } = await client
    .from('catalogue_item')
    .update({ price_kes: price })
    .eq('id', itemId)
    .eq('merchant_id', authorizedMerchantId)
    .select('id')
    .maybeSingle();
  if (error) return { ok: false, message: error.message };
  if (!data) return { ok: false, message: 'This item is not in your current workspace.' };
  revalidatePath('/merchant/menu');
  revalidatePath('/discover');
  return { ok: true, message: 'Price updated. New orders use it straight away.' };
}

export async function addMenuItems(input: {
  merchantId: string;
  sectionId?: string | null;
  newSection?: string;
  items: {
    name: string;
    description?: string;
    priceKes: number;
    ageRestricted?: boolean;
    photoPath?: string | null;
  }[];
}): Promise<Outcome> {
  const { client: supabase, merchantId: authorizedMerchantId } = await merchantActionClient({
    access: 'setup',
    merchantId: input?.merchantId,
  });
  if (!input || !Array.isArray(input.items) || input.items.length < 1 || input.items.length > 50) {
    return { ok: false, message: 'Add between 1 and 50 products at a time.' };
  }
  if (typeof input.merchantId !== 'string' || !input.merchantId) {
    return {
      ok: false,
      message: 'We could not identify your merchant account. Refresh and try again.',
    };
  }

  const items: {
    name: string;
    description: string | null;
    price_kes: number;
    age_restricted: boolean;
    photo_path: string | null;
  }[] = [];
  for (const [index, item] of input.items.entries()) {
    if (!item || typeof item.name !== 'string') {
      return { ok: false, message: `Enter a name for product ${index + 1}.` };
    }
    const name = item.name.trim();
    if (item.description !== undefined && typeof item.description !== 'string') {
      return { ok: false, message: `Enter a valid description for product ${index + 1}.` };
    }
    const description = item.description?.trim() || null;
    const price = cleanPrice(item.priceKes);
    if (!name) return { ok: false, message: `Product ${index + 1} needs a name.` };
    if (price === null) {
      return {
        ok: false,
        message: `Enter a price between KES 1 and 1,000,000 for ${name || `product ${index + 1}`}.`,
      };
    }
    if (description && description.length > 400) {
      return {
        ok: false,
        message: `The description for ${name} must be 400 characters or fewer.`,
      };
    }
    const photoPath = item.photoPath ?? null;
    if (
      photoPath !== null &&
      (typeof photoPath !== 'string' ||
        photoPath.split('/').length !== 2 ||
        photoPath.split('/')[0] !== authorizedMerchantId ||
        !/^[0-9a-f-]{36}\.(jpg|png|webp)$/i.test(photoPath.split('/')[1] ?? ''))
    ) {
      return {
        ok: false,
        message: `The photo for ${name} is not a valid catalogue image. Upload it again.`,
      };
    }
    items.push({
      name,
      description,
      price_kes: price,
      age_restricted: item.ageRestricted ?? false,
      photo_path: photoPath,
    });
  }
  let sectionId = input.sectionId ?? null;
  if (sectionId) {
    const { data: section, error: sectionError } = await supabase
      .from('catalogue_section')
      .select('id')
      .eq('id', sectionId)
      .eq('merchant_id', authorizedMerchantId)
      .maybeSingle();
    if (sectionError || !section)
      return { ok: false, message: 'Choose a section from this business.' };
  }
  if (!sectionId) {
    const sectionName = (input.newSection ?? '').trim() || 'Menu';
    const { data: made, error: sectionError } = await supabase
      .from('catalogue_section')
      .insert({ merchant_id: authorizedMerchantId, name: sectionName })
      .select('id')
      .single();
    if (sectionError || !made)
      return { ok: false, message: sectionError?.message ?? 'Could not add the section.' };
    sectionId = (made as { id: string }).id;
  }

  const { error } = await supabase.from('catalogue_item').insert(
    items.map((item) => ({
      ...item,
      merchant_id: authorizedMerchantId,
      section_id: sectionId,
    })),
  );
  if (error) return { ok: false, message: error.message };
  revalidatePath('/merchant/menu');
  return {
    ok: true,
    message: `${items.length} product${items.length === 1 ? '' : 's'} added to your catalogue.`,
  };
}

export async function removeMenuItem(itemId: string): Promise<Outcome> {
  const { client, merchantId: authorizedMerchantId } = await merchantActionClient({
    access: 'setup',
  });
  const { data, error } = await client
    .from('catalogue_item')
    .delete()
    .eq('id', itemId)
    .eq('merchant_id', authorizedMerchantId)
    .select('id')
    .maybeSingle();
  if (error) return { ok: false, message: error.message };
  if (!data) return { ok: false, message: 'This item is not in your current workspace.' };
  revalidatePath('/merchant/menu');
  return { ok: true, message: 'Item removed.' };
}

// ─────────────────────────────────────────────────── branches

/**
 * Opening, changing and closing a branch.
 *
 * Each one re-checks membership in the database. Adding a
 * branch also raises it for review and rings the console —
 * a new address appearing on Explore without anybody looking
 * at it is the thing that check exists for.
 */
export async function saveBranch(input: {
  merchantId: string;
  branchId?: string | null;
  name: string;
  addressText: string;
  pickupInstructions: string;
  riderPhone: string;
  latitude?: string;
  longitude?: string;
}): Promise<Outcome> {
  const { client, merchantId } = await merchantActionClient({
    access: 'setup',
    merchantId: input.merchantId,
  });
  if (input.branchId)
    await requireMerchantActionObject(client, 'merchant_branch', input.branchId, merchantId);
  const { data, error } = await client.rpc('rpc_branch_upsert', {
    p_merchant_id: input.merchantId,
    p_branch_id: input.branchId ?? undefined,
    p_branch: {
      name: input.name,
      address_text: input.addressText,
      pickup_instructions: input.pickupInstructions,
      rider_phone: input.riderPhone,
      latitude: input.latitude,
      longitude: input.longitude,
    } as never,
  });
  return unwrap(
    data,
    error,
    ALL,
    input.branchId
      ? 'Saved.'
      : 'Branch added. It is with NexG for review before it shows on Explore.',
  );
}

export async function pauseBranch(branchId: string, reason: string): Promise<Outcome> {
  const { client, merchantId: authorizedMerchantId } = await merchantActionClient();
  await requireMerchantActionObject(client, 'merchant_branch', branchId, authorizedMerchantId);
  const { data, error } = await client.rpc('rpc_branch_pause', {
    p_branch_id: branchId,
    p_reason: reason,
  });
  return unwrap(
    data,
    error,
    ALL,
    'Paused. Guests see it as closed; orders already accepted finish.',
  );
}

export async function resumeBranch(branchId: string): Promise<Outcome> {
  const { client, merchantId: authorizedMerchantId } = await merchantActionClient();
  await requireMerchantActionObject(client, 'merchant_branch', branchId, authorizedMerchantId);
  const { data, error } = await client.rpc('rpc_branch_resume', { p_branch_id: branchId });
  return unwrap(data, error, ALL, 'Open again.');
}

export async function deleteBranch(branchId: string, confirmName: string): Promise<Outcome> {
  const { client, merchantId: authorizedMerchantId } = await merchantActionClient();
  await requireMerchantActionObject(client, 'merchant_branch', branchId, authorizedMerchantId);
  const { data, error } = await client.rpc('rpc_branch_delete', {
    p_branch_id: branchId,
    p_confirm_name: confirmName,
  });
  return unwrap(data, error, ALL);
}

// ───────────────────────────────────────────────────── team

export async function inviteMember(input: {
  merchantId: string;
  contact: string;
  role: string;
  branches: string[];
  caps: Record<string, boolean>;
}): Promise<Outcome> {
  const { client } = await merchantActionClient({ merchantId: input.merchantId });
  const { data, error } = await client.rpc('rpc_merchant_invite_member', {
    p_merchant_id: input.merchantId,
    p_contact: input.contact,
    p_role: input.role,
    p_branches: input.branches.length > 0 ? input.branches : undefined,
    p_caps: input.caps as never,
  });
  return unwrap(
    data,
    error,
    ALL,
    'Invitation sent. They join when they sign in to NexG with that email address.',
  );
}

export async function updateMember(input: {
  merchantId: string;
  userId: string;
  role: string;
  branches: string[];
  caps: Record<string, boolean>;
}): Promise<Outcome> {
  const { client } = await merchantActionClient({ merchantId: input.merchantId });
  const { data, error } = await client.rpc('rpc_merchant_membership_update', {
    p_merchant_id: input.merchantId,
    p_user_id: input.userId,
    p_role: input.role,
    p_branches: input.branches.length > 0 ? input.branches : undefined,
    p_caps: input.caps as never,
  });
  return unwrap(data, error, ALL, 'Saved.');
}

export async function removeMember(merchantId: string, userId: string): Promise<Outcome> {
  const { client } = await merchantActionClient({ merchantId: merchantId });
  const { data, error } = await client.rpc('rpc_merchant_membership_remove', {
    p_merchant_id: merchantId,
    p_user_id: userId,
  });
  return unwrap(data, error, ALL);
}

export async function revokeInvite(inviteId: string): Promise<Outcome> {
  const { client, merchantId: authorizedMerchantId } = await merchantActionClient();
  await requireMerchantActionObject(client, 'merchant_invite', inviteId, authorizedMerchantId);
  const { data, error } = await client.rpc('rpc_merchant_invite_revoke', {
    p_invite_id: inviteId,
  });
  return unwrap(data, error, ALL);
}

// ────────────────────────────────────────────────────── hours

export async function setHours(input: {
  merchantId: string;
  day: number;
  service: string;
  opens: string;
  closes: string;
  closed: boolean;
  branchId?: string | null;
}): Promise<Outcome> {
  const { client, merchantId } = await merchantActionClient({
    access: 'setup',
    merchantId: input.merchantId,
  });
  if (input.branchId)
    await requireMerchantActionObject(client, 'merchant_branch', input.branchId, merchantId);
  const { data, error } = await client.rpc('rpc_hours_set', {
    p_merchant_id: input.merchantId,
    p_day: input.day,
    p_service: input.service,
    p_opens: input.closed ? undefined : input.opens,
    p_closes: input.closed ? undefined : input.closes,
    p_closed: input.closed,
    p_branch_id: input.branchId ?? undefined,
  });
  return unwrap(data, error, ALL, 'Saved. Guests see the change on their next look.');
}

export async function copyHours(
  merchantId: string,
  fromBranch: string | null,
  toBranch: string,
): Promise<Outcome> {
  const { client, merchantId: authorizedMerchantId } = await merchantActionClient({
    access: 'setup',
    merchantId,
  });
  await requireMerchantActionObject(client, 'merchant_branch', toBranch, authorizedMerchantId);
  if (fromBranch)
    await requireMerchantActionObject(client, 'merchant_branch', fromBranch, authorizedMerchantId);
  const { data, error } = await client.rpc('rpc_hours_copy', {
    p_merchant_id: merchantId,
    p_to_branch: toBranch,
    p_from_branch: fromBranch ?? undefined,
  });
  return unwrap(data, error, ALL);
}

/** Close early today, or any other one-day override. */
export async function setOverride(input: {
  merchantId: string;
  date: string;
  closes: string;
  closed: boolean;
  reason: string;
  branchId?: string | null;
}): Promise<Outcome> {
  const { client, merchantId } = await merchantActionClient({ merchantId: input.merchantId });
  if (input.branchId)
    await requireMerchantActionObject(client, 'merchant_branch', input.branchId, merchantId);
  const { data, error } = await client.rpc('rpc_merchant_hours_override', {
    p_merchant_id: input.merchantId,
    p_date: input.date,
    p_opens: undefined,
    p_closes: input.closed ? undefined : input.closes,
    p_closed: input.closed,
    p_branch_id: input.branchId ?? undefined,
    p_reason: input.reason,
    p_source: 'merchant' as never,
  });
  return unwrap(
    data,
    error,
    ALL,
    'Applied. Guests see "closes early today" and orders already accepted finish as normal.',
  );
}

/**
 * Open or closed on one public holiday. One answer covers every branch,
 * and the business is the signed-in workspace, never an id the browser
 * sends. `workspace-setup` lets both the Hours board and the Availability
 * workspace use it.
 */
export async function setHolidayHours(input: {
  holidayId: string;
  closed: boolean;
  /* Both or neither: open with these hours instead of the usual ones. */
  opens?: string | null;
  closes?: string | null;
}): Promise<Outcome> {
  const { client, merchantId } = await merchantActionClient({ access: 'workspace-setup' });
  const outcome = await answerHoliday(client, merchantId, input);
  return unwrap(
    outcome.data,
    outcome.error,
    [...ALL, '/merchant/availability'],
    holidaySaved(input),
  );
}

/**
 * One answer for several public holidays at once: the ones a merchant
 * ticked on the Hours board. Saved one by one; the first refusal stops the
 * rest and says which holiday it was.
 */
export async function setHolidayHoursMany(input: {
  holidays: { id: string; label: string }[];
  closed: boolean;
  opens?: string | null;
  closes?: string | null;
}): Promise<Outcome> {
  const { client, merchantId } = await merchantActionClient({ access: 'workspace-setup' });
  let saved = 0;
  for (const holiday of input.holidays) {
    const { error } = await answerHoliday(client, merchantId, { ...input, holidayId: holiday.id });
    if (error) {
      for (const p of [...ALL, '/merchant/availability']) revalidatePath(p);
      return {
        ok: false,
        message: `${holiday.label}: ${error.message.replace(/^.*?:\s*/, '')}${
          saved ? ` The ${saved} before it ${saved === 1 ? 'was' : 'were'} saved.` : ''
        }`,
      };
    }
    saved += 1;
  }
  return unwrap(
    {},
    null,
    [...ALL, '/merchant/availability'],
    `${saved} holiday${saved === 1 ? '' : 's'} saved. ${holidaySaved(input).replace('Saved. ', '')}`,
  );
}

/* Only sends the times when there are times, so the call matches the older
   three-argument function until its migration is applied. */
function answerHoliday(
  client: Awaited<ReturnType<typeof merchantActionClient>>['client'],
  merchantId: string,
  input: { holidayId: string; closed: boolean; opens?: string | null; closes?: string | null },
) {
  const custom = !input.closed && input.opens && input.closes;
  return client.rpc('rpc_merchant_holiday_set', {
    p_merchant_id: merchantId,
    p_holiday_id: input.holidayId,
    p_closed: input.closed,
    ...(custom ? { p_opens: input.opens!, p_closes: input.closes! } : {}),
  });
}

function holidaySaved(input: { closed: boolean; opens?: string | null; closes?: string | null }) {
  if (input.closed) return 'Saved. Guests see you as closed that day.';
  if (input.opens && input.closes)
    return `Saved. Guests see you open ${input.opens} to ${input.closes} that day.`;
  return 'Saved. Guests see your usual hours that day.';
}

/**
 * A holiday of the merchant's own: a date they close, or open with
 * different hours. It is a date override with a name, so it beats the
 * weekly hours and any public-holiday answer for that day.
 */
export async function addOwnHoliday(input: {
  date: string;
  name: string;
  closed: boolean;
  opens?: string | null;
  closes?: string | null;
  branchId?: string | null;
}): Promise<Outcome> {
  const name = input.name.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return { ok: false, message: 'Pick a date.' };
  if (!name) return { ok: false, message: 'Give the day a name, such as "Staff party".' };
  if (!input.closed && (!input.opens || !input.closes))
    return { ok: false, message: 'Give both an opening and a closing time.' };
  if (!input.closed && input.opens === input.closes)
    return { ok: false, message: 'Opening and closing times cannot be the same.' };
  const { client, merchantId } = await merchantActionClient({ access: 'workspace-setup' });
  if (input.branchId)
    await requireMerchantActionObject(client, 'merchant_branch', input.branchId, merchantId);
  const { data, error } = await client.rpc('rpc_merchant_hours_override', {
    p_merchant_id: merchantId,
    p_date: input.date,
    p_opens: input.closed ? undefined : input.opens!,
    p_closes: input.closed ? undefined : input.closes!,
    p_closed: input.closed,
    p_branch_id: input.branchId ?? undefined,
    p_reason: name.slice(0, 80),
    p_source: 'merchant' as never,
  });
  return unwrap(
    data,
    error,
    [...ALL, '/merchant/availability'],
    input.closed
      ? `Saved. Guests see you as closed for ${name}.`
      : `Saved. Guests see you open ${input.opens} to ${input.closes} for ${name}.`,
  );
}

/** Takes one of the merchant's own days off the calendar again. */
export async function clearOverride(input: { overrideId: string }): Promise<Outcome> {
  const { client, merchantId } = await merchantActionClient({ access: 'workspace-setup' });
  const { data, error } = await client.rpc('rpc_merchant_hours_override_clear', {
    p_merchant_id: merchantId,
    p_override_id: input.overrideId,
  });
  return unwrap(
    data,
    error,
    [...ALL, '/merchant/availability'],
    'Removed. That day is back to its usual hours.',
  );
}

// ──────────────────────────────────────────────────── reviews

export async function replyToReview(ratingId: string, body: string): Promise<Outcome> {
  const { client, merchantId: authorizedMerchantId } = await merchantActionClient();
  await requireMerchantActionObject(client, 'order_rating', ratingId, authorizedMerchantId);
  const { data, error } = await client.rpc('rpc_review_reply', {
    p_rating_id: ratingId,
    p_body: body,
  });
  return unwrap(
    data,
    error,
    ALL,
    'Sent for moderation. It appears on your Explore page once approved, usually within minutes.',
  );
}

// ─────────────────────────────────────────────────── disputes

export async function replyToDispute(disputeId: string, reply: string): Promise<Outcome> {
  const { client, merchantId: authorizedMerchantId } = await merchantActionClient();
  await requireMerchantActionObject(client, 'dispute', disputeId, authorizedMerchantId);
  const { data, error } = await client.rpc('rpc_dispute_merchant_reply', {
    p_dispute_id: disputeId,
    p_reply: reply,
  });
  return unwrap(
    data,
    error,
    ALL,
    'Sent. NexG decides within one working day and you see the reasoning.',
  );
}

export async function acceptDispute(disputeId: string): Promise<Outcome> {
  const { client, merchantId: authorizedMerchantId } = await merchantActionClient();
  await requireMerchantActionObject(client, 'dispute', disputeId, authorizedMerchantId);
  const { data, error } = await client.rpc('rpc_dispute_accept', {
    p_dispute_id: disputeId,
  });
  return unwrap(data, error, ALL, 'Accepted. It appears on Friday’s statement with the reason.');
}

// ─────────────────────────────────────────────────── settings

export async function saveMerchantSettings(
  merchantId: string,
  patch: Record<string, unknown>,
): Promise<Outcome> {
  const { client } = await merchantActionClient({ merchantId: merchantId });
  const { data, error } = await client.rpc('rpc_merchant_settings_update', {
    p_merchant_id: merchantId,
    p_patch: patch as never,
  });
  return unwrap(data, error, ALL, 'Saved.');
}

// ──────────────────────────────────────────────────── support

export async function openTicket(input: {
  topic: string;
  body: string;
  page: string;
}): Promise<Outcome> {
  const { client } = await merchantActionClient({ access: 'support' });
  // An owner of several businesses: say which one the ticket is about.
  const me = await requireMerchant({ access: 'shell' });
  const business = me.name ? `${me.name}, ` : '';
  const { data, error } = await client.rpc('rpc_support_ticket_create', {
    p_topic: input.topic as never,
    p_body: `${input.body}\n\n— from ${business}${input.page}`,
    p_source_form: 'merchant_portal',
  });
  return unwrap(data, error, ALL, 'Opened. You will see it in Your tickets below.');
}

// ──────────────────────────────────────────────────── promotions

export interface PromotionInput {
  promotionId?: string | null;
  name: string;
  kind: 'percent' | 'amount';
  value: number;
  /** Empty: everything in the catalogue. */
  itemId?: string | null;
  startsAt?: string | null;
  endsAt?: string | null;
  /** A new picture or video for the promotion's banner, for review. Null keeps what it has. */
  media?: PromoMediaRef | null;
}

const PROMOTION_PATHS = ['/merchant/promotions', '/merchant/menu', '/merchant/offerings'];

/** Create or change a promotion. The database checks ownership, values and dates. */
export async function savePromotion(input: PromotionInput): Promise<Outcome> {
  const { client, merchantId } = await merchantActionClient();
  const refused = await checkMerchantMedia(client, merchantId, input.media ?? null);
  if (refused) return { ok: false, message: refused };
  const { data, error } = await client.rpc(
    'rpc_merchant_promotion_save' as never,
    {
      p_merchant_id: merchantId,
      p_promotion_id: input.promotionId || null,
      p_name: input.name,
      p_kind: input.kind,
      p_value: Math.round(Number(input.value)),
      p_item_id: input.itemId || null,
      p_starts_at: input.startsAt || null,
      p_ends_at: input.endsAt || null,
      ...(input.media ? { p_media: mediaPayload(input.media) } : {}),
    } as never,
  );
  return unwrap(data, error as { message: string } | null, PROMOTION_PATHS);
}

/** Pause, resume or end a promotion. */
export async function setPromotionStatus(
  promotionId: string,
  status: 'active' | 'paused' | 'ended',
): Promise<Outcome> {
  const { client, merchantId } = await merchantActionClient();
  await requireMerchantActionObject(client, 'merchant_promotion', promotionId, merchantId);
  const { data, error } = await client.rpc(
    'rpc_merchant_promotion_set_status' as never,
    { p_promotion_id: promotionId, p_status: status } as never,
  );
  return unwrap(data, error as { message: string } | null, PROMOTION_PATHS);
}
