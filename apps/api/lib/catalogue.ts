import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Database } from '@nexg/db';

import { noStoreFetch } from './no-store';

/**
 * A merchant's own catalogue through the API: GET /v1/catalog/items lists
 * every item, sold-out ones included, PATCH /v1/catalog/items/{id} changes
 * an item's price or availability, and PATCH /v1/catalog/items changes up to
 * 100 items in one call.
 *
 * The database holds every rule (rpc_catalogue_items_api and
 * rpc_catalogue_item_update_api): the key decides the merchant, only
 * price_kes and available change, a live key saves and audits, and a test
 * key saves nothing. This module only names the functions and checks the
 * request's shape first, so a malformed body is refused without a database
 * round trip.
 */

export const CATALOGUE_FUNCTIONS = {
  list: 'rpc_catalogue_items_api',
  update: 'rpc_catalogue_item_update_api',
  bulk: 'rpc_catalogue_items_update_api',
  sync: 'rpc_catalogue_items_sync_api',
  stock: 'rpc_catalogue_stock_set_api',
} as const;

type CatalogueFunction = (typeof CATALOGUE_FUNCTIONS)[keyof typeof CATALOGUE_FUNCTIONS];
type RpcResult = Promise<{ data: unknown; error: { message: string; code?: string } | null }>;

/**
 * Service role, because both functions are granted to service_role only:
 * they read and write rows that row security keeps closed to the anonymous
 * key. Each function resolves the API key and decides the merchant, so this
 * client never chooses whose catalogue is read or changed. Server only.
 */
export function catalogueClient() {
  return createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: noStoreFetch } },
  ) as unknown as {
    rpc: (name: CatalogueFunction, args: Record<string, unknown>) => RpcResult;
  };
}

export const PRICE_HELP = 'Whole shillings, from 1 to 1,000,000.';

/** The most items one PATCH /v1/catalog/items may change. */
export const BULK_LIMIT = 100;

const CHANGE_FIELDS = {
  price_kes: z
    .number({ invalid_type_error: PRICE_HELP })
    .int(PRICE_HELP)
    .min(1, PRICE_HELP)
    .max(1_000_000, PRICE_HELP)
    .optional(),
  available: z.boolean({ invalid_type_error: 'true or false.' }).optional(),
};

const changesSomething = (change: { price_kes?: number; available?: boolean }) =>
  change.price_kes !== undefined || change.available !== undefined;

const CHANGE_HELP = 'Send price_kes, available, or both.';

/** The body of PATCH /v1/catalog/items/{id}: a price, availability, or both. */
export const CatalogueItemChange = z
  .object(CHANGE_FIELDS)
  .strict()
  .refine(changesSomething, { message: CHANGE_HELP });

export type CatalogueItemChange = z.infer<typeof CatalogueItemChange>;

const LIST_HELP = `Send from 1 to ${BULK_LIMIT} items.`;

/**
 * The body of PATCH /v1/catalog/items: up to 100 changes, each naming its
 * item by id, each item once. The database checks the same again and saves
 * all of them or none.
 */
export const CatalogueItemsChange = z
  .object({
    items: z
      .array(
        z
          .object({
            id: z
              .string({ required_error: 'The id of the item to change.' })
              .uuid('An item id is a UUID: the id from GET /v1/catalog/items.'),
            ...CHANGE_FIELDS,
          })
          .strict()
          .refine(changesSomething, { message: CHANGE_HELP }),
        { required_error: 'A list of changes.', invalid_type_error: 'A list of changes.' },
      )
      .min(1, LIST_HELP)
      .max(BULK_LIMIT, LIST_HELP)
      .superRefine((items, ctx) => {
        const seen = new Map<string, number>();
        items.forEach((item, index) => {
          const id = item.id.toLowerCase();
          const first = seen.get(id);
          if (first === undefined) {
            seen.set(id, index);
          } else {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: [index, 'id'],
              message: `Already in this list at items.${first}. Each item can appear once.`,
            });
          }
        });
      }),
  })
  .strict();

export type CatalogueItemsChange = z.infer<typeof CatalogueItemsChange>;

/* ════════════════════════════════════════════ products and stock from the shop's own system */

/** A shop's own product code: what its till or ERP calls the product. */
export const CODE_HELP =
  'Your own product code: letters, digits and . _ / -, up to 64, starting with a letter or digit.';
const Code = z
  .string({ required_error: CODE_HELP, invalid_type_error: CODE_HELP })
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/, CODE_HELP);

/** The most products one PUT /v1/catalog/items may send. */
export const SYNC_LIMIT = 100;
/** The most counts one PUT /v1/catalog/stock may send. */
export const STOCK_LIMIT = 500;

const once = <T extends { code: string }>(
  items: T[],
  ctx: z.RefinementCtx,
  key: (item: T) => string,
) => {
  const seen = new Map<string, number>();
  items.forEach((item, index) => {
    const k = key(item);
    const first = seen.get(k);
    if (first === undefined) seen.set(k, index);
    else
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [index, 'code'],
        message: `Already in this list at ${first}. Send each code once.`,
      });
  });
};

const SYNC_LIST_HELP = `Send items: a list of 1 to ${SYNC_LIMIT} products.`;

/**
 * The body of PUT /v1/catalog/items: products by the shop's own code. A new
 * code makes a product (name and price_kes needed); a known code changes the
 * fields sent. The database checks it all again and saves all or none.
 */
export const CatalogueItemsSync = z
  .object({
    items: z
      .array(
        z
          .object({
            code: Code,
            name: z
              .string({ invalid_type_error: '1 to 120 characters.' })
              .trim()
              .min(1, '1 to 120 characters.')
              .max(120, '1 to 120 characters.')
              .optional(),
            description: z
              .string({ invalid_type_error: 'Up to 400 characters, or null.' })
              .max(400, 'Up to 400 characters, or null.')
              .nullable()
              .optional(),
            price_kes: CHANGE_FIELDS.price_kes,
            section: z
              .string({
                invalid_type_error: 'The name of a section of your menu, 1 to 60 characters.',
              })
              .trim()
              .min(1, 'The name of a section of your menu, 1 to 60 characters.')
              .max(60, 'The name of a section of your menu, 1 to 60 characters.')
              .optional(),
            available: CHANGE_FIELDS.available,
            age_restricted: z.boolean({ invalid_type_error: 'true or false.' }).optional(),
            requires_buyer_id: z.boolean({ invalid_type_error: 'true or false.' }).optional(),
          })
          .strict(),
        { required_error: SYNC_LIST_HELP, invalid_type_error: SYNC_LIST_HELP },
      )
      .min(1, SYNC_LIST_HELP)
      .max(SYNC_LIMIT, SYNC_LIST_HELP)
      .superRefine((items, ctx) => once(items, ctx, (item) => item.code.toLowerCase())),
  })
  .strict();

export type CatalogueItemsSync = z.infer<typeof CatalogueItemsSync>;

const STOCK_LIST_HELP = `Send stock: a list of 1 to ${STOCK_LIMIT} counts.`;
const ON_HAND_HELP =
  'How many the branch has: a whole number from 0, or null to stop counting this product.';

/**
 * The body of PUT /v1/catalog/stock: how many of each product, or version,
 * a branch has, by code. branch_id is needed when the business has more than
 * one branch, and a branch key's own branch is the only one it may send.
 */
export const CatalogueStockSet = z
  .object({
    stock: z
      .array(
        z
          .object({
            code: z
              .string({ required_error: CODE_HELP, invalid_type_error: CODE_HELP })
              .trim()
              .min(1, CODE_HELP)
              .max(64, CODE_HELP),
            on_hand: z
              .number({ required_error: ON_HAND_HELP, invalid_type_error: ON_HAND_HELP })
              .int(ON_HAND_HELP)
              .min(0, ON_HAND_HELP)
              .max(10_000_000, ON_HAND_HELP)
              .nullable(),
            branch_id: z
              .string({ invalid_type_error: 'One of your branches’ ids.' })
              .uuid('One of your branches’ ids: GET /v1/orders shows them as branch.branch_id.')
              .nullable()
              .optional(),
          })
          .strict(),
        { required_error: STOCK_LIST_HELP, invalid_type_error: STOCK_LIST_HELP },
      )
      .min(1, STOCK_LIST_HELP)
      .max(STOCK_LIMIT, STOCK_LIST_HELP)
      .superRefine((lines, ctx) =>
        once(lines, ctx, (line) => `${line.code.toLowerCase()}@${line.branch_id ?? ''}`),
      ),
  })
  .strict();

export type CatalogueStockSet = z.infer<typeof CatalogueStockSet>;

/** The zod issues of a refused body, as error.fields. */
export function issueFields(error: z.ZodError, allowed: string): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    if (issue.code === 'unrecognized_keys') {
      const at = issue.path.join('.');
      for (const key of issue.keys) {
        fields[at ? `${at}.${key}` : key] = `Not a field this takes: only ${allowed}.`;
      }
    } else {
      fields[issue.path.join('.') || 'body'] = issue.message;
    }
  }
  return fields;
}
